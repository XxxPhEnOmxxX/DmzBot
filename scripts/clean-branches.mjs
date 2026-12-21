// Deletes the branches and worktrees of delivered changes, and only what passes every check here (ADR 0004). A check
// that fails, errors or cannot tell keeps the item, and no option skips one. docs/changes/pull-requests.md says who
// runs it: the agent after a merge and when a change is verified, and Claude Code's session start.
//
//   node scripts/clean-branches.mjs                     every remote branch, local branch and worktree
//   node scripts/clean-branches.mjs --remote <branch>   one remote branch
//   node scripts/clean-branches.mjs --dry-run           only lists what it would delete
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CHANGES, parseChange, STATES, TABLE } from "./changes.mjs";

/** The name of a change's branch: dev/<id>-<slug>. */
export const CHANGE_BRANCH = /^dev\/\d{4}-\d{2}-\d{2}-\d{2}-[a-z0-9-]+$/;

const MAIN = "refs/remotes/origin/main";
/** What an install or a build makes again. `release/` is left out: it can hold installers. */
const RECREATABLE = new Set(["node_modules", "dist", "dist-server", "dist-native", "dist-companion"]);
const IN_PROGRESS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply", "sequencer"];
const PAGE = 100;
const MINUTE = 60_000;

/** @typedef {{ kind: "remote" | "local", branch: string, sha: string, worktree?: string, action: "deleted" | "would-delete" | "kept", reason: string }} Result */
/** @typedef {(cwd: string, args: string[]) => { status: number | null, stdout: string, stderr: string }} Git */
/** @typedef {{ path: string, branch?: string, locked?: boolean, prunable?: boolean, main: boolean }} Worktree */

/** Why an item stays. Any other error keeps it too, as an inconclusive check. */
class Keep extends Error {}

/** @param {NodeJS.ProcessEnv} env @returns {Git} */
export function gitRunner(env) {
  return (cwd, args) => {
    const { status, stdout, stderr, error } = spawnSync("git", args, {
      cwd,
      // Nothing here may stop to ask for a password: it also runs in the background.
      env: { ...env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LC_ALL: "C" },
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      timeout: 10 * MINUTE,
      windowsHide: true,
    });
    if (error) throw error;
    return { status, stdout, stderr };
  };
}

const knownState = (state) => {
  if (!STATES.includes(state)) throw new Keep(`estado desconhecido no registro da main: ${state || "vazio"}`);
  return state;
};

/** The state of a change's row in the table, for a change with no file of its own. */
export function registryState(text, id) {
  const rows = text.split(/\r?\n/).map((line) => line.split(/(?<!\\)\|/).map((cell) => cell.trim())).filter((cells) => cells[1] === id);
  if (rows.length !== 1) throw new Keep(`${rows.length} linhas da mudança no registro da main`);
  return knownState(rows[0][5] ?? "");
}

/** Whether a command line names a folder or something in it, in either slash style or as Git Bash writes it. */
export function isInside(commandLine, folder, platform = process.platform) {
  const windows = platform === "win32";
  const normal = (text) => (windows ? text.replaceAll("\\\\", "/").replaceAll("\\", "/").toLowerCase() : text);
  const path = normal(folder).replace(/\/+$/, "");
  const spellings = windows ? [path, path.replace(/^([a-z]):/, "/$1")] : [path];
  return spellings.some((spelling) => new RegExp(`${RegExp.escape(spelling)}(?![\\w.-])`).test(normal(commandLine)));
}

/** Every process's command line, program and, where the system tells it, current folder. */
export function runningProcesses() {
  if (process.platform === "win32") {
    const script = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { $_.CommandLine; $_.ExecutablePath }";
    const lines = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: MINUTE, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
    return lines.split(/\r?\n/).filter(Boolean);
  }
  const lines = execFileSync("ps", ["-axwwo", "command="], { encoding: "utf8", timeout: MINUTE, maxBuffer: 64 * 1024 * 1024 }).split("\n");
  if (process.platform === "linux") {
    for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
      try {
        lines.push(readlinkSync(`/proc/${pid}/cwd`));
      } catch {
        // Another user's process, or one that just ended.
      }
    }
  }
  return lines.filter(Boolean);
}

/** Windows refuses to rename a folder that a process has open or works in, even deep inside it. `git worktree remove`
 * finds out only after deleting the files, so this asks first. */
function refuseIfOpen(path) {
  if (process.platform !== "win32") return;
  const aside = `${path}.in-use-check`;
  if (existsSync(aside)) throw new Keep(`${aside} já existe`);
  try {
    renameSync(path, aside);
  } catch (error) {
    throw new Keep(`o worktree está em uso (${error.code})`);
  }
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(aside, path);
      return;
    } catch (error) {
      if (attempt === 50) throw new Error(`o worktree ficou em ${aside}: renomeie-o de volta para ${path} (${error.code})`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

const contains = (folder, path) => {
  const rest = relative(folder, path);
  return rest === "" || (!rest.startsWith("..") && !isAbsolute(rest));
};
const real = (path) => (existsSync(path) ? realpathSync.native(path) : resolve(path));

/**
 * @param {{
 *   cwd: string,
 *   repo?: string,
 *   remote?: string,
 *   dryRun?: boolean,
 *   env?: NodeJS.ProcessEnv,
 *   git?: Git,
 *   gh?: (args: string[]) => string,
 *   processes?: () => string[],
 * }} options
 * @returns {Promise<Result[]>}
 */
export async function cleanBranches({
  cwd,
  repo,
  remote,
  dryRun = false,
  env = process.env,
  git: run = gitRunner(env),
  gh = (args) => execFileSync("gh", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: MINUTE, windowsHide: true }),
  processes = runningProcesses,
}) {
  const at = (folder, ...args) => {
    const { status, stdout, stderr } = run(folder, args);
    if (status !== 0) throw new Error(`git ${args[0]} falhou: ${stderr.trim().split("\n")[0] || `código ${status}`}`);
    return stdout;
  };
  const git = (...args) => at(cwd, ...args);
  /** A deletion that git itself may refuse, which ends there. */
  const ask = (...args) => {
    const { status, stdout, stderr } = run(root, args);
    if (status !== 0) throw new Keep(`o Git recusou: ${`${stderr}\n${stdout}`.split("\n").find((line) => /error|fatal|rejected/.test(line))?.trim() ?? `código ${status}`}`);
  };
  const common = resolve(cwd, git("rev-parse", "--git-common-dir").trim());

  /** @returns {Worktree[]} */
  const readWorktrees = () =>
    git("worktree", "list", "--porcelain", "-z").split("\0\0").filter(Boolean).map((block, index) => {
      const fields = new Map(block.split("\0").filter(Boolean).map((line) => {
        const [key, ...value] = line.split(" ");
        return [key, value.join(" ")];
      }));
      return { path: fields.get("worktree"), branch: fields.get("branch")?.replace("refs/heads/", ""), locked: fields.has("locked"), prunable: fields.has("prunable"), main: index === 0 };
    });
  const root = readWorktrees()[0].path;

  const refs = (prefix) =>
    git("for-each-ref", "--format=%(objectname) %(refname) %(symref)", prefix).split("\n").filter(Boolean)
      .map((line) => line.split(" "))
      .filter(([, , symbolic]) => !symbolic)
      .map(([sha, ref]) => ({ sha, branch: ref.slice(prefix.length) }))
      .filter(({ branch }) => branch !== "main");
  const commitOf = (ref) => {
    const { status, stdout } = run(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    if (status !== 0) throw new Keep("a branch não existe mais");
    return stdout.trim();
  };
  const fetchOrigin = () => git("fetch", "--quiet", "--prune", "--no-tags", "origin", "+refs/heads/*:refs/remotes/origin/*");
  const pulls = (filter, branch, state) => {
    const slug = repo ?? git("remote", "get-url", "origin").trim().match(/github\.com[:/](.+?)(?:\.git)?\/?$/)?.[1];
    if (!slug) throw new Keep("o origin não é um repositório do GitHub");
    const answer = gh(["pr", "list", "-R", slug, filter, branch, "--state", state, "--limit", String(PAGE), "--json", "number,state,baseRefName,isCrossRepository"]);
    let list;
    try {
      list = JSON.parse(answer);
    } catch {
      list = undefined;
    }
    if (!Array.isArray(list) || list.length >= PAGE) throw new Keep("a resposta do GitHub não é conclusiva");
    return list;
  };

  /** The checks every branch passes, remote or local, for the commit its ref has now. */
  const check = (branch, ref) => {
    if (!CHANGE_BRANCH.test(branch)) throw new Keep("o nome não é de uma mudança (dev/<id>-<slug>)");
    fetchOrigin();
    const sha = commitOf(ref);
    const ownPulls = pulls("--head", branch, "all").filter((pull) => !pull.isCrossRepository);
    const open = [...ownPulls.filter((pull) => pull.state === "OPEN"), ...pulls("--base", branch, "open")];
    if (open.length) throw new Keep(`PR aberto usa a branch: ${open.map((pull) => `#${pull.number}`).join(", ")}`);
    if (!ownPulls.some((pull) => pull.state === "MERGED" && pull.baseRefName === "main")) throw new Keep("nenhum PR com merge na main");
    const { status, stderr } = run(cwd, ["merge-base", "--is-ancestor", sha, MAIN]);
    if (status === 1) throw new Keep("a branch tem commits fora da main");
    if (status !== 0) throw new Error(`git merge-base falhou: ${stderr.trim()}`);
    const id = branch.slice("dev/".length, "dev/0000-00-00-00".length);
    const own = `${CHANGES}/${id}.md`;
    const state = git("ls-tree", "--name-only", MAIN, "--", `:/${own}`).trim()
      ? knownState(parseChange(git("show", `${MAIN}:${own}`)).state)
      : registryState(git("show", `${MAIN}:${TABLE}`), id);
    if (state === "descartada") throw new Keep("a mudança está descartada");
    return { sha, state };
  };

  const checkStash = (branch) => {
    for (const subject of git("stash", "list", "--format=%gs").split("\n").filter(Boolean)) {
      const owner = subject.match(/^(?:WIP on|On) (.+?): /)?.[1];
      if (!owner) throw new Keep("há um stash que não diz de qual branch é");
      if (owner === branch) throw new Keep("a branch tem stash");
    }
  };
  /** A branch being rebased or bisected has no worktree of its own: the worktree is detached and names it in a file. */
  const checkDetachedWork = (branch) => {
    const linked = join(common, "worktrees");
    const folders = [common, ...(existsSync(linked) ? readdirSync(linked).map((name) => join(linked, name)) : [])];
    for (const folder of folders) {
      for (const name of ["rebase-merge/head-name", "rebase-apply/head-name", "BISECT_START"]) {
        const file = join(folder, name);
        if (existsSync(file) && readFileSync(file, "utf8").trim().replace("refs/heads/", "") === branch) throw new Keep("há rebase ou bisect em curso na branch");
      }
    }
  };
  /** @param {Worktree} worktree @returns {string[]} the recreatable items, which is all it holds beyond its commit */
  const checkWorktree = ({ path, locked, prunable, main }) => {
    if (main) throw new Keep("a branch está no worktree principal");
    if (locked) throw new Keep("o worktree está bloqueado");
    if (prunable || !existsSync(path)) throw new Keep("a pasta do worktree não existe");
    if (contains(real(path), real(cwd)) || contains(real(path), real(process.cwd()))) throw new Keep("é o worktree atual");
    const gitDir = at(path, "rev-parse", "--absolute-git-dir").trim();
    const progress = IN_PROGRESS.find((name) => existsSync(join(gitDir, name)));
    if (progress) throw new Keep(`há uma operação do Git em curso (${progress})`);
    if (at(path, "ls-files", "-v").split("\n").some((line) => /^(?:[a-z]|S) /.test(line))) throw new Keep("o índice esconde alterações (assume-unchanged ou skip-worktree)");

    const entries = at(path, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching", "--no-renames").split("\0").filter(Boolean)
      .map((entry) => ({ code: entry.slice(0, 2), file: entry.slice(3).replace(/\/$/, "") }));
    const changed = entries.filter(({ code }) => code !== "!!" && code !== "??");
    if (changed.length) throw new Keep(`alteração sem commit: ${changed[0].file}`);
    const unknown = entries.filter(({ code, file }) => code === "??" || !(RECREATABLE.has(basename(file)) || file.endsWith(".tsbuildinfo")));
    if (unknown.length) throw new Keep(`arquivo só local: ${unknown.map(({ file }) => file).join(", ")}`);

    if (processes().some((line) => isInside(line, path))) throw new Keep("um processo usa o worktree");
    return entries.map(({ file }) => file);
  };

  /** Written before each deletion, so that no branch goes without its commit on record. */
  const record = (event, kind, branch, sha) => appendFileSync(join(common, "clean-branches.log"), `${new Date().toISOString()}\t${event}\t${kind}\t${branch}\t${sha}\n`);

  const deleteRemote = (branch, sha) => {
    record("delete", "remote", branch, sha);
    ask("push", `--force-with-lease=refs/heads/${branch}:${sha}`, "origin", `:refs/heads/${branch}`);
  };
  /** @param {string} branch @param {string} sha @param {Worktree | undefined} worktree @param {string[]} recreatable */
  const deleteLocal = (branch, sha, worktree, recreatable) => {
    if (worktree) refuseIfOpen(worktree.path);
    if (commitOf(`refs/heads/${branch}`) !== sha) throw new Keep("a branch mudou durante as validações");
    record("delete", "local", branch, sha);
    if (worktree) {
      // Git for Windows 2.53 follows a junction and deletes what it points to; Node removes the link.
      for (const file of recreatable) rmSync(join(worktree.path, file), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      ask("worktree", "remove", worktree.path);
    }
    // `git branch -d` compares with the upstream, and without one with HEAD, where a local main can be behind.
    const setting = (name) => run(root, ["config", "--local", "--get", `branch.${branch}.${name}`]).stdout.trim();
    const before = { remote: setting("remote"), merge: setting("merge") };
    ask("branch", "--quiet", "--set-upstream-to=origin/main", branch);
    try {
      ask("branch", "-d", branch);
    } catch (error) {
      for (const [name, value] of Object.entries(before)) run(root, ["config", "--local", ...(value ? [] : ["--unset"]), `branch.${branch}.${name}`, ...(value ? [value] : [])]);
      throw error;
    }
  };

  /** @type {Result[]} */
  const results = [];
  const decide = (kind, branch, sha, worktree, attempt) => {
    const item = { kind, branch, sha, ...(worktree ? { worktree: worktree.path } : {}) };
    try {
      const reason = attempt();
      results.push({ ...item, action: dryRun ? "would-delete" : "deleted", reason });
    } catch (error) {
      const detail = String(error.stderr || error.message).trim().split("\n")[0];
      results.push({ ...item, action: "kept", reason: error instanceof Keep ? detail : `validação inconclusiva: ${detail}` });
    }
  };

  let fetched;
  try {
    fetchOrigin();
  } catch (error) {
    fetched = error;
  }
  const remotes = remote === undefined ? refs("refs/remotes/origin/") : [refs("refs/remotes/origin/").find(({ branch }) => branch === remote) ?? { branch: remote, sha: "" }];
  for (const { branch, sha } of remotes) {
    decide("remote", branch, sha, undefined, () => {
      if (fetched) throw fetched;
      const checked = check(branch, `refs/remotes/origin/${branch}`);
      if (!dryRun) deleteRemote(branch, checked.sha);
      return "passou em todas as validações";
    });
  }
  if (remote !== undefined) return results;

  for (const { branch, sha } of refs("refs/heads/")) {
    const worktree = readWorktrees().find((candidate) => candidate.branch === branch);
    decide("local", branch, sha, worktree, () => {
      if (fetched) throw fetched;
      const checked = check(branch, `refs/heads/${branch}`);
      checkDetachedWork(branch);
      if (checked.state !== "verificada") throw new Keep(`a mudança está ${checked.state}, não verificada`);
      checkStash(branch);
      const recreatable = worktree ? checkWorktree(worktree) : [];
      if (!dryRun) deleteLocal(branch, checked.sha, worktree, recreatable);
      return dryRun && worktree ? "passou nas validações; o teste de pasta em uso só roda na limpeza" : "passou em todas as validações";
    });
  }
  return results;
}

const ACTIONS = { deleted: "apagada", "would-delete": "seria apagada", kept: "mantida" };
const KINDS = { remote: "remota", local: "local" };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const rest = args.filter((arg) => arg !== "--dry-run");
  if (rest.length && !(rest.length === 2 && rest[0] === "--remote" && rest[1])) throw new Error("Uso: clean-branches.mjs [--dry-run] [--remote <branch>]");
  const results = await cleanBranches({ cwd: process.cwd(), dryRun, ...(rest.length ? { remote: rest[1] } : {}) });
  const table = [
    "| Branch | Onde | Commit | Resultado | Motivo |",
    "| --- | --- | --- | --- | --- |",
    ...results.map(({ kind, branch, sha, worktree, action, reason }) =>
      `| ${branch} | ${KINDS[kind]}${worktree ? ` e worktree ${basename(worktree)}` : ""} | ${sha} | ${ACTIONS[action]} | ${reason.replaceAll("|", "\\|")} |`),
  ].join("\n");
  console.log(results.length ? table : "Nenhuma branch além da main.");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
}
