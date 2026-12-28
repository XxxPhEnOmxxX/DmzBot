// Whether a green pull request must take main and run CI again before its merge, and whether main itself is green
// (ADR 0019). It only reads. One line says it all, for the pull request:
//
//   node scripts/pr-needs-main.mjs dev/<id>-<slug>
//
// Exit code: 0, it can merge as it is; 1, it needs main, or this cannot tell; 2, main is red or unread, so nothing merges.
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { WEB_SHARED } from "./ci-scope.mjs";
import { gitRunner } from "./clean-branches.mjs";

export const MAX_MERGES = 10;
export const MAX_HOURS = 24;
const MINUTE = 60_000;
const SHOWN = 5;

/** Documents: only a text conflict counts between two of them. The skills and prompts the product reads are not here. */
const DOCS = /^(?:[^/]+\.md|(?:apps\/)?docs\/.+|\.superpowers\/.+)$/;

/** Files that count for every test and build, besides the patterns below. */
export const GLOBAL_FILES = [
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "vite.config.ts", "evals/vitest.config.ts", ".github/workflows/ci.yml",
  "scripts/control-dmz.ts", "scripts/tighten-ratchets.mjs", "scripts/testing/vitest-config.ts", "scripts/testing/duration-sequencer.ts",
  "server/testing/setup.ts", "server/testing/global-setup.ts", "server/testing/required-browser.ts", "server/testing/independent-fixture.ts", "server/testing/server-fixture.ts",
  "server/testing/session.ts", "server/testing/host-timeout.ts", "server/testing/worker-port.ts",
  // The renderer's part of every test's setup. The catalogs beside it in that list change too often to count here.
  ...WEB_SHARED.filter((file) => file.startsWith("src/testing/")),
];
const GLOBAL = /^(?:tsconfig[^/]*\.json|\.npmrc|third_party\/.+|scripts\/ci-[^/]+\.mjs|scripts\/testing\/(?:[^/]*ratchet[^/]*\.test\.ts|ci-retry-[^/]+))$/;

/** @param {string} file */
export const isGlobal = (file) => GLOBAL_FILES.includes(file) || GLOBAL.test(file);

/** @typedef {{ rule: string, files: string[] }} Reason */

/**
 * Why what main gained since the branch's base (`theirs`) calls for another run of what the branch changed (`mine`).
 * @param {{ mine: string[], theirs: string[], conflicts: string[], merges: number, hours: number }} change
 * @returns {Reason[]}
 */
export function overlapReasons({ mine, theirs, conflicts, merges, hours }) {
  const [own, main] = [mine, theirs].map((files) => files.filter((file) => !DOCS.test(file)));
  const [mainFiles, mainFolders] = [new Set(main), new Set(main.map((file) => dirname(file)))];
  const same = own.filter((file) => mainFiles.has(file));
  const sameFolders = new Set(same.map((file) => dirname(file)));
  const folders = [...new Set(own.map((file) => dirname(file)))].filter((folder) => mainFolders.has(folder) && !sameFolders.has(folder));
  const global = own.length && main.length ? [...new Set([...own, ...main].filter(isGlobal))] : [];
  return [
    { rule: "conflito de texto", files: conflicts },
    { rule: "mesmo arquivo", files: same },
    { rule: "mesma pasta", files: folders },
    { rule: "arquivo global", files: global },
    { rule: "base velha", files: merges > MAX_MERGES || hours > MAX_HOURS ? [`${merges} merges, ${Math.round(hours)} h`] : [] },
  ].filter(({ files }) => files.length > 0);
}

/**
 * What main's newest finished CI run says. A run still going does not hold merges, but one being run again does: its
 * first result was not green.
 * @param {{ status: string, conclusion: string, attempt: number, createdAt: string, url: string }[]} runs
 * @returns {{ state: "verde" | "vermelha" | "não sei", url: string }}
 */
export function mainState(runs) {
  const run = runs.toSorted((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .find(({ status, conclusion, attempt }) => (status === "completed" ? conclusion !== "skipped" : attempt > 1));
  if (!run || run.status !== "completed" || run.conclusion === "cancelled") return { state: "não sei", url: run?.url ?? "" };
  return { state: run.conclusion === "success" ? "verde" : "vermelha", url: run.url };
}

const oneLine = (error) => String(error.stderr || error.message).trim().split("\n")[0];

/**
 * @param {{ cwd: string, branch: string, repo?: string, env?: NodeJS.ProcessEnv, now?: number, gh?: (args: string[]) => string }} options
 * @returns {{ needs: boolean, main: string, exitCode: number, line: string }}
 */
export function prNeedsMain({
  cwd, branch, repo, env = process.env, now = Date.now(),
  gh = (args) => execFileSync("gh", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: MINUTE }),
}) {
  const run = gitRunner(env);
  const git = (...args) => {
    const { status, stdout, stderr } = run(cwd, args);
    if (status !== 0) throw new Error(`git ${args[0]} falhou: ${stderr.trim().split("\n")[0]}`);
    return stdout;
  };
  const paths = (from, to) => git("diff", "--name-only", "--no-renames", "-z", from, to).split("\0").filter(Boolean);

  let commit = "";
  let base = "";
  /** @type {Reason[]} */
  let reasons;
  try {
    // The published branch, which is what CI ran on, never a local copy of it.
    git("fetch", "--quiet", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main", `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
    const main = git("rev-parse", "refs/remotes/origin/main").trim();
    commit = git("rev-parse", `refs/remotes/origin/${branch}`).trim();
    base = git("merge-base", main, commit).trim();
    if (base === main) reasons = [];
    else {
      const merge = run(cwd, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", main, commit]);
      if (merge.status !== 0 && merge.status !== 1) throw new Error(`git merge-tree falhou: ${merge.stderr.trim().split("\n")[0]}`);
      reasons = overlapReasons({
        mine: paths(base, commit), theirs: paths(base, main),
        conflicts: merge.status === 1 ? merge.stdout.split("\0").slice(1).filter(Boolean) : [],
        merges: Number(git("rev-list", "--count", "--first-parent", `${base}..${main}`)),
        hours: (now - Number(git("show", "-s", "--format=%ct", base)) * 1000) / (60 * MINUTE),
      });
    }
  } catch (error) {
    reasons = [{ rule: "dúvida", files: [oneLine(error)] }];
  }

  let ci;
  let why = "";
  try {
    const slug = repo ?? git("remote", "get-url", "origin").trim().match(/github\.com[:/](.+?)(?:\.git)?\/?$/)?.[1];
    if (!slug) throw new Error("o origin não é um repositório do GitHub");
    ci = mainState(JSON.parse(gh(["run", "list", "-R", slug, "--workflow", "ci.yml", "--branch", "main", "--event", "push", "--limit", "30", "--json", "status,conclusion,attempt,createdAt,url"])));
    if (ci.state === "não sei") why = "nenhuma execução concluída que valha";
  } catch (error) {
    ci = { state: "não sei", url: "" };
    why = oneLine(error);
  }

  const needs = reasons.length > 0;
  const shown = (files) => files.slice(0, SHOWN).join(", ") + (files.length > SHOWN ? ` e mais ${files.length - SHOWN}` : "");
  const answer = needs ? `SIM, juntar a main: ${reasons.map(({ rule, files }) => `${rule} (${shown(files)})`).join("; ")}`
    : `NÃO precisa juntar a main (base ${base.slice(0, 10)})`;
  const state = ci.state === "não sei" ? `main: não sei (${[why, ci.url].filter(Boolean).join(", ")}), não mesclar`
    : `main ${ci.state} (${ci.url})${ci.state === "vermelha" ? ", nenhum merge até a correção" : ""}`;
  return {
    needs, main: ci.state, exitCode: needs ? 1 : ci.state === "verde" ? 0 : 2,
    line: `${branch}${commit ? ` em ${commit.slice(0, 10)}` : ""}: ${answer}; ${state}`.replace(/\s+/g, " "),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [branch, ...rest] = process.argv.slice(2);
  if (!branch || branch.startsWith("-") || rest.length) throw new Error("Uso: pr-needs-main.mjs <branch>");
  const { line, exitCode } = prNeedsMain({ cwd: process.cwd(), branch });
  console.log(line);
  process.exitCode = exitCode;
}
