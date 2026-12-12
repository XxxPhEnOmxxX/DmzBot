// Merges a change's pull request once every workflow it runs has passed (docs/changes/pull-requests.md).
// auto-merge.yml runs main's copy of this file each time one of those workflows finishes, so the last to finish decides.
// GitHub's own auto-merge needs required checks, which a private repository on GitHub Free cannot have (ADR 0003).
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const CHANGE_BRANCH = /^dev\/\d{4}-\d{2}-\d{2}-\d{2}-[a-z0-9-]+$/;
const CI = ".github/workflows/ci.yml";
const PASSED = new Set(["success", "skipped"]);
/** GitHub's limit for a commit status. */
const MAX_DESCRIPTION = 140;

/** @typedef {{ path: string, run_number: number, status: string, conclusion: string | null }} Run */
/** @typedef {{ number: number, draft: boolean, state: string, base: { ref: string }, head: { ref: string, sha: string, repo: { full_name: string } | null } }} Pull */
/** @typedef {(method: string, path: string, body?: Record<string, string>) => Promise<{ status: number, body: any }>} Request */

/**
 * @param {{ repo: string, sha: string, pull: Pull | undefined, runs: Run[], behindBy: number }} facts
 * @returns {{ action: "merge" | "behind" | "wait", reason: string }}
 */
export function decide({ repo, sha, pull, runs, behindBy }) {
  const wait = (reason) => ({ action: /** @type {const} */ ("wait"), reason });
  if (!pull || pull.state !== "open") return wait("no open pull request");
  if (pull.draft) return wait("the pull request is a draft");
  if (pull.base.ref !== "main") return wait(`the base is ${pull.base.ref}`);
  if (pull.head.repo?.full_name !== repo || !CHANGE_BRANCH.test(pull.head.ref)) return wait("the branch is not a change's");
  if (pull.head.sha !== sha) return wait("a newer commit was pushed");

  /** @type {Map<string, Run>} */
  const newest = new Map();
  for (const run of runs) {
    if (run.run_number >= (newest.get(run.path)?.run_number ?? 0)) newest.set(run.path, run);
  }
  if (newest.get(CI)?.conclusion !== "success") return wait("CI is not green");
  const open = [...newest.values()].filter((run) => run.status !== "completed" || !PASSED.has(run.conclusion ?? ""));
  if (open.length) return wait(`not passed: ${open.map((run) => run.path).join(", ")}`);
  if (behindBy > 0) return { action: "behind", reason: `main has ${behindBy} commit(s) the branch lacks` };
  return { action: "merge", reason: "every run passed on a branch that contains main" };
}

/**
 * @param {{ request: Request, repo: string, sha: string, branch: string }} options
 * @returns {Promise<boolean>} whether it merged
 */
export async function autoMerge({ request, repo, sha, branch }) {
  const read = async (path) => {
    const { status, body } = await request("GET", path);
    if (status !== 200) throw new Error(`GET ${path} answered ${status}`);
    return body;
  };
  const block = async (description) => {
    const { status } = await request("POST", `/statuses/${sha}`, {
      state: "failure",
      context: "Merge automático",
      description: description.slice(0, MAX_DESCRIPTION),
    });
    if (status !== 201) throw new Error(`The commit status answered ${status}`);
  };

  const head = encodeURIComponent(`${repo.split("/")[0]}:${branch}`);
  const [pull] = await read(`/pulls?state=open&base=main&head=${head}`);
  const { total_count: total, workflow_runs: runs } = await read(`/actions/runs?event=pull_request&head_sha=${sha}&per_page=100`);
  if (total > runs.length) throw new Error(`Read ${runs.length} of ${total} runs`);
  const { behind_by: behindBy } = await read(`/compare/main...${sha}`);

  const { action, reason } = decide({ repo, sha, pull, runs, behindBy });
  console.log(`${action}: ${reason}`);
  if (action === "behind") await block("A main avançou: traga-a com git merge main e faça um novo push.");
  if (action !== "merge") return false;

  const { status, body } = await request("PUT", `/pulls/${pull.number}/merge`, { merge_method: "merge", sha });
  if (status === 200 && body.merged) return true;
  console.log(`GitHub refused the merge (${status}): ${body.message ?? "no reason given"}`);
  await block(`O GitHub recusou o merge (${status}): ${body.message ?? "sem motivo"}`);
  return false;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_OUTPUT, HEAD_SHA, HEAD_BRANCH } = process.env;
  if (!GH_TOKEN || !GITHUB_REPOSITORY || !HEAD_SHA || !HEAD_BRANCH) throw new Error("Missing the run's environment");
  const merged = await autoMerge({
    repo: GITHUB_REPOSITORY,
    sha: HEAD_SHA,
    branch: HEAD_BRANCH,
    request: async (method, path, body) => {
      const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}${path}`, {
        method,
        headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json() };
    },
  });
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `merged=${merged}\n`);
}
