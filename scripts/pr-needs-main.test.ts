import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GLOBAL_FILES, isGlobal, mainState, overlapReasons, prNeedsMain } from "./pr-needs-main.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const fresh = { conflicts: [] as string[], merges: 1, hours: 1 };
const rules = (mine: string[], theirs: string[], over: Partial<typeof fresh> = {}) =>
  overlapReasons({ mine, theirs, ...fresh, ...over }).map(({ rule }) => rule);

describe("whether a green pull request must take main", () => {
  it("does not when main changed somewhere else", () => {
    expect(rules(["server/drivers/claude.ts"], ["server/routes/usage.ts", "src/App.tsx"])).toEqual([]);
  });

  it("does for the same file, the same folder and a text conflict", () => {
    expect(rules(["server/a/x.ts"], ["server/a/x.ts"])).toEqual(["mesmo arquivo"]);
    expect(rules(["server/a/x.ts"], ["server/a/y.ts"])).toEqual(["mesma pasta"]);
    expect(rules(["docs/a.md"], ["docs/a.md"], { conflicts: ["docs/a.md"] })).toEqual(["conflito de texto"]);
  });

  it("does not take a folder inside a folder for the same one", () => {
    expect(rules(["server/a.ts"], ["server/routes/b.ts"])).toEqual([]);
  });

  it("leaves documents to the text conflict, but not the skills and prompts the product reads", () => {
    expect(rules(["docs/ci.md", "AGENTS.md", ".superpowers/sdd/x/ledger.md"], ["docs/ci.md", "AGENTS.md", "docs/b.md"])).toEqual([]);
    expect(rules(["skills/x/SKILL.md"], ["skills/x/SKILL.md"])).toEqual(["mesmo arquivo"]);
  });

  it("does for a file that counts for everything, on either side", () => {
    expect(rules(["src/App.tsx"], ["pnpm-lock.yaml"])).toEqual(["arquivo global"]);
    expect(rules(["vite.config.ts"], ["src/App.tsx"])).toEqual(["arquivo global"]);
    for (const file of ["package.json", "tsconfig.server.json", ".github/workflows/ci.yml", "scripts/ci-scope.mjs", "third_party/browser/x", "scripts/testing/file-size-ratchet.test.ts"]) {
      expect(isGlobal(file), file).toBe(true);
    }
    for (const file of ["scripts/testing/deploy-e2e.test.ts", "server/index.ts", "src/lib/package.json.ts"]) expect(isGlobal(file), file).toBe(false);
  });

  it("does not for a global file when the other side changed only documents", () => {
    expect(rules(["package.json"], ["docs/changes/README.md"])).toEqual([]);
    expect(rules(["docs/changes/README.md"], ["package.json"])).toEqual([]);
  });

  it("does for a base more than 10 merges or 24 hours old", () => {
    expect(rules(["a/x.ts"], ["b/y.ts"], { merges: 10, hours: 24 })).toEqual([]);
    expect(rules(["a/x.ts"], ["b/y.ts"], { merges: 11 })).toEqual(["base velha"]);
    expect(rules(["a/x.ts"], ["b/y.ts"], { hours: 24.1 })).toEqual(["base velha"]);
  });

  it("names only global files that exist", () => {
    expect(GLOBAL_FILES.filter((file) => !existsSync(join(ROOT, file)))).toEqual([]);
  });
});

describe("main's own CI", () => {
  const run = (createdAt: string, over: object = {}) => ({ status: "completed", conclusion: "success", attempt: 1, createdAt, url: `u${createdAt}`, ...over });

  it("is what its newest finished run says; a run in progress does not hold merges", () => {
    expect(mainState([run("1", { conclusion: "failure" }), run("2")]).state).toBe("verde");
    expect(mainState([run("2", { conclusion: "failure" }), run("1")])).toEqual({ state: "vermelha", url: "u2" });
    expect(mainState([run("3", { status: "in_progress", conclusion: "" }), run("2", { conclusion: "failure" })]).state).toBe("vermelha");
    expect(mainState([run("2", { conclusion: "timed_out" })]).state).toBe("vermelha");
  });

  it("is unknown with no run, a cancelled one, or one being run again", () => {
    expect(mainState([]).state).toBe("não sei");
    expect(mainState([run("1", { conclusion: "skipped" })]).state).toBe("não sei");
    expect(mainState([run("2", { conclusion: "cancelled" }), run("1")]).state).toBe("não sei");
    expect(mainState([run("2", { status: "in_progress", conclusion: "", attempt: 2 }), run("1")]).state).toBe("não sei");
  });
});

describe("the answer for a branch", () => {
  const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const green = JSON.stringify([{ status: "completed", conclusion: "success", attempt: 1, createdAt: "2026-12-21T00:00:00Z", url: "https://example.com/1" }]);
  let root: string;
  let work: string;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: work, env: ENV, encoding: "utf8", stdio: "pipe" }).trim();
  const commit = (file: string, text = file) => {
    mkdirSync(dirname(join(work, file)), { recursive: true });
    writeFileSync(join(work, file), text);
    git("add", ".");
    git("commit", "-qm", file);
  };
  const ask = (over = {}) => prNeedsMain({ cwd: work, branch: "dev/x", env: ENV, repo: "dmz/bot", gh: () => green, ...over });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "pr-needs-main-"));
    work = join(root, "work");
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "origin.git")]);
    execFileSync("git", ["init", "-q", "-b", "main", work]);
    git("remote", "add", "origin", join(root, "origin.git"));
    commit("a/x.ts");
    git("push", "-q", "origin", "main");
    git("checkout", "-qb", "dev/x");
    commit("b/mine.ts");
    git("push", "-q", "origin", "dev/x");
    git("checkout", "-q", "main");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const land = (file: string, text?: string) => {
    commit(file, text);
    git("push", "-q", "origin", "main");
  };

  it("is no, in one line, for a branch that holds main or that main did not touch", () => {
    expect(ask()).toMatchObject({ needs: false, exitCode: 0 });
    land("c/other.ts");
    const answer = ask();
    expect(answer).toMatchObject({ needs: false, main: "verde", exitCode: 0 });
    expect(answer.line).toMatch(/^dev\/x em [0-9a-f]{10}: NÃO precisa juntar a main .*main verde/);
    expect(answer.line).not.toContain("\n");
  });

  it("is yes with the reason and the files", () => {
    land("b/theirs.ts");
    const answer = ask();
    expect(answer).toMatchObject({ needs: true, exitCode: 1 });
    expect(answer.line).toMatch(/SIM.*mesma pasta \(b\)/);
    land("b/mine.ts", "another");
    expect(ask().line).toMatch(/conflito de texto \(b\/mine\.ts\); mesmo arquivo \(b\/mine\.ts\)/);
  });

  it("lets nothing merge on a red main or one it cannot read", () => {
    expect(ask({ gh: () => green.replace("success", "failure") })).toMatchObject({ needs: false, main: "vermelha", exitCode: 2 });
    const offline = ask({ gh: () => { throw new Error("HTTP 503"); } });
    expect(offline).toMatchObject({ needs: false, main: "não sei", exitCode: 2 });
    expect(offline.line).toMatch(/não sei.*não mesclar/);
    expect(ask({ gh: () => "<html>" })).toMatchObject({ main: "não sei", exitCode: 2 });
  });

  it("is yes when it cannot tell", () => {
    expect(ask({ branch: "dev/missing" })).toMatchObject({ needs: true, exitCode: 1 });
    git("remote", "set-url", "origin", join(root, "gone.git"));
    const answer = ask();
    expect(answer).toMatchObject({ needs: true, exitCode: 1 });
    expect(answer.line).toMatch(/dúvida/);
    expect(answer.line).not.toContain("\n");
  });
});
