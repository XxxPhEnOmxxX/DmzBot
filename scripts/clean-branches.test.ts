import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { cleanBranches, gitRunner, isInside, registryState, runningProcesses } from "./clean-branches.mjs";

const REPO = "dmz/bot";
const ID = "2026-12-12-05";
const BRANCH = `dev/${ID}-limpeza`;
const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

type Pull = { number: number; state: string; baseRefName: string; isCrossRepository: boolean };
const merged: Pull = { number: 1, state: "MERGED", baseRefName: "main", isCrossRepository: false };

let root: string;
let main: string;
let other: string;
let worktree: string;
let sha: string;

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8", stdio: "pipe" }).trim();
const commit = (cwd: string, file: string, text = file) => {
  writeFileSync(join(cwd, file), text);
  git(cwd, "add", file);
  git(cwd, "commit", "-qm", file);
};
const registry = (state: string, id = ID) =>
  `| Id | Trilha | Contexto | Resumo | Estado | Registro |\n| -- | -- | -- | -- | -- | -- |\n| ${id} | ajuste | plataforma | Um \\| resumo. | ${state} | |\n`;
/** Publishes main's registry from the other clone, as a merge or another session does. */
const publish = (text: string) => {
  git(other, "pull", "-q", "origin", "main");
  mkdirSync(join(other, "docs/changes"), { recursive: true });
  writeFileSync(join(other, "docs/changes/README.md"), text);
  git(other, "add", ".");
  git(other, "commit", "-qm", "registry", "--allow-empty");
  git(other, "push", "-q", "origin", "main");
};

/** A bare origin, the maintainer's checkout (its main left behind) and a merged change in its own worktree. */
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "clean-branches-")));
  main = join(root, "main");
  other = join(root, "other");
  worktree = join(root, "wt");
  git(root, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(root, "init", "-q", "-b", "main", "main");
  git(main, "remote", "add", "origin", join(root, "origin.git"));
  commit(main, ".gitignore", "node_modules\ndist\n*.tsbuildinfo\n*.local\n");
  git(main, "push", "-q", "-u", "origin", "main");
  git(main, "worktree", "add", "-q", "-b", BRANCH, worktree);
  commit(worktree, "change.txt");
  git(worktree, "push", "-q", "-u", "origin", BRANCH);
  sha = git(worktree, "rev-parse", "HEAD");
  git(root, "clone", "-q", join(root, "origin.git"), "other");
  git(other, "merge", "-q", "--no-ff", "-m", "merge", `origin/${BRANCH}`);
  git(other, "push", "-q", "origin", "main");
  publish(registry("verificada"));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

/** Answers `gh pr list` for the branch as the source (`--head`) and as the base (`--base`). */
const github = ({ head = [merged], base = [] }: { head?: Pull[]; base?: { number: number }[] } = {}) => (args: string[]) => {
  expect(args.slice(0, 4)).toEqual(["pr", "list", "-R", REPO]);
  return JSON.stringify(args.includes("--head") ? head : base);
};
const clean = (over: Partial<Parameters<typeof cleanBranches>[0]> = {}) =>
  cleanBranches({ cwd: main, repo: REPO, gh: github(), processes: () => ["some other program"], env: ENV, ...over });

const remoteExists = (branch = BRANCH) => git(main, "ls-remote", "origin", `refs/heads/${branch}`) !== "";
const localExists = (branch = BRANCH) => git(main, "branch", "--list", branch) !== "";
const of = (results: Awaited<ReturnType<typeof clean>>, kind: string, branch = BRANCH) =>
  results.find((result) => result.kind === kind && result.branch === branch);
const expectAllKept = (results: Awaited<ReturnType<typeof clean>>, reason: RegExp) => {
  for (const kind of ["remote", "local"]) expect(of(results, kind)).toMatchObject({ action: "kept", reason: expect.stringMatching(reason) });
  expect([remoteExists(), localExists(), existsSync(join(worktree, "change.txt"))]).toEqual([true, true, true]);
};
/** The remote branch passes its own checks, and the worktree and the local branch stay. */
const expectLocalKept = (results: Awaited<ReturnType<typeof clean>>, reason: RegExp) => {
  expect(of(results, "local")).toMatchObject({ action: "kept", reason: expect.stringMatching(reason) });
  expect([localExists(), existsSync(join(worktree, "change.txt"))]).toEqual([true, true]);
};

describe("a change that passes every check", () => {
  it("loses its remote branch, its worktree and its local branch, though the local main is behind", async () => {
    mkdirSync(join(worktree, "node_modules/pkg"), { recursive: true });
    writeFileSync(join(worktree, "tsconfig.tsbuildinfo"), "{}");
    const results = await clean();
    expect(of(results, "remote")).toMatchObject({ action: "deleted", sha });
    expect(of(results, "local")).toMatchObject({ action: "deleted", sha, worktree: expect.stringContaining("wt") });
    expect([remoteExists(), localExists(), existsSync(worktree)]).toEqual([false, false, false]);
    expect(git(main, "ls-remote", "origin", "refs/heads/main")).not.toBe("");
  });

  it("leaves each deleted branch's name and commit in the repository's log, which restores it", async () => {
    await clean();
    const log = readFileSync(join(main, ".git/clean-branches.log"), "utf8");
    expect(log.split("\n").filter((line) => line.includes(`${BRANCH}\t${sha}`))).toHaveLength(2);
    git(main, "branch", BRANCH, sha);
    expect(git(main, "rev-parse", BRANCH)).toBe(sha);
  });

  it("is only listed by the dry run", async () => {
    const results = await clean({ dryRun: true });
    expect(results.filter((result) => result.action === "would-delete").map((result) => result.kind)).toEqual(["remote", "local"]);
    expect([remoteExists(), localExists(), existsSync(worktree)]).toEqual([true, true, true]);
    expect(existsSync(join(main, ".git/clean-branches.log"))).toBe(false);
  });

  it("loses a local branch that has no worktree", async () => {
    git(main, "worktree", "remove", worktree);
    expect(of(await clean(), "local")).toMatchObject({ action: "deleted", sha });
    expect(localExists()).toBe(false);
  });

  it("loses only its remote branch when one is named, as after a merge", async () => {
    publish(registry("entregue"));
    const results = await clean({ remote: BRANCH });
    expect(results).toEqual([expect.objectContaining({ kind: "remote", branch: BRANCH, action: "deleted" })]);
    expect([remoteExists(), localExists(), existsSync(worktree)]).toEqual([false, true, true]);
  });
});

describe("checks on every branch", () => {
  it("keeps a branch whose name is not a change's, main included", async () => {
    git(main, "branch", "claude/x", BRANCH);
    git(main, "push", "-q", "origin", "claude/x");
    const results = await clean();
    for (const kind of ["remote", "local"]) expect(of(results, kind, "claude/x")).toMatchObject({ action: "kept", reason: expect.stringMatching(/nome/) });
    expect([remoteExists("claude/x"), localExists("claude/x")]).toEqual([true, true]);
    expect(await clean({ remote: "main" })).toEqual([expect.objectContaining({ action: "kept", reason: expect.stringMatching(/nome/) })]);
    expect(remoteExists("main")).toBe(true);
  });

  it.each([
    ["no pull request", []],
    ["a closed pull request", [{ ...merged, state: "CLOSED" }]],
    ["a pull request merged into another base", [{ ...merged, baseRefName: "release" }]],
    ["a fork's pull request of the same name", [{ ...merged, isCrossRepository: true }]],
  ])("keeps a branch with %s", async (_case, head) => {
    expectAllKept(await clean({ gh: github({ head }) }), /PR com merge/);
  });

  it("keeps a branch with commits outside main", async () => {
    commit(worktree, "later.txt");
    git(worktree, "push", "-q", "origin", BRANCH);
    expectAllKept(await clean(), /fora da main/);
  });

  it("judges each copy by its own commit: an unpushed one keeps only the local branch", async () => {
    commit(worktree, "unpushed.txt");
    const results = await clean();
    expect(of(results, "remote")).toMatchObject({ action: "deleted" });
    expectLocalKept(results, /fora da main/);
  });

  it("keeps a branch that an open pull request uses as its source or as its base", async () => {
    expectAllKept(await clean({ gh: github({ head: [merged, { ...merged, number: 2, state: "OPEN" }] }) }), /PR aberto.*#2/);
    expectAllKept(await clean({ gh: github({ base: [{ number: 3 }] }) }), /PR aberto.*#3/);
  });

  it.each([
    ["discarded", registry("descartada"), /descartada/],
    ["missing from the registry", registry("verificada", "2026-12-12-06"), /registro/],
    ["registered twice", registry("verificada") + registry("verificada"), /registro/],
    ["in a state nobody knows", registry("quase"), /registro/],
  ])("keeps a change that is %s", async (_case, text, reason) => {
    publish(text);
    expectAllKept(await clean(), reason);
  });

  it("keeps everything when GitHub does not answer, and goes on to the next branch", async () => {
    const fail = () => {
      throw new Error("HTTP 503");
    };
    expectAllKept(await clean({ gh: fail }), /503/);
    expectAllKept(await clean({ gh: () => "<html>" }), /conclu/);
    expectAllKept(await clean({ gh: () => "{}" }), /conclu/);
    const second = "dev/2026-12-12-06-outra";
    git(main, "push", "-q", "origin", `${BRANCH}:refs/heads/${second}`);
    publish(registry("verificada") + registry("verificada", "2026-12-12-06"));
    const results = await clean({ gh: (args: string[]) => (args.includes(BRANCH) ? fail() : github()(args)) });
    expect(of(results, "remote")).toMatchObject({ action: "kept" });
    expect(of(results, "remote", second)).toMatchObject({ action: "deleted" });
  });

  it("keeps everything when origin cannot be fetched", async () => {
    git(main, "remote", "set-url", "origin", join(root, "gone.git"));
    const results = await clean();
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((result) => result.action === "kept")).toBe(true);
    expect([localExists(), existsSync(worktree)]).toEqual([true, true]);
  });

  it("keeps a remote branch that moved after it was checked", async () => {
    let moved = false;
    const gh = (args: string[]) => {
      if (args.includes("--base") && !moved) {
        moved = true;
        git(other, "checkout", "-q", BRANCH);
        commit(other, "late.txt");
        git(other, "push", "-q", "origin", BRANCH);
      }
      return github()(args);
    };
    const results = await clean({ remote: BRANCH, gh });
    expect(results).toEqual([expect.objectContaining({ action: "kept", reason: expect.stringMatching(/Git recusou/) })]);
    expect(remoteExists()).toBe(true);
  });
});

describe("checks on a worktree and its local branch", () => {
  it("keeps them until the change is verified", async () => {
    publish(registry("entregue"));
    const results = await clean();
    expect(of(results, "remote")).toMatchObject({ action: "deleted" });
    expectLocalKept(results, /entregue/);
  });

  it("keeps uncommitted work", async () => {
    writeFileSync(join(worktree, "change.txt"), "edited");
    expectLocalKept(await clean(), /sem commit/);
  });

  it("keeps a file whose edits git was told not to look at", async () => {
    git(worktree, "update-index", "--assume-unchanged", "change.txt");
    writeFileSync(join(worktree, "change.txt"), "edited");
    expectLocalKept(await clean(), /esconde/);
  });

  it("keeps a branch with a stash, and any branch while a stash does not say whose it is", async () => {
    writeFileSync(join(worktree, "change.txt"), "edited");
    git(worktree, "stash", "push", "-qm", "note");
    expectLocalKept(await clean(), /stash/);
    git(worktree, "stash", "drop", "-q");
    writeFileSync(join(worktree, "change.txt"), "edited");
    const loose = git(worktree, "stash", "create");
    git(worktree, "checkout", "-q", "change.txt");
    git(worktree, "stash", "store", "-m", "loose", loose);
    expectLocalKept(await clean(), /stash/);
  });

  it("keeps a merge and a rebase in progress", async () => {
    writeFileSync(join(git(worktree, "rev-parse", "--absolute-git-dir"), "MERGE_HEAD"), `${sha}\n`);
    expectLocalKept(await clean(), /em curso/);
    rmSync(join(git(worktree, "rev-parse", "--absolute-git-dir"), "MERGE_HEAD"));
    expect(() => git(worktree, "rebase", "--force-rebase", "--exec", "exit 1", "HEAD~1")).toThrow();
    expectLocalKept(await clean(), /em curso/);
  });

  it("keeps an untracked file and an ignored one that no command recreates", async () => {
    writeFileSync(join(worktree, "note.md"), "x");
    expectLocalKept(await clean(), /note\.md/);
    rmSync(join(worktree, "note.md"));
    writeFileSync(join(worktree, "settings.local"), "x");
    mkdirSync(join(worktree, "node_modules"));
    expectLocalKept(await clean(), /settings\.local/);
    expect(existsSync(join(worktree, "node_modules"))).toBe(true);
  });

  it("keeps a locked worktree", async () => {
    git(main, "worktree", "lock", worktree);
    expectLocalKept(await clean(), /bloqueado/);
  });

  it("keeps the worktree it runs in, and the main one", async () => {
    mkdirSync(join(worktree, "sub"));
    expectLocalKept(await clean({ cwd: join(worktree, "sub") }), /atual/);
    rmSync(join(worktree, "sub"), { recursive: true });
    git(main, "worktree", "remove", worktree);
    git(main, "checkout", "-q", BRANCH);
    expect(of(await clean({ cwd: main }), "local")).toMatchObject({ action: "kept", reason: expect.stringMatching(/principal/) });
    expect(localExists()).toBe(true);
  });

  it("keeps a worktree that a process names, or while the processes cannot be listed", async () => {
    expectLocalKept(await clean({ processes: () => [`node "${join(worktree, "server.mjs")}"`] }), /processo/);
    expectLocalKept(
      await clean({
        processes: () => {
          throw new Error("no list");
        },
      }),
      /no list/,
    );
  });

  it.skipIf(process.platform === "darwin")("keeps a worktree that is a running process's folder", async () => {
    mkdirSync(join(worktree, "node_modules/pkg"), { recursive: true });
    const child = spawn(process.execPath, ["-e", "console.log(1); setInterval(() => {}, 1000)"], { cwd: join(worktree, "node_modules/pkg"), stdio: "pipe" });
    try {
      await new Promise((resolve) => child.stdout.once("data", resolve));
      expectLocalKept(await clean({ processes: runningProcesses }), /uso|processo/);
      expect(existsSync(join(worktree, "node_modules/pkg"))).toBe(true);
    } finally {
      child.kill();
      await new Promise((resolve) => child.once("close", resolve));
    }
  });

  it("removes links and never what they point to", async () => {
    for (const name of ["inside", "whole"]) {
      mkdirSync(join(root, name));
      writeFileSync(join(root, name, "keep"), "x");
    }
    mkdirSync(join(worktree, "node_modules"));
    symlinkSync(join(root, "inside"), join(worktree, "node_modules/link"), "junction");
    symlinkSync(join(root, "whole"), join(worktree, "dist"), "junction");
    const results = await clean();
    expect([readdirSync(join(root, "inside")), readdirSync(join(root, "whole"))]).toEqual([["keep"], ["keep"]]);
    // A Linux symlink is not the folder that .gitignore names, but "dist" without a slash covers both.
    expect(of(results, "local")).toMatchObject({ action: "deleted" });
  });

  it("keeps what git refuses to remove, with the branch's own upstream", async () => {
    const run = gitRunner(ENV);
    const results = await clean({
      git: (cwd, args) => {
        // A commit that reaches the branch after its checks, which only `git branch -d` itself can notice.
        if (args[0] === "branch" && args[1] === "-d") git(main, "update-ref", `refs/heads/${BRANCH}`, git(main, "commit-tree", "-p", sha, "-m", "late", `${sha}^{tree}`));
        return run(cwd, args);
      },
    });
    expect(of(results, "local")).toMatchObject({ action: "kept", reason: expect.stringMatching(/Git recusou/) });
    expect(localExists()).toBe(true);
    expect(git(main, "config", `branch.${BRANCH}.merge`)).toBe(`refs/heads/${BRANCH}`);
  });
});

describe("helpers", () => {
  it("tells a worktree from another whose name starts the same", () => {
    expect(isInside("node C:\\Users\\me\\Bot-10-10\\x.mjs", "C:/Users/me/Bot-10", "win32")).toBe(false);
    expect(isInside("node c:\\users\\me\\Bot-10\\x.mjs", "C:/Users/me/Bot-10", "win32")).toBe(true);
    expect(isInside('bash -c "cd /c/Users/me/Bot-10 && ls"', "C:/Users/me/Bot-10", "win32")).toBe(true);
    expect(isInside("/home/me/Bot-10", "/home/me/bot-10", "linux")).toBe(false);
    expect(isInside("/home/me/Bot-10", "/home/me/Bot-10", "linux")).toBe(true);
  });

  it("reads a change's state from its own row", () => {
    expect(registryState(registry("entregue"), ID)).toBe("entregue");
    expect(() => registryState(registry("entregue"), "2026-12-12-99")).toThrow(/registro/);
  });

  it("lists this computer's processes", () => {
    expect(runningProcesses().some((line) => line.includes("node"))).toBe(true);
  });
});

describe("the script and what runs it", () => {
  const source = readFileSync(new URL("./clean-branches.mjs", import.meta.url), "utf8");
  const workflow = (name: string) => parse(readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8"));
  const credentials = { GIT_CONFIG_COUNT: 1, GIT_CONFIG_KEY_0: "credential.https://github.com.helper", GIT_CONFIG_VALUE_0: "!gh auth git-credential" };

  it("never forces git", () => {
    expect(source).not.toMatch(/"-D"|"--force"|"-f"|--delete/);
  });

  it("cleans after a manual merge with main's script, never the pull request's code", () => {
    const { on, permissions, jobs } = workflow("branch-cleanup.yml");
    expect(on).toEqual({ pull_request_target: { types: ["closed"] } });
    expect(permissions).toEqual({});
    expect(jobs.clean.permissions).toEqual({ contents: "write", "pull-requests": "read" });
    for (const part of ["pull_request.merged == true", "pull_request.base.ref == 'main'", "startsWith(github.event.pull_request.head.ref, 'dev/')", "pull_request.head.repo.full_name == github.repository"])
      expect(jobs.clean.if).toContain(part);
    const [checkout, run] = jobs.clean.steps;
    expect(jobs.clean.steps).toHaveLength(2);
    expect(checkout.with).toMatchObject({ ref: "main", "fetch-depth": 0, "persist-credentials": false });
    expect(run.run).toBe('node scripts/clean-branches.mjs --remote "$HEAD_BRANCH"');
    expect(run.env).toMatchObject({ HEAD_BRANCH: "${{ github.event.pull_request.head.ref }}", ...credentials });
  });

  it("cleans after the automatic merge, only when it happened", () => {
    const steps = workflow("auto-merge.yml").jobs.merge.steps;
    expect(steps).toHaveLength(4);
    const [, merge, history, run] = steps;
    expect(merge.id).toBe("merge");
    for (const step of [history, run]) expect(step.if).toBe("steps.merge.outputs.merged == 'true'");
    expect(history.with).toMatchObject({ ref: "main", "fetch-depth": 0, "persist-credentials": false });
    expect(run.run).toBe('node scripts/clean-branches.mjs --remote "$HEAD_BRANCH"');
    expect(run.env).toMatchObject(credentials);
  });

  it("cleans in the background when a Claude Code session starts", () => {
    const { hooks } = JSON.parse(readFileSync(new URL("../.claude/settings.json", import.meta.url), "utf8"));
    expect(hooks.SessionStart).toEqual([
      { matcher: "startup", hooks: [{ type: "command", command: 'node "$CLAUDE_PROJECT_DIR/scripts/clean-branches.mjs"', async: true }] },
    ]);
  });
});
