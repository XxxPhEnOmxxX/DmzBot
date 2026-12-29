import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { withAttempts } from "./ci-duckdb-extensions.mjs";
import { EVALS_LANE, PACKAGED_SERVER_LANE, vitestLane } from "./ci-linux-lanes.mjs";
import { ciOutputs, JOB_TESTS, SELECTABLE_JOBS, vitestMatrix } from "./ci-scope.mjs";
import { evaluate, interpolate } from "./testing/github-expression.ts";

const workflow = parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"));
const requiredRuntimeJobs = ["build", "vitest", "behavior-evals", "packaged-server", "bot-box", "database-load"];
/** Which runs start at all: the nightly run only while its repository variable is "on", a push to main unless its own is
 * "off" (docs/ci.md, DmzBot's repository). */
const SWITCHES = "(github.event_name != 'schedule' || vars.CI_NIGHTLY == 'on') && (github.event_name != 'push' || vars.CI_MAIN_PUSH != 'off')";

function runGate(needs: Record<string, unknown>) {
  // Execute the actual gate, not a duplicate of its success/failure logic.
  const command = workflow.jobs.gate.steps[0].run as string;
  const script = command.match(/node --input-type=module -e '([\s\S]+)'/);
  expect(script).not.toBeNull();
  const check = spawnSync(process.execPath, ["--input-type=module", "-e", script![1]], {
    env: { ...process.env, NEEDS: JSON.stringify(needs) },
    encoding: "utf8",
    timeout: 5_000,
  });
  expect(check.error).toBeUndefined();
  return check;
}

/** The gate's needs when static selected `selected`: each required job ran exactly when selected. */
function gateNeeds(selected: string[]) {
  return {
    static: { result: "success", outputs: { jobs: JSON.stringify(selected) } },
    ...Object.fromEntries(requiredRuntimeJobs.map((job) => [job, { result: selected.includes(job) ? "success" : "skipped" }])),
  };
}

describe("CI concurrency", () => {
  it("supersedes old PR checks but never cancels a running main or merge-queue run", () => {
    expect(workflow.on.push.branches).toEqual(["main"]);
    expect(workflow.on).toHaveProperty("merge_group");
    expect(workflow.concurrency["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
  });

  it("gives every push to main its own run, and every other run a group no push joins", () => {
    // A push's group is its commit, so no merge cancels or replaces another
    // merge's run and a red main names the merge that broke it. A merge group
    // has its own ref; the nightly run and each manual run (the release lane
    // among them) are named by event and branch, so a push never replaces one
    // that is waiting.
    expect(workflow.concurrency.group).toBe(
      "ci-${{ github.event_name == 'merge_group' && github.event.merge_group.head_ref || github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || github.event_name == 'push' && format('push-{0}', github.sha) || format('{0}-{1}', github.event_name, github.ref) }}",
    );
  });

  it("validates the model manifest before anything lands on main", () => {
    const step = workflow.jobs.static.steps.find((candidate: { name?: string }) => candidate.name === "Validate the model manifest");
    expect(step.run).toContain("scripts/check-model-manifest.mjs");
    expect(workflow.on.pull_request).toBeDefined();
  });

  it("runs the full lane every night", () => {
    expect(workflow.on.schedule).toEqual([{ cron: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
  });

  it("stops a closed PR's run by joining ci.yml's PR group", () => {
    const stop = parse(readFileSync(new URL("../.github/workflows/ci-stop-closed.yml", import.meta.url), "utf8"));
    expect(stop.on).toEqual({ pull_request: { types: ["closed"] } });
    expect(stop.concurrency).toEqual({ group: "ci-pr-${{ github.event.pull_request.number }}", "cancel-in-progress": true });
    // For pull_request events ci.yml's group expression reduces to pr-<number>.
    expect(workflow.concurrency.group).toContain("github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number)");
  });

  it("never lets a merged PR's stop run join main's group", () => {
    // A merged PR's closed event reports the base branch as github.ref, so a
    // ref-named group would cancel main's CI on every merge.
    const stop = parse(readFileSync(new URL("../.github/workflows/ci-stop-closed.yml", import.meta.url), "utf8"));
    expect(stop.concurrency.group).not.toContain("github.ref");
    expect(stop.concurrency.group).toContain("github.event.pull_request.number");
    expect(stop.permissions).toEqual({});
  });

  it("allows cancelled summary jobs to stop without skipping failure reporting", () => {
    expect(workflow.jobs.gate.if).toBe(`\${{ !cancelled() && ${SWITCHES} }}`);
    expect(workflow.jobs.gate.needs).toEqual(["static", ...requiredRuntimeJobs]);
  });

  it("schedules one read-only final gate over the selected platform matrix", () => {
    expect(workflow.jobs.gate.name).toBe("CI");
    expect(workflow.jobs.gate.strategy).toBeUndefined();
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(workflow.jobs.vitest.strategy.matrix).toBe("${{ fromJSON(needs.static.outputs.vitest_matrix) }}");
    expect(workflow.jobs.vitest["timeout-minutes"]).toBe("${{ matrix.os == 'ubuntu-latest' && 25 || matrix.os == 'macos-latest' && 40 || 30 }}");
    // Ubuntu 26.04 (today's ubuntu-latest) lets bubblewrap box the Cloud e2e fixtures; the Linux shards keep 24.04.
    expect(workflow.jobs.vitest["runs-on"]).toBe("${{ matrix.os == 'ubuntu-latest' && 'ubuntu-24.04' || matrix.os }}");
  });

  it("runs each selected platform's own shards, and its e2e files, from ci-scope's matrix", () => {
    expect(workflow.jobs.static.outputs.vitest_matrix).toBe("${{ steps.scope.outputs.vitest_matrix }}");
    expect(workflow.jobs.vitest.name).toBe("vitest (${{ matrix.os }}, ${{ matrix.part }})");
    const run = (workflow.jobs.vitest.steps as { name?: string; run?: string; env?: Record<string, string> }[])
      .find((step) => step.name === "Run tests")!;
    expect(run.run).toContain("pnpm exec vitest run ${{ matrix.files }} --shard=${{ matrix.shard }}/${{ matrix.shards }} ");
    expect(run.env?.DMZ_VITEST_E2E).toBe("${{ matrix.e2e }}");
    expect(run.env?.DMZ_VITEST_SUBSET).toBe("${{ matrix.files }}");
    expect(run.env?.DMZ_VITEST_SKIP).toBe("${{ matrix.skip }}");
    expect(run.env?.DMZ_VITEST_WORKERS).toBe("${{ matrix.workers }}");
    const { include } = vitestMatrix(["macos-latest", "ubuntu-latest", "windows-latest"]);
    for (const os of ["macos-latest", "ubuntu-latest", "windows-latest"]) {
      const shards = include.filter((entry) => entry.os === os);
      expect(shards.map((entry) => entry.shard)).toEqual(Array.from({ length: shards[0]!.shards }, (_, i) => i + 1));
      expect(new Set(shards.map((entry) => entry.e2e))).toEqual(new Set([os === "ubuntu-latest" ? "all" : "host"]));
    }
    const units = (workflow.jobs.vitest.steps as { name?: string; if?: string; run?: string; "timeout-minutes"?: number }[]).find((step) => step.name === "Node unit tests")!;
    expect(units.run).toBe("pnpm test:node");
    expect(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts["test:node"]).toBe('node --test "shared/*.node-test.mjs"');
    expect(units["timeout-minutes"]).toBe(5);
    // Once per platform's full run, and beside the locale tests, never once per shard.
    expect(units.if).toBe("matrix.node_tests");
    // Browser jobs keep one job per platform, and the packaged server one per platform ci-scope names.
    expect(workflow.jobs["browser-identity"].strategy.matrix.os).toBe("${{ fromJSON(needs.static.outputs.vitest_os) }}");
    expect(workflow.jobs["browser-driver"].strategy.matrix.os).toBe("${{ fromJSON(needs.static.outputs.vitest_os) }}");
    expect(workflow.jobs["packaged-server"].strategy.matrix.os).toBe("${{ fromJSON(needs.static.outputs.packaged_server_os) }}");
  });

  it("runs the packaged server smoke on Linux alone", () => {
    // The server mode with its bot box only comes up on Linux (14-28), so no Windows or macOS copy of the smoke remains.
    expect(ciOutputs({ checks: [] }, ["macos-latest", "ubuntu-latest", "windows-latest"]).packaged_server_os).toEqual(["ubuntu-latest"]);
  });

  it("gives a PR no macOS job besides the vitest shards", () => {
    const macosJobs = Object.entries(workflow.jobs as Record<string, { "runs-on": string; strategy?: { matrix?: { os?: unknown } } }>)
      .filter(([, job]) => job["runs-on"] === "macos-latest" || JSON.stringify(job.strategy?.matrix?.os ?? "").includes("macos"))
      .map(([name]) => name);
    expect(macosJobs.sort()).toEqual([]);
  });

  it("makes a release wait for its commit's CI gate before any draft", () => {
    const release = parse(readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8"));
    expect(release.jobs.assemble.needs).toContain("ci");
    expect(release.jobs.ci.needs).toBe("prepare");
    expect(release.jobs.ci.permissions).toEqual({ actions: "write", contents: "write" });
    const wait = release.jobs.ci.steps.find((step: { run?: string }) => step.run === "node scripts/release-ci.mjs");
    expect(wait.if).toBe("${{ !inputs.ship_without_ci }}");
    expect(wait.env).toMatchObject({ SHA: "${{ needs.prepare.outputs.sha }}", VERSION: "${{ needs.prepare.outputs.version }}" });
    // The script reads ci.yml's gate by its job name.
    expect(readFileSync(new URL("./release-ci.mjs", import.meta.url), "utf8")).toContain(`job.name === "${workflow.jobs.gate.name}"`);
    // The release lane is a branch, so its runs get their own concurrency group.
    expect(workflow.on).toHaveProperty("workflow_dispatch");
  });

  it("checks out every module the release gate imports", () => {
    const release = parse(readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8"));
    const checkout = release.jobs.ci.steps.find((step: { uses?: string }) => step.uses?.startsWith("actions/checkout@"));
    const sparse = (checkout.with["sparse-checkout"] as string).split("\n").map((line) => line.trim()).filter(Boolean);
    // Every local module the gate loads, followed through the modules it imports in turn.
    const loaded = new Set<string>(["release-ci.mjs"]);
    for (const file of loaded) {
      for (const match of readFileSync(new URL(`./${file}`, import.meta.url), "utf8").matchAll(/^import .* from "\.\/([^"]+)";$/gm)) loaded.add(match[1]);
    }
    const imports = [...loaded].map((file) => `scripts/${file}`);
    expect(imports).toContain("scripts/ci-scope.mjs");
    expect(imports).toContain("scripts/ci-import-graph.mjs");
    expect(sparse.sort()).toEqual(imports.sort());
  });

  describe("a release (ADR 0009)", () => {
    type Step = { name?: string; id?: string; uses?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, unknown> };
    const read = (name: string) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");
    const release = parse(read("release.yml"));
    const steps = (job: string) => release.jobs[job].steps as Step[];
    const script = (job: string) => steps(job).map((step) => step.run ?? "").join("\n");

    it("starts by hand only, and has no way to publish", () => {
      expect(Object.keys(release.on)).toEqual(["workflow_dispatch"]);
      expect(Object.keys(release.on.workflow_dispatch.inputs).sort()).toEqual(["ref", "ship_without_ci"]);
      expect(read("release.yml")).not.toMatch(/--draft=false|--latest|gh workflow run/);
    });

    it("drafts only after the CI gate, the server image and the provisioning package passed", () => {
      expect(Object.keys(release.jobs).sort()).toEqual(["assemble", "ci", "deploy", "image", "prepare"]);
      expect([...release.jobs.assemble.needs].sort()).toEqual(["ci", "deploy", "image", "prepare"]);
      // A condition here could let a draft through a failed need.
      expect(release.jobs.assemble.if).toBeUndefined();
      for (const job of ["ci", "deploy", "image"]) expect(release.jobs[job].needs, job).toBe("prepare");
    });

    it("builds and proves the pinned commit's image through docker.yml", () => {
      expect(release.jobs.image.uses).toBe("./.github/workflows/docker.yml");
      expect(release.jobs.image.with).toEqual({ ref: "${{ needs.prepare.outputs.sha }}" });
      // GitHub refuses a call whose job asks for more than the caller grants, even a job that will be skipped.
      const docker = parse(read("docker.yml"));
      expect(release.jobs.image.permissions).toEqual(docker.jobs.publish.permissions);
      expect(docker.jobs.publish.if).toBe("github.event_name == 'release'");
    });

    // 2026-12-12-09, Task 4: the package a company's VM runs (scripts/pack-deploy.sh), signed keyless by this workflow.
    it("signs the provisioning package in a job of its own, the only one here that asks for an identity", () => {
      const asking = Object.entries(release.jobs).filter(([, job]) => (job as { permissions?: Record<string, string> }).permissions?.["id-token"]).map(([name]) => name);
      // image passes it on to docker.yml's publish job, which runs only on a published release.
      expect(asking.sort()).toEqual(["deploy", "image"]);
      expect(release.jobs.deploy.permissions).toEqual({ contents: "read", "id-token": "write" });
      const deploy = steps("deploy");
      const checkout = deploy.find((step) => step.uses?.startsWith("actions/checkout@"))!;
      expect(checkout.with).toMatchObject({ ref: "${{ needs.prepare.outputs.sha }}", "persist-credentials": false });
      const installer = deploy.find((step) => step.uses?.startsWith("sigstore/cosign-installer@"))!;
      expect(installer.uses).toBe("sigstore/cosign-installer@881c63bd87e38389154debd8331404ce7ca8a3ab");
      expect(installer.with).toEqual({ "cosign-release": "v3.1.6" });
      expect(release.jobs.deploy.env).toEqual({ VERSION: "${{ needs.prepare.outputs.version }}" });
      const run = script("deploy");
      expect(run).toContain('bash scripts/pack-deploy.sh "$VERSION" "$RUNNER_TEMP/deploy"');
      expect(run).toContain('cosign sign-blob --yes --bundle "$package.sigstore.json" "$package"');
      // Checked as a VM will check it: this workflow, at the ref it ran from, through GitHub's issuer.
      expect(run).toContain('cosign verify-blob --bundle "$package.sigstore.json" --certificate-identity "https://github.com/$GITHUB_REPOSITORY/.github/workflows/release.yml@$GITHUB_REF" --certificate-oidc-issuer https://token.actions.githubusercontent.com "$package"');
      const upload = deploy.find((step) => step.uses?.startsWith("actions/upload-artifact@"))!;
      expect(upload.with).toMatchObject({ name: "deploy-package", path: "${{ runner.temp }}/deploy/*", "if-no-files-found": "error", "retention-days": 1 });
      const downloads = steps("assemble").filter((step) => step.uses?.startsWith("actions/download-artifact@")).map((step) => step.with);
      expect(downloads).toContainEqual({ name: "deploy-package", path: "assets" });
    });

    // E11: the draft's other files are 6a.9's of 2026-12-14-26 to change; only the package's place is asserted here.
    it.skipIf(process.platform === "win32")("lists the package and its signature in SHA256SUMS.txt, and refuses a draft without them", () => {
      const check = steps("assemble").find((step) => step.name?.startsWith("Refuse an unexpected file set"))!;
      const root = mkdtempSync(join(tmpdir(), "dmz-release-assets-"));
      try {
        const assets = join(root, "assets");
        const run = (files: string[]) => {
          rmSync(assets, { recursive: true, force: true });
          mkdirSync(assets);
          for (const file of files) writeFileSync(join(assets, file), `${file}\n`);
          return spawnSync("bash", ["-e", "-c", check.run!], { cwd: root, env: { PATH: "/usr/bin:/bin", VERSION: "0.2.0" }, encoding: "utf8" });
        };
        const installers = ["DmzBot-0.2.0-setup.exe", "DmzBot-setup.exe"];
        const signed = ["dmzbot-deploy-0.2.0.tar.gz", "dmzbot-deploy-0.2.0.tar.gz.sigstore.json"];
        const done = run(signed);
        expect(done.status, done.stdout + done.stderr).toBe(0);
        const sums = readFileSync(join(assets, "SHA256SUMS.txt"), "utf8");
        for (const file of signed) expect(sums).toMatch(new RegExp(`^[0-9a-f]{64}  ${file.replaceAll(".", "\\.")}$`, "m"));
        expect(run([signed[0]!]).status).not.toBe(0);
        // The desktop installer is gone: a draft that carries one is refused.
        expect(run([...installers, ...signed]).status).not.toBe(0);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    it("makes a draft prerelease from the version's own notes, on the pinned commit", () => {
      const create = steps("assemble").find((step) => step.run?.includes("gh release create"))!;
      for (const flag of ["--draft", "--prerelease", '--target "$SHA"', '--notes-file "docs/releases/$VERSION.md"']) expect(create.run, flag).toContain(flag);
      expect(create.env!.SHA).toBe("${{ needs.prepare.outputs.sha }}");
      expect(script("prepare")).toContain("docs/releases/$VERSION.md");
      expect(release.jobs.assemble.permissions).toEqual({ contents: "write" });
    });

    it("needs no secret and knows no mirror, in any workflow", () => {
      for (const name of readdirSync(new URL("../.github/workflows/", import.meta.url))) {
        expect(read(name), name).not.toMatch(/dmzbot-releases|RELEASES_PAT|MAC_CERT|APPLE_API/);
      }
      expect(read("release.yml")).not.toContain("secrets.");
    });

    it.skipIf(process.platform === "win32")("refuses a version that is already published, or that has no notes", () => {
      const refuse = steps("prepare").filter((step) => step.name?.startsWith("Refuse"));
      expect(refuse).toHaveLength(2);
      const root = mkdtempSync(join(tmpdir(), "dmz-release-prepare-"));
      try {
        mkdirSync(join(root, "docs/releases"), { recursive: true });
        writeFileSync(join(root, "docs/releases/0.2.0.md"), "# DmzBot 0.2.0\n");
        writeFileSync(join(root, "docs/releases/0.2.1.md"), "");
        const all = (VERSION: string, gh: string) => {
          writeFileSync(join(root, "gh"), `#!/bin/sh\n${gh}\n`, { mode: 0o755 });
          return refuse.map((step) => spawnSync("bash", ["-e", "-c", step.run!], {
            cwd: root, env: { PATH: `${root}:/usr/bin:/bin`, GITHUB_REPOSITORY: "o/r", VERSION }, encoding: "utf8",
          }).status);
        };
        const missing = 'echo "release not found" >&2; exit 1';
        expect(all("0.2.0", missing)).toEqual([0, 0]);
        expect(all("0.2.0", "echo false")).toEqual([1, 0]);
        // GitHub did not answer: not knowing is no permission.
        expect(all("0.2.0", 'echo "HTTP 502" >&2; exit 1')).toEqual([1, 0]);
        expect(all("0.3.0", missing)).toEqual([0, 1]);
        expect(all("0.2.1", missing)).toEqual([0, 1]);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  it("lets the scope read the previous commit's CI and a pull request's labels, and nothing more", () => {
    // ci-scope.mjs runs a push's docs- or version-only diff without the runtime
    // jobs only when the commit before it has its own green run, and a PR's
    // Windows jobs when it carries the windows label.
    expect(workflow.jobs.static.permissions).toEqual({ contents: "read", actions: "read", "pull-requests": "read" });
    const scope = workflow.jobs.static.steps.find((step: { id?: string }) => step.id === "scope");
    expect(scope.env).toEqual({
      GH_TOKEN: "${{ github.token }}",
      DMZ_CI_LINUX_IN_STATIC: "${{ runner.environment == 'self-hosted' }}",
      DMZ_CI_MACOS: "${{ vars.CI_MACOS == 'on' && 'on' || 'off' }}",
      DMZ_CI_WINDOWS: "${{ vars.CI_WINDOWS == 'on' && 'on' || 'off' }}",
    });
    for (const [name, job] of Object.entries(workflow.jobs) as [string, { permissions?: unknown }][]) {
      if (name !== "static") expect(job.permissions, name).toBeUndefined();
    }
  });

  it("reports every known flaky test that needed a retry in the vitest job summary", () => {
    const steps = workflow.jobs.vitest.steps as { name?: string; run?: string; if?: string; env?: Record<string, string> }[];
    const tests = steps.findIndex((step) => step.name === "Run tests");
    const report = steps.findIndex((step) => step.run === "node scripts/testing/ci-retry-summary.mjs");
    expect(report).toBe(tests + 1);
    expect(steps[report]!.if).toBe("${{ !cancelled() }}");
    // The runner context exists only at step level, never in a job's env.
    expect(workflow.jobs.vitest.env).toBeUndefined();
    for (const step of [steps[tests]!, steps[report]!]) {
      expect(step.env?.DMZ_VITEST_RETRY_LOG).toBe("${{ runner.temp }}/vitest-retries.jsonl");
    }
    expect(readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8")).toContain('runner: "./scripts/testing/ci-retry-runner.ts"');
  });

  it.each(requiredRuntimeJobs)("fails closed for every required %s outcome when selected", (job) => {
    for (const result of ["success", "failure", "cancelled", "skipped"]) {
      const check = runGate({ ...gateNeeds(SELECTABLE_JOBS), [job]: { result } });
      expect(check.status, check.stderr).toBe(result === "success" ? 0 : 1);
    }
  });

  it("fails a broken source guard in static, before any runner is asked for", () => {
    const steps = workflow.jobs.static.steps as { name?: string; run?: string; if?: string }[];
    const guards = steps.find((step) => step.name === "Source guards")!;
    expect(guards.if).toBeUndefined();
    const named = guards.run!.split(" ").filter((word) => /\.test\.ts$|\/$/.test(word));
    // A name vitest cannot match would silently drop that guard.
    for (const path of named) expect(existsSync(new URL(`../${path}`, import.meta.url)), path).toBe(true);
    expect(named).toContain("src/locales/");
    expect(named).toContain("scripts/testing/file-size-ratchet.test.ts");
    // Before the slow checks, so a failed guard reports within a minute: typecheck and the build wait for static.
    expect(steps.some((step) => step.run === "pnpm typecheck")).toBe(false);
    expect(workflow.jobs.build.needs).toBe("static");
    // Every test the guards run stays in the suite: vitest's include has them, so the shards still deal them out.
    expect(workflow.jobs.vitest.needs).toBe("static");
  });

  it.each(requiredRuntimeJobs)("accepts %s skipped only when static left it out", (job) => {
    const others = SELECTABLE_JOBS.filter((name) => name !== job);
    expect(runGate(gateNeeds(others)).status).toBe(0);
    for (const result of ["success", "failure", "cancelled"]) {
      expect(runGate({ ...gateNeeds(others), [job]: { result } }).status).toBe(1);
    }
  });

  it("accepts every required job skipped on a docs-only PR, and nothing else", () => {
    expect(runGate(gateNeeds([])).status).toBe(0);
    for (const result of ["success", "failure", "cancelled"]) {
      expect(runGate({ ...gateNeeds([]), vitest: { result } }).status).toBe(1);
    }
  });

  it("fails a draft's run, whose static checks passed, so its green cannot stand for the commit once it is marked ready", () => {
    const draft = { ...gateNeeds([]), static: { result: "success", outputs: { jobs: "[]", draft: "true" } } };
    const check = runGate(draft);
    expect(check.status).toBe(1);
    expect(check.stderr).toContain("::error title=Draft pull request::");
    expect(runGate({ ...gateNeeds([]), static: { result: "success", outputs: { jobs: "[]", draft: "" } } }).status).toBe(0);
  });

  it("rejects failed preflight and missing or malformed selection", () => {
    for (const result of ["failure", "cancelled", "skipped"]) {
      expect(runGate({ ...gateNeeds([]), static: { result, outputs: { jobs: "[]" } } }).status).toBe(1);
    }
    for (const jobs of ["", "yes", "true", "{}", "[1]", "null", '"vitest"']) {
      expect(runGate({ ...gateNeeds([]), static: { result: "success", outputs: { jobs } } }).status, jobs).toBe(1);
    }
    expect(runGate({ ...gateNeeds([]), static: { result: "success", outputs: {} } }).status).toBe(1);
  });

  it("always starts the workflow and validates selection and docs before fanout", () => {
    // ready_for_review: a draft runs only the static checks, so marking it ready must run CI again.
    expect(workflow.on.pull_request).toEqual({ types: ["opened", "synchronize", "reopened", "ready_for_review"] });
    expect(workflow.jobs.static.if).toBe(`\${{ ${SWITCHES} }}`);
    expect(workflow.jobs.static.steps[0].with["fetch-depth"]).toBe(0);
    expect(workflow.jobs.static.steps.find((step: { id?: string }) => step.id === "scope").run).toBe("node scripts/ci-scope.mjs");
    expect(workflow.jobs.static.outputs).toEqual({
      jobs: "${{ steps.scope.outputs.jobs }}",
      vitest_os: "${{ steps.scope.outputs.vitest_os }}",
      vitest_matrix: "${{ steps.scope.outputs.vitest_matrix }}",
      packaged_server_os: "${{ steps.scope.outputs.packaged_server_os }}",
      draft: "${{ steps.scope.outputs.draft }}",
    });
    // The build job runs where the scope selects it, and static holds only what is quick and always runs.
    expect(workflow.jobs.build.if).toBe(`contains(needs.static.outputs.jobs, '"build"')`);
    const buildRuns = (workflow.jobs.build.steps as { run?: string }[]).map((step) => step.run).filter(Boolean);
    expect(buildRuns.slice(0, 3)).toEqual(["pnpm install --frozen-lockfile", "pnpm typecheck", "pnpm exec vite build"]);
    // Then the one test that needs root on a real kernel (the browsers' memory limit), which fails rather than skips there.
    expect(buildRuns).toHaveLength(4);
    expect(buildRuns[3]).toMatch(/sudo setpriv .*--bounding-set=-sys_admin.*DMZ_CGROUP_TEST=require .*vitest run server\/browser\/memory-cgroup\.linux\.test\.ts/s);
    for (const run of ["pnpm typecheck", "pnpm exec vite build"]) {
      expect((workflow.jobs.static.steps as { run?: string }[]).some((step) => step.run === run), run).toBe(false);
    }
    expect((workflow.jobs.static.steps as { if?: string }[]).some((step) => step.if?.includes("outputs.build"))).toBe(false);
    expect(workflow.jobs.static.steps.some((step: { run?: string }) =>
      step.run === "pnpm exec vitest run scripts/ci-scope.test.ts scripts/ci-linux-lanes.test.ts scripts/ci-workflow.test.ts scripts/testing/verification-docs.test.ts scripts/changes.test.ts",
    )).toBe(true);
    for (const [name, job] of Object.entries(workflow.jobs) as [string, { needs?: string | string[]; if?: string }][]) {
      if (["static", "gate"].includes(name)) continue;
      expect(job.needs).toBe("static");
      expect(job.if).toBe(`contains(needs.static.outputs.jobs, '"${name}"')`);
    }
    // ci-scope selects exactly the jobs the workflow has.
    expect(Object.keys(workflow.jobs).filter((name) => !["static", "gate"].includes(name)).sort())
      .toEqual([...SELECTABLE_JOBS].sort());
  });

  it("pins every external action to a full commit SHA", () => {
    const directory = new URL("../.github/workflows/", import.meta.url);
    const files = readdirSync(directory).filter((file) => /\.ya?ml$/.test(file));
    expect(files.length).toBeGreaterThan(0);
    let pinned = 0;
    for (const file of files) {
      const jobs = (parse(readFileSync(new URL(file, directory), "utf8")).jobs ?? {}) as Record<string, { steps?: { uses?: string }[] }>;
      for (const step of Object.values(jobs).flatMap((job) => job.steps ?? [])) {
        if (!step.uses || step.uses.startsWith("./")) continue;
        expect(step.uses, `${file}: ${step.uses}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
        pinned += 1;
      }
    }
    expect(pinned).toBeGreaterThanOrEqual(67);
  });

  it("pins every service and container image to a version and its digest", () => {
    const directory = new URL("../.github/workflows/", import.meta.url);
    const images: string[] = [];
    for (const file of readdirSync(directory).filter((name) => /\.ya?ml$/.test(name))) {
      type Image = string | { image: string };
      const jobs = (parse(readFileSync(new URL(file, directory), "utf8")).jobs ?? {}) as Record<string, { services?: Record<string, Image>; container?: Image }>;
      for (const job of Object.values(jobs)) {
        for (const from of [...Object.values(job.services ?? {}), ...(job.container ? [job.container] : [])]) images.push(typeof from === "string" ? from : from.image);
      }
    }
    expect(images).toHaveLength(2);
    for (const image of images) expect(image).toMatch(/^[\w./-]+:\d[\w.-]*@sha256:[0-9a-f]{64}$/);
  });

  it("gives the build the 4 GB Node heap the release uses, because vite build runs out of memory at the default", () => {
    expect(workflow.jobs.build.env?.NODE_OPTIONS).toBe("--max-old-space-size=4096");
  });
});

describe("the sealed app frame proof", () => {
  it("runs the sealed app frame test in the renderer smoke, on a real Chrome", () => {
    const sealed = "scripts/testing/app-frame-sealed-ui.e2e.test.ts";
    expect(JOB_TESTS["ui-smoke"]).toContain(sealed);
    const runs = (workflow.jobs["ui-smoke"].steps as { name?: string; run?: string }[])
      .filter((step) => step.name?.startsWith("Drive the real renderer")).map((step) => step.run ?? "");
    expect(runs.filter((run) => run.split(/\s+/).includes(sealed))).toHaveLength(1);
  });
});

describe("the renderer smoke", () => {
  const job = workflow.jobs["ui-smoke"];
  const steps = job.steps as { name?: string; run?: string; if?: string; env?: Record<string, string>; with?: Record<string, string> }[];
  const at = (text: string) => steps.findIndex((step) => step.run?.includes(text));

  it("runs its parts side by side, each to its end, under a name and an artifact of its own", () => {
    expect(job.strategy["fail-fast"]).toBe(false);
    expect(job["timeout-minutes"]).toBe(20);
    expect(job.name).toBe("renderer smoke (part ${{ matrix.part }}/4)");
    expect(job.strategy.matrix.part).toHaveLength(4);
    expect(steps.find((step) => step.with?.name)!.with!.name).toBe("control-dmz-ui-chat-screenshot-${{ matrix.part }}");
  });

  it("installs the pinned browser before the first test, where every test looks for it", () => {
    // ensureUiBrowser's defaults: the folder and the environment the tests call it with.
    expect(at("ensureUiBrowser(process.env, console.log)")).toBeGreaterThan(at("apparmor_restrict_unprivileged_userns=0"));
    expect(at("ensureUiBrowser(process.env, console.log)")).toBeLessThan(at("vitest run"));
    expect(steps[at("ensureUiBrowser(process.env, console.log)")]!.run).toContain('from "./scripts/testing/control-dmz-ui.ts"');
  });

  it("builds the web app only in the part that tests it, with the heap the build needs", () => {
    const build = steps[at("vite build")]!;
    expect(build.if).toBe("matrix.part == 1");
    expect(build.env?.NODE_OPTIONS).toBe("--max-old-space-size=4096");
    expect(at("vite build")).toBeLessThan(at("web-app-ui.e2e.test.ts"));
  });
});

describe("CI switches", () => {
  const starts = (event: string, vars: Record<string, string> = {}) =>
    evaluate(SWITCHES, { github: { event_name: event }, vars }) === true;

  it.each(["pull_request", "merge_group", "workflow_dispatch"])("always starts a %s run", (event) => {
    expect(starts(event)).toBe(true);
  });

  it("starts the nightly run only while CI_NIGHTLY is on", () => {
    expect(starts("schedule")).toBe(false);
    expect(starts("schedule", { CI_NIGHTLY: "off" })).toBe(false);
    expect(starts("schedule", { CI_MAIN_PUSH: "on" })).toBe(false);
    expect(starts("schedule", { CI_NIGHTLY: "on" })).toBe(true);
  });

  it("starts a push to main's run unless CI_MAIN_PUSH is off", () => {
    expect(starts("push")).toBe(true);
    expect(starts("push", { CI_NIGHTLY: "off" })).toBe(true);
    expect(starts("push", { CI_MAIN_PUSH: "on" })).toBe(true);
    expect(starts("push", { CI_MAIN_PUSH: "off" })).toBe(false);
  });

  it("runs a macOS job only while CI_MACOS is on", () => {
    const scope = (workflow.jobs.static.steps as { id?: string; env?: Record<string, string> }[]).find((step) => step.id === "scope")!;
    const macos = (vars: Record<string, string>) => interpolate(scope.env!.DMZ_CI_MACOS!, { vars });
    expect(macos({})).toBe("off");
    expect(macos({ CI_MACOS: "true" })).toBe("off");
    expect(macos({ CI_MACOS: "on" })).toBe("on");
  });

  it("runs a Windows job only while CI_WINDOWS is on", () => {
    const scope = (workflow.jobs.static.steps as { id?: string; env?: Record<string, string> }[]).find((step) => step.id === "scope")!;
    const windows = (vars: Record<string, string>) => interpolate(scope.env!.DMZ_CI_WINDOWS!, { vars });
    expect(windows({})).toBe("off");
    expect(windows({ CI_WINDOWS: "yes" })).toBe("off");
    expect(windows({ CI_WINDOWS: "on" })).toBe("on");
  });

  it("skips the gate with static, so a switched-off run spends no runner minutes and reports no red CI", () => {
    expect(workflow.jobs.static.if).toBe(`\${{ ${SWITCHES} }}`);
    expect(workflow.jobs.gate.if).toBe(`\${{ !cancelled() && ${SWITCHES} }}`);
    // Every other job waits on static, directly or through control-plane, so it is skipped with it.
    for (const [name, job] of Object.entries(workflow.jobs) as [string, { needs?: string | string[] }][]) {
      if (name === "static") continue;
      expect(job.needs, name).toBeDefined();
    }
  });
});

type Step = { id?: string; name?: string; if?: string; run?: string; uses?: string; shell?: string; env?: Record<string, string> };

/** The contexts a run's static job is routed by: a pull request from `author`, a push, a merge group or a scheduled run. */
function runContext({ boat = "on", event = "pull_request", actor = "XxxPhEnOmxxX", triggering = actor, author = actor, head = "XxxPhEnOmxxX/DmzBot" }: {
  boat?: string | null; event?: string; actor?: string; triggering?: string; author?: string; head?: string | null;
} = {}) {
  return {
    vars: boat === null ? {} : { BOAT_CI: boat },
    github: {
      event_name: event, actor, triggering_actor: triggering, repository: "XxxPhEnOmxxX/DmzBot", repository_owner: "XxxPhEnOmxxX",
      event: event === "pull_request" ? { pull_request: { user: { login: author }, head: { repo: head === null ? null : { full_name: head } } } } : {},
    },
  };
}

describe("CI on Boat", () => {
  const routed = (context: ReturnType<typeof runContext>) => ({
    runsOn: interpolate(workflow.jobs.static["runs-on"], context),
    name: interpolate(workflow.jobs.static.name, context),
    timeout: interpolate(String(workflow.jobs.static["timeout-minutes"]), context),
  });
  const boat = { runsOn: "boat-xlarge", name: "preflight + Linux tests (Boat)", timeout: 45 };
  const github = (timeout: number) => ({ runsOn: "ubuntu-latest", name: "preflight", timeout });

  it.each([
    ["the owner's pull request", {}],
    ["the owner's push to main", { event: "push" }],
    ["a merge group the owner queued", { event: "merge_group" }],
  ])("runs the static job, with the Linux work, on one Boat VM for %s", (_, run) => {
    expect(routed(runContext(run))).toEqual(boat);
  });

  it.each([
    ["while BOAT_CI is not set", { boat: null }, 15],
    ["while BOAT_CI is off", { boat: "off" }, 15],
    ["for a fork's pull request", { head: "someone/DmzBot", author: "someone", actor: "someone" }, 45],
    ["for a fork's pull request the owner started", { head: "someone/DmzBot", author: "someone" }, 45],
    ["for a deleted fork's pull request", { head: null }, 45],
    ["for a teammate's pull request on this repository", { author: "teammate", actor: "teammate" }, 45],
    ["for the owner's pull request that a teammate pushed to", { actor: "teammate" }, 45],
    ["for the owner's pull request that a teammate re-ran", { triggering: "teammate" }, 45],
    ["for a push a bot made", { event: "push", actor: "github-actions[bot]" }, 45],
    ["for the nightly run", { event: "schedule" }, 45],
    ["for a manual run, the release lane among them", { event: "workflow_dispatch" }, 45],
  ])("keeps every job on GitHub's runners %s", (_, run, timeout) => {
    expect(routed(runContext(run))).toEqual(github(timeout));
  });

  it("does the Linux work in the static job only where ci-scope moved it there, without Boat's extra rights or desktop", () => {
    const steps = workflow.jobs.static.steps as Step[];
    const boatOnly = steps.slice(steps.findIndex((step) => step.name === "Remove what Boat installs and GitHub's runners lack"));
    expect(boatOnly.map((step) => step.if)).toEqual([
      "steps.scope.outputs.linux_lanes", "steps.scope.outputs.linux_lanes",
      "${{ !cancelled() && steps.scope.outputs.linux_lanes }}", "failure() && steps.scope.outputs.linux_lanes",
    ]);
    const lanes = boatOnly.find((step) => step.run === "node scripts/ci-linux-lanes.mjs")!;
    expect(lanes.env).toMatchObject({ DMZ_CI_LINUX_LANES: "${{ steps.scope.outputs.linux_lanes }}", LANG: "C.UTF-8", LC_ALL: "C.UTF-8", TZ: "UTC" });
    expect(lanes.shell).toBe("setpriv --inh-caps=-all --ambient-caps=-all -- env -u DISPLAY -u XAUTHORITY bash --noprofile --norc -eo pipefail {0}");
    expect(boatOnly.find((step) => step.run?.startsWith("sudo rm -f "))!.run).toContain("/usr/bin/bwrap");
    // The same report and artifact as the vitest and behavior-evals jobs.
    const report = (workflow.jobs.vitest.steps as Step[]).find((step) => step.run === "node scripts/testing/ci-retry-summary.mjs")!;
    expect(boatOnly.find((step) => step.run === "node scripts/testing/ci-retry-summary.mjs")!.env).toEqual(report.env);
    const upload = (workflow.jobs["behavior-evals"].steps as Step[]).find((step) => step.uses?.startsWith("actions/upload-artifact@"))!;
    expect(boatOnly.at(-1)).toEqual({ ...upload, if: "failure() && steps.scope.outputs.linux_lanes" });
  });

  it("runs on Boat exactly the commands the Linux jobs run on GitHub's runners", () => {
    const steps = (job: string) => workflow.jobs[job].steps as Step[];
    const work = (job: string) => steps(job).filter((step) => step.run && step.run !== "pnpm install --frozen-lockfile").map((step) => step.run);
    for (const entry of vitestMatrix(["ubuntu-latest"]).include.slice(0, 2)) {
      const context = { matrix: entry, runner: { temp: "/t" } };
      const tests = steps("vitest").find((step) => step.name === "Run tests")!;
      const units = steps("vitest").find((step) => step.name === "Node unit tests")!;
      const lane = vitestLane(entry, "/t/vitest-retries.jsonl");
      expect(lane.commands).toEqual([interpolate(tests.run!, context), ...(entry.node_tests ? [units.run] : [])]);
      expect(lane.env).toEqual(Object.fromEntries(Object.entries(tests.env!).map(([key, value]) => [key, interpolate(value, context)])));
    }
    expect(EVALS_LANE.commands).toEqual(work("behavior-evals"));
    expect(PACKAGED_SERVER_LANE.commands).toEqual(work("packaged-server"));
  });

  it("starts Boat VMs from no other workflow", () => {
    const directory = new URL("../.github/workflows/", import.meta.url);
    const onBoat = readdirSync(directory).filter((file) => /\.ya?ml$/.test(file))
      .filter((file) => /runs-on:[^\n]*boat|'boat(?:-\w+)?'/.test(readFileSync(new URL(file, directory), "utf8")));
    expect(onBoat).toEqual(["ci.yml"]);
  });
});

describe("the check that every suite of a job ran", () => {
  const suites = JOB_TESTS["bot-box"];
  /** Runs the check over a vitest JSON report, as the jobs do. */
  function checkReport(report: unknown) {
    const dir = mkdtempSync(join(tmpdir(), "dmz-suites-report-"));
    try {
      const file = join(dir, "report.json");
      if (report !== undefined) writeFileSync(file, JSON.stringify(report));
      const script = fileURLToPath(new URL("./ci-suites-ran.mjs", import.meta.url));
      const check = spawnSync(process.execPath, [script, "Real-box suites", file, ...suites], { encoding: "utf8", timeout: 5_000 });
      expect(check.error).toBeUndefined();
      return check;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const resultOf = (file: string, statuses: string[]) => ({ name: `/home/runner/work/DmzBot/DmzBot/${file}`, status: "passed", assertionResults: statuses.map((status, index) => ({ fullName: `${file} ${index}`, status })) });
  const reportOf = (results: ReturnType<typeof resultOf>[]) => ({ success: true, testResults: results });

  it("passes only when every test of every suite ran and passed", () => {
    const passed = checkReport(reportOf(suites.map((file) => resultOf(file, ["passed", "passed"]))));
    expect(passed.status, passed.stderr).toBe(0);
    expect(passed.stdout).toContain(`  2/2   ${suites[0]}\n`);
  });

  it.each([
    ["a suite whose box was not there (every test skipped)", (file: string, index: number) => resultOf(file, index === 0 ? ["skipped", "skipped"] : ["passed"])],
    ["one skipped test", (file: string, index: number) => resultOf(file, index === 3 ? ["passed", "skipped"] : ["passed"])],
    ["a failed test", (file: string, index: number) => resultOf(file, index === 1 ? ["passed", "failed"] : ["passed"])],
    ["a suite with no test", (file: string, index: number) => resultOf(file, index === 2 ? [] : ["passed"])],
    ["a todo", (file: string, index: number) => resultOf(file, index === 4 ? ["passed", "todo"] : ["passed"])],
  ])("fails on %s, naming the suite", (_label, result) => {
    const check = checkReport(reportOf(suites.map(result)));
    expect(check.status).toBe(1);
    expect(check.stderr).toContain("::error title=Real-box suites::");
    expect(check.stderr).toMatch(/\.linux\.test\.ts/);
  });

  it("fails on a suite left out of the report, on no report, and on no suite to look for", () => {
    const missing = checkReport(reportOf(suites.slice(1).map((file) => resultOf(file, ["passed"]))));
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(`${suites[0]}: not in the report`);
    const none = checkReport(undefined);
    expect(none.status).toBe(1);
    expect(none.stderr).toContain("No vitest report: the real-box suites did not run.");
    const script = fileURLToPath(new URL("./ci-suites-ran.mjs", import.meta.url));
    expect(spawnSync(process.execPath, [script, "Real-box suites", "report.json"], { encoding: "utf8", timeout: 5_000 }).status).toBe(1);
  });
});

describe("the real-box job", () => {
  type Step = { name?: string; run?: string; if?: string; env?: Record<string, string> };
  const job = workflow.jobs["bot-box"] as { "runs-on": string; needs: string; if: string; env: Record<string, string>; steps: Step[] };
  const step = (name: string) => job.steps.find((candidate) => candidate.name === name)!;
  const suites = () => job.env.BOX_SUITES.split(/\s+/).filter(Boolean);

  it("runs on ubuntu-24.04 when static selects it, and the CI gate waits for it", () => {
    expect(job["runs-on"]).toBe("ubuntu-24.04");
    expect(job.needs).toBe("static");
    expect(job.if).toBe(`contains(needs.static.outputs.jobs, '"bot-box"')`);
    expect(workflow.jobs.gate.needs).toContain("bot-box");
    expect(SELECTABLE_JOBS).toContain("bot-box");
  });

  it("lets bubblewrap build its box without privilege as the browser driver's job does, and proves it starts", () => {
    const prepare = step("Let bubblewrap build its box on this runner").run!;
    const driver = (workflow.jobs["browser-driver"].steps as Step[]).find((candidate) => candidate.name === "Let Chrome build its sandbox on this runner, and give it a display")!.run!;
    for (const line of ["sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0", "if [ -f /etc/apparmor.d/bwrap-userns-restrict ]; then sudo apparmor_parser -R /etc/apparmor.d/bwrap-userns-restrict; fi"]) {
      expect(prepare).toContain(line);
      expect(driver).toContain(line);
    }
    expect(prepare).toMatch(/apt-get install -y bubblewrap socat/);
    expect(prepare).toMatch(/\nbwrap .*true\s*$/);
  });

  it("runs the trail's real-box suites, with Chrome for the Chrome engine's, and writes vitest's report for the check", () => {
    expect(suites()).toEqual(JOB_TESTS["bot-box"]);
    expect(suites()).toEqual(expect.arrayContaining([
      "server/bot-box/server-mode-box.linux.test.ts", "server/bot-box/command-line-paths.linux.test.ts", "server/bot-box/hardlink.linux.test.ts", "server/bot-box/turn-bearer.linux.test.ts",
      "server/bot-box/retained-upload.linux.test.ts", "server/bot-box/self-check.linux.test.ts", "server/bot-box/sign-in-masks.linux.test.ts",
      "server/bot-box/tool-caches.linux.test.ts", "server/browser/chrome/launch.linux.test.ts", "server/bot-box/credential-ratchet.linux.test.ts",
      "server/bot-box/fixed-blocks.linux.test.ts", "server/bot-box/proxy-tools.linux.test.ts", "server/drivers/claude-keepwarm-box.linux.test.ts", "server/box-attachments.linux.test.ts",
      "server/drivers/antigravity-staging.linux.test.ts", "server/drivers/antigravity-box.linux.test.ts", "server/engine-homes/box.linux.test.ts",
      "server/host/team-box-scope.linux.test.ts", "server/memory-read-only.linux.test.ts",
    ]));
    const run = step("The real-box suites, in a real box");
    expect(run.env?.DMZ_CDP_E2E).toBe("1");
    expect(run.run).toContain("$BOX_SUITES");
    expect(run.run).toContain('--outputFile.json="$RUNNER_TEMP/bot-box.json"');
    const check = step("Every real-box test ran and passed, none skipped");
    expect(check.if).toBe("${{ !cancelled() }}");
    expect(check.env?.REPORT).toBe("${{ runner.temp }}/bot-box.json");
  });

  it("runs that check over its own suites", () => {
    expect(step("Every real-box test ran and passed, none skipped").run).toBe('node scripts/ci-suites-ran.mjs "Real-box suites" "$REPORT" $BOX_SUITES');
  });
});

describe("the database load job", () => {
  type Step = { name?: string; run?: string; if?: string; env?: Record<string, string> };
  type Service = { image: string; env: Record<string, string>; ports: string[]; options: string };
  const job = workflow.jobs["database-load"] as { "runs-on": string; "timeout-minutes": number; env: Record<string, string>; services: Record<string, Service>; steps: Step[] };
  const step = (name: string) => job.steps.find((candidate) => candidate.name === name)!;

  it("starts both databases on loopback alone, each with a health check that ends", () => {
    expect(job["runs-on"]).toBe("ubuntu-24.04");
    expect(job["timeout-minutes"]).toBe(10);
    expect(Object.keys(job.services)).toEqual(["postgres", "mysql"]);
    for (const [name, { ports, options }] of Object.entries(job.services)) {
      expect(ports, name).toEqual([expect.stringMatching(/^127\.0\.0\.1:\d+:\d+$/)]);
      // Over TCP: while an image prepares its folder, its first server answers on the socket only.
      expect(options, name).toMatch(/--health-cmd "[^"]*-h 127\.0\.0\.1[^"]*"/);
      for (const flag of ["--health-interval", "--health-timeout", "--health-retries"]) expect(options, name).toContain(flag);
    }
    // Every credential is a made-up one written in the workflow.
    expect(JSON.stringify(job)).not.toContain("secrets.");
  });

  it("gives the tests the addresses of its own services", () => {
    const { postgres, mysql } = job.services;
    expect(job.env.DMZ_TEST_POSTGRES_URL).toBe(`postgres://${postgres!.env.POSTGRES_USER}:${postgres!.env.POSTGRES_PASSWORD}@127.0.0.1:5432/${postgres!.env.POSTGRES_DB}`);
    expect(job.env.DMZ_TEST_MYSQL_URL).toBe(`mysql://${mysql!.env.MYSQL_USER}:${mysql!.env.MYSQL_PASSWORD}@127.0.0.1:3306/${mysql!.env.MYSQL_DATABASE}`);
  });

  it("downloads the extensions first, then runs every suite and proves none skipped", () => {
    const names = job.steps.map((candidate) => candidate.name);
    const order = ["Download DuckDB's extensions", "Create the tables", "The load of real databases", "Every database test ran and passed, none skipped"];
    expect(order.map((name) => names.indexOf(name))).toEqual(order.map((_name, index) => names.length - order.length + index));
    expect(step(order[0]!).run).toBe('node scripts/ci-duckdb-extensions.mjs "$DMZ_TEST_DUCKDB_EXTENSION_CACHE"');
    const run = step(order[2]!);
    expect(run.env?.DMZ_TEST_DUCKDB_EXTENSIONS).toBe("1");
    expect(run.run).toContain("vitest run $DATABASE_SUITES");
    expect(run.run).toContain('--outputFile.json="$RUNNER_TEMP/database-load.json"');
    const check = step(order[3]!);
    expect(check.if).toBe("${{ !cancelled() }}");
    expect(check.env?.REPORT).toBe("${{ runner.temp }}/database-load.json");
    expect(check.run).toBe('node scripts/ci-suites-ran.mjs "Database suites" "$REPORT" $DATABASE_SUITES');
  });
});

describe("the download of DuckDB's extensions", () => {
  it("tries three times, waiting longer each time, and then gives the failure", async () => {
    const waits: number[] = [];
    const wait = async (ms: number) => { waits.push(ms); };
    let calls = 0;
    await withAttempts(async () => { if (++calls < 3) throw new Error("down"); }, { wait });
    expect(calls).toBe(3);
    expect(waits).toEqual([5_000, 15_000]);
    await expect(withAttempts(async () => { calls++; throw new Error("still down"); }, { wait })).rejects.toThrow("still down");
    expect(calls).toBe(6);
  });
});
