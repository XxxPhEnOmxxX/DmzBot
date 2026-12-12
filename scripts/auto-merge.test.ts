import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { autoMerge, decide } from "./auto-merge.mjs";

const REPO = "dmz/bot";
const SHA = "a".repeat(40);
const BRANCH = "dev/2026-12-11-09-merge-automatico";

const pull = (over = {}) => ({
  number: 4,
  draft: false,
  state: "open",
  base: { ref: "main" },
  head: { ref: BRANCH, sha: SHA, repo: { full_name: REPO } },
  ...over,
});
const run = (path: string, conclusion: string | null = "success", over = {}) => ({
  path: `.github/workflows/${path}`,
  run_number: 1,
  status: conclusion ? "completed" : "in_progress",
  conclusion,
  ...over,
});
const given = (over = {}) => ({ repo: REPO, sha: SHA, pull: pull(), runs: [run("ci.yml")], behindBy: 0, ...over });

describe("auto-merge decision", () => {
  it("merges a ready change whose every run passed and which contains main", () => {
    expect(decide(given({ runs: [run("ci.yml"), run("server-installer.yml"), run("docs.yml", "skipped")] })).action).toBe("merge");
  });

  it.each([
    ["no open pull request", { pull: undefined }],
    ["a draft", { pull: pull({ draft: true }) }],
    ["a closed pull request", { pull: pull({ state: "closed" }) }],
    ["another base", { pull: pull({ base: { ref: "release" } }) }],
    ["a branch that is no change's", { pull: pull({ head: { ref: "claude/x", sha: SHA, repo: { full_name: REPO } } }) }],
    ["a fork", { pull: pull({ head: { ref: BRANCH, sha: SHA, repo: { full_name: "other/bot" } } }) }],
    ["a deleted fork", { pull: pull({ head: { ref: BRANCH, sha: SHA, repo: null } }) }],
    ["a commit that is no longer the newest", { pull: pull({ head: { ref: BRANCH, sha: "b".repeat(40), repo: { full_name: REPO } } }) }],
    ["no CI run", { runs: [run("server-installer.yml")] }],
    ["a skipped CI run", { runs: [run("ci.yml", "skipped")] }],
    ["a failed CI run", { runs: [run("ci.yml", "failure")] }],
    ["a cancelled CI run", { runs: [run("ci.yml", "cancelled")] }],
    ["another workflow's failure", { runs: [run("ci.yml"), run("server-installer.yml", "failure")] }],
    ["another workflow still running", { runs: [run("ci.yml"), run("server-installer.yml", null)] }],
  ])("leaves %s alone", (_case, over) => {
    expect(decide(given(over)).action).toBe("wait");
  });

  it("reads each workflow's newest run only, so a draft's red CI does not outlive the ready run, nor an old green a new red", () => {
    const older = { run_number: 7 };
    const newer = { run_number: 8 };
    expect(decide(given({ runs: [run("ci.yml", "failure", older), run("ci.yml", "success", newer)] })).action).toBe("merge");
    expect(decide(given({ runs: [run("ci.yml", "failure", newer), run("ci.yml", "success", older)] })).action).toBe("wait");
  });

  it("reports a green change that main left behind instead of merging it", () => {
    expect(decide(given({ behindBy: 2 })).action).toBe("behind");
  });
});

describe("auto-merge against GitHub", () => {
  /** Answers the script's calls and records the ones that write. */
  function github({ behindBy = 0, merge = { status: 200, body: { merged: true } }, pulls = [pull()], runs = [run("ci.yml")] } = {}) {
    const writes: { method: string; path: string; body: Record<string, string> }[] = [];
    const request = async (method: string, path: string, body?: Record<string, string>) => {
      if (method !== "GET") writes.push({ method, path, body: body! });
      if (path.startsWith("/pulls?")) return { status: 200, body: pulls };
      if (path.startsWith("/actions/runs?")) return { status: 200, body: { total_count: runs.length, workflow_runs: runs } };
      if (path.startsWith("/compare/")) return { status: 200, body: { behind_by: behindBy } };
      if (path.endsWith("/merge")) return merge;
      return { status: 201, body: {} };
    };
    return { request, writes };
  }

  it("merges with a merge commit, pinned to the commit that was tested", async () => {
    const { request, writes } = github();
    expect(await autoMerge({ request, repo: REPO, sha: SHA, branch: BRANCH })).toBe(true);
    expect(writes).toEqual([{ method: "PUT", path: "/pulls/4/merge", body: { merge_method: "merge", sha: SHA } }]);
  });

  it("marks the commit red when main moved on, which wakes the agent that watches the pull request", async () => {
    const { request, writes } = github({ behindBy: 1 });
    await autoMerge({ request, repo: REPO, sha: SHA, branch: BRANCH });
    expect(writes).toEqual([{ method: "POST", path: `/statuses/${SHA}`, body: expect.objectContaining({ state: "failure", context: "Merge automático" }) }]);
  });

  it("marks the commit red when GitHub refuses the merge", async () => {
    const { request, writes } = github({ merge: { status: 403, body: { merged: false } } });
    expect(await autoMerge({ request, repo: REPO, sha: SHA, branch: BRANCH })).toBe(false);
    expect(writes.at(-1)).toMatchObject({ path: `/statuses/${SHA}`, body: { state: "failure", description: expect.stringContaining("403") } });
    expect(writes.at(-1)!.body.description.length).toBeLessThanOrEqual(140);
  });

  it("writes nothing for a draft", async () => {
    const { request, writes } = github({ pulls: [pull({ draft: true })] });
    expect(await autoMerge({ request, repo: REPO, sha: SHA, branch: BRANCH })).toBe(false);
    expect(writes).toEqual([]);
  });

  it("stops on a failed read instead of deciding without it", async () => {
    const request = async () => ({ status: 500, body: {} });
    await expect(autoMerge({ request, repo: REPO, sha: SHA, branch: BRANCH })).rejects.toThrow("500");
  });

  it("stops when the runs do not fit one page, where a failure could hide", async () => {
    const { request } = github();
    const paged = async (method: string, path: string, body?: Record<string, string>) =>
      path.startsWith("/actions/runs?") ? { status: 200, body: { total_count: 101, workflow_runs: [run("ci.yml")] } } : request(method, path, body);
    await expect(autoMerge({ request: paged, repo: REPO, sha: SHA, branch: BRANCH })).rejects.toThrow("101");
  });
});

describe("auto-merge workflow", () => {
  const folder = new URL("../.github/workflows/", import.meta.url);
  const read = (name: string) => parse(readFileSync(new URL(name, folder), "utf8"));
  const workflow = read("auto-merge.yml");

  it("listens to every workflow a pull request runs, so the last one to finish decides", () => {
    const onPulls = readdirSync(folder)
      .filter((name) => name !== "ci-stop-closed.yml")
      .map(read)
      .filter((candidate) => candidate.on && typeof candidate.on === "object" && "pull_request" in candidate.on)
      .map((candidate) => candidate.name);
    expect([...workflow.on.workflow_run.workflows].sort()).toEqual(onPulls.sort());
    expect(workflow.on.workflow_run.types).toEqual(["completed"]);
    expect(Object.keys(workflow.on)).toEqual(["workflow_run"]);
  });

  it("starts a runner only for a change's green run, and never for a fork", () => {
    const condition = workflow.jobs.merge.if;
    expect(condition).toContain("github.event.workflow_run.event == 'pull_request'");
    expect(condition).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(condition).toContain("startsWith(github.event.workflow_run.head_branch, 'dev/')");
    expect(condition).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
  });

  it("runs main's script with write access, never the pull request's code", () => {
    const [checkout, merge] = workflow.jobs.merge.steps;
    expect(checkout.with).toEqual({ ref: "main", "persist-credentials": false, "sparse-checkout": "scripts/auto-merge.mjs", "sparse-checkout-cone-mode": false });
    expect(merge.run).toBe("node scripts/auto-merge.mjs");
    expect(workflow.permissions).toEqual({});
    expect(workflow.jobs.merge.permissions).toEqual({ actions: "read", contents: "write", "pull-requests": "write", statuses: "write" });
  });
});
