import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { importGraph } from "./ci-import-graph.mjs";
import {
  ALL_OS, AREA_CHECKS, ciOutputs, codeOfLine, DRAFT_SCOPE, FULL_CI_LABEL, FULL_LANE_EVENTS, FULL_SCOPE, IMPORT_SCOPED_JOBS, JOB_PATHS, JOB_TESTS, jobReach, laneOf, LINUX_OS,
  MACOS_CHECKS, MAIN_SCOPE, moveLinuxIntoStatic, PR_DEFERRED_E2E, prDeferredE2e, QUEUED_SCOPE, RENDERER_TESTS_ELSEWHERE, SELECTABLE_JOBS, selectCiScope,
  selectPushScope, SRC_OUTSIDE_RENDERER, versionOnlyPackageJson, VITEST_SUBSETS, vitestMatrix, WEB_SHARED, WINDOWS_LABEL, WINDOWS_OS, windowsReason,
  withoutMacos, WINDOWS_CHECKS, withoutWindows,
} from "./ci-scope.mjs";
import { HOST_E2E } from "./testing/host-e2e.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const script = fileURLToPath(new URL("./ci-scope.mjs", import.meta.url));
const ALL = ["macos-latest", "ubuntu-latest", "windows-latest"];
const PR = ["ubuntu-latest", "windows-latest"];
const LINUX = ["ubuntu-latest"];
const MAIN = ["ubuntu-latest", "windows-latest"];
const SERVER_JOBS = ["build", "vitest", "behavior-evals", "packaged-server", "ui-smoke", "browser-identity", "browser-driver", "bot-box"];
const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function fixture(source = "src/page.ts") {
  const directory = mkdtempSync(join(tmpdir(), "dmz-ci-scope-"));
  temporaryDirectories.push(directory);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();
  git("init", "--quiet");
  git("config", "user.name", "CI fixture");
  git("config", "user.email", "ci@example.invalid");
  git("config", "commit.gpgsign", "false");
  mkdirSync(dirname(join(directory, source)), { recursive: true });
  mkdirSync(join(directory, "docs"), { recursive: true });
  writeFileSync(join(directory, source), "source\n");
  git("add", "--", source);
  git("commit", "--quiet", "-m", "base");
  return { directory, git, base: git("rev-parse", "HEAD") };
}

function run(directory: string, event: string, payload: unknown, env: Record<string, string> = {}) {
  const eventPath = join(directory, "event.json");
  const outputPath = join(directory, "output.txt");
  writeFileSync(eventPath, JSON.stringify(payload));
  const result = spawnSync(process.execPath, [script], {
    cwd: directory,
    env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: eventPath, GITHUB_OUTPUT: outputPath, ...env },
    encoding: "utf8",
    timeout: 5_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return { output: outputs(readFileSync(outputPath, "utf8")), stderr: result.stderr };
}

/** The GITHUB_OUTPUT lines ci-scope wrote, each value parsed. */
function outputs(text: string) {
  return Object.fromEntries(text.trimEnd().split("\n").map((line) => {
    const at = line.indexOf("=");
    return [line.slice(0, at), JSON.parse(line.slice(at + 1))];
  }));
}

/** The packaged server smoke runs on Linux alone: the server mode and its bot box only come up there. */
const packaged = (_oses: string[]) => ["ubuntu-latest"];
const everything = (oses: string[]) => ({ jobs: SELECTABLE_JOBS, vitest_os: oses, packaged_server_os: packaged(oses), vitest_matrix: vitestMatrix(oses) });
const staticOnly = (oses: string[], build: boolean) => ({ jobs: build ? ["build"] : [], vitest_os: oses, packaged_server_os: packaged(oses), vitest_matrix: vitestMatrix(oses) });
/** What a push to main and a merge group run: Linux's and Windows' shards and the short Linux checks. */
const MAIN_JOBS = ["build", "vitest", "behavior-evals", "packaged-server", "ui-smoke", "browser-identity", "browser-driver", "bot-box"];
const mainLane = () => ({ jobs: MAIN_JOBS, vitest_os: MAIN, packaged_server_os: LINUX, vitest_matrix: vitestMatrix(MAIN) });

describe("vitest matrix", () => {
  it("gives Linux twelve shards, Windows eight and macOS five, and only Linux every e2e file", () => {
    const { include } = vitestMatrix(["macos-latest", "ubuntu-latest", "windows-latest"]);
    const count = (os: string) => include.filter((entry) => entry.os === os).length;
    expect([count("ubuntu-latest"), count("windows-latest"), count("macos-latest")]).toEqual([12, 8, 5]);
    expect(include.find((entry) => entry.os === "windows-latest" && entry.shard === 8))
      .toEqual({ os: "windows-latest", part: "shard 8/8", shard: 8, shards: 8, files: "", skip: "", e2e: "host", node_tests: false, workers: 2 });
    expect(include.filter((entry) => entry.node_tests).map((entry) => [entry.os, entry.shard]))
      .toEqual([["macos-latest", 1], ["ubuntu-latest", 1], ["windows-latest", 1]]);
    expect(include.filter((entry) => entry.e2e === "all").every((entry) => entry.os === "ubuntu-latest")).toBe(true);
  });

  it("keeps a pull request's shards off macOS", () => {
    expect(vitestMatrix(["ubuntu-latest", "windows-latest"]).include.some((entry) => entry.os === "macos-latest")).toBe(false);
  });

  it("gives a pull request four Windows shards of four files at once, Linux's twelve as main has, and its left-out files", () => {
    const { include } = vitestMatrix(["ubuntu-latest", "windows-latest"], { lane: "pr", skip: ["server/a.e2e.test.ts", "server/b.e2e.test.ts"] });
    const windows = include.filter((entry) => entry.os === "windows-latest");
    expect(windows.map((entry) => [entry.part, entry.workers])).toEqual([1, 2, 3, 4].map((shard) => [`shard ${shard}/4`, 4]));
    expect(include.filter((entry) => entry.os === "ubuntu-latest").map((entry) => [entry.part, entry.workers]))
      .toEqual(vitestMatrix(["ubuntu-latest"]).include.map((entry) => [entry.part, entry.workers]));
    expect(include.every((entry) => entry.skip === "server/a.e2e.test.ts server/b.e2e.test.ts")).toBe(true);
    expect(ciOutputs(MAIN_SCOPE, MAIN).vitest_matrix).toEqual(vitestMatrix(MAIN));
    expect(vitestMatrix(MAIN).include.filter((entry) => entry.os === "windows-latest")).toHaveLength(8);
  });
});

describe("slow e2e files on a pull request", () => {
  // test -> own module -> server/index.ts (which reaches a server module), and the harness -> its own module.
  const edges: Record<string, string[]> = {
    "server/slow.e2e.test.ts": ["server/feature.ts", "scripts/control-dmz.ts"],
    "server/feature.ts": ["server/feature-helper.ts"],
    "scripts/control-dmz.ts": ["server/index.ts", "server/headless/client.ts"],
    "server/index.ts": ["server/other.ts", "server/feature.ts"],
  };
  const graph = { closure: (entries: string[], { stop = new Set<string>() } = {}) => {
    const seen = new Set<string>();
    for (const pending = [...entries]; pending.length > 0;) {
      const file = pending.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (!stop.has(file)) pending.push(...edges[file] ?? []);
    }
    return [...seen];
  } };
  it("runs one when the change reaches its own code, and leaves it to main otherwise", () => {
    const deferred = (files: string[]) => prDeferredE2e(files, graph, { "server/slow.e2e.test.ts": ["server/wired/"] }).length === 1;
    // The test, what it loads, a file named for it, a path listed with it, and anything but code beside its own files.
    for (const file of ["server/slow.e2e.test.ts", "server/feature.ts", "server/feature-helper.ts", "server/feature-fixture.json",
      "electron/slow-main.mjs", "server/wired/part.ts"]) expect(deferred([file]), file).toBe(false);
    // What only the server it starts loads, the server's entry itself, and the harness every e2e file shares.
    for (const file of ["server/other.ts", "server/index.ts", "scripts/control-dmz.ts", "server/headless/client.ts", "src/App.tsx"]) expect(deferred([file]), file).toBe(true);
  });

  it("lists only e2e files there are, never one that caught a real break on a pull request", () => {
    const listed = Object.keys(PR_DEFERRED_E2E);
    for (const file of listed) expect(existsSync(join(ROOT, file)), file).toBe(true);
    expect(listed.every((file) => file.endsWith(".e2e.test.ts"))).toBe(true);
    for (const caught of ["server/delta-context.e2e.test.ts", "server/direct-coordination.e2e.test.ts",
      "server/context-compaction.e2e.test.ts"]) expect(listed, `${caught} caught a real break on a pull request`).not.toContain(caught);
    // On this repository a change to a file's own module keeps it, and a change only server/index.ts makes does not.
    const real = importGraph(ROOT);
    expect(prDeferredE2e(["server/index.ts"], real)).toEqual(listed);
    // The code each one exercises through its fixture or the server, not its imports: the retries an incident reports, the coordination store.
    for (const [changed, test] of [["server/incidents.ts", "server/incidents.e2e.test.ts"], ["server/routine-recovery.ts", "server/incidents.e2e.test.ts"],
      ["server/runtime/store.ts", "server/room-coordination.e2e.test.ts"]])
      expect(prDeferredE2e([changed], real), changed).not.toContain(test);
  });
});

/** A `reach` under which no changed file reaches an import-scoped job. */
const reachNothing = Object.fromEntries(Object.keys(IMPORT_SCOPED_JOBS).map((job) => [job, () => false]));
const checks = (...areas: string[]) => [...new Set(areas.flatMap((area) => AREA_CHECKS[area as keyof typeof AREA_CHECKS]))].sort();

describe("CI path scope", () => {
  it("runs only the docs tests, without the build, for documentation, its evidence and the docs site", () => {
    expect(selectCiScope([
      "README.md", "AGENTS.md", "docs/guide.md", "docs/nested/guide.md", ".github/FUNDING.yml", "apps/docs/content/index.mdx",
      "docs/verification/evidence/mentions/rtl-dom.json", "docs/screenshots/home.png",
    ])).toEqual({ areas: ["docs"], checks: ["docs-tests"] });
  });

  it("runs a test under scripts/ wherever the suite runs, and in a job only when the job runs that test", () => {
    expect(selectCiScope(["scripts/generate-locale.test.mjs"])).toEqual({ areas: ["script-tests"], checks: ["host-tests", "linux-tests"] });
    expect(selectCiScope(["scripts/generate-locale.test.mjs", "scripts/testing/control-dmz-ui.e2e.test.ts"]))
      .toEqual({ areas: ["script-tests"], checks: ["host-tests", "linux-tests", "ui-smoke"] });
    expect(selectCiScope(["server/browser/cdp/s4-dialogs.e2e.test.ts"], { reach: reachNothing }).checks).toContain("browser-driver");
  });

  it("runs the build, the renderer's tests on two shards and the renderer smoke for a renderer change", () => {
    expect(selectCiScope(["src/App.tsx", "public/icon.svg", "computer-ask-preview.html", "docs/guide.md"]))
      .toEqual({ areas: ["docs", "web"], checks: ["build", "docs-tests", "ui-smoke", "web-tests"] });
  });

  it.each(WEB_SHARED.map((file) => [file]))("runs every Linux shard for %s, which tests outside the renderer load", (file) => {
    expect(selectCiScope([file])).toEqual({ areas: ["web-shared"], checks: ["build", "linux-tests", "ui-smoke"] });
    expect(selectCiScope(["src/App.tsx", file]).checks).toEqual(["build", "linux-tests", "ui-smoke", "web-tests"]);
  });

  it("runs the locale tests alone for translations, their tests and their hashes", () => {
    expect(selectCiScope(["src/locales/pt-br.json", "src/locales/source-hashes.json", "src/locales/words.test.ts"]))
      .toEqual({ areas: ["locales"], checks: ["build", "locale-tests"] });
    expect(selectCiScope(["src/locales/index.ts"]).areas).toEqual(["web-shared"]);
  });

  it.each([
    ["server/index.ts"], ["shared/types.ts"], ["evals/runners/run-evals.ts"],
    ["skills/pdf/SKILL.md"], ["Dockerfile"], ["deploy/update.sh"],
    ...SRC_OUTSIDE_RENDERER.map((file) => [file]),
  ])("runs every check that runs the server for %j", (file) => {
    expect(selectCiScope([file])).toEqual({ areas: ["server"], checks: checks("server") });
  });

  it.each([["electron/cua.mjs"], ["electron/main.mjs"], ["build/icon.icns"], ["electron-builder.yml"], ["rail.html"]])(
    "treats %j, which no area names any more, as a change that can affect anything", (file) => {
      expect(selectCiScope([file])).toEqual(FULL_SCOPE);
    });

  it("runs the renderer's checks for the web app's own page", () => {
    expect(selectCiScope(["index.html"])).toEqual({ areas: ["web"], checks: ["build", "ui-smoke", "web-tests"] });
  });

  it("runs nothing beyond static, which validates them, for the announcements file, its schema and pictures", () => {
    expect(selectCiScope(["announcements/announcements.json", "announcements/announcements.schema.json", "announcements/images/phone.png"]))
      .toEqual({ areas: ["announcements"], checks: [] });
    expect(selectCiScope(["announcements/announcements.json", "docs/announcements.md"])).toEqual({ areas: ["announcements", "docs"], checks: ["docs-tests"] });
  });


  it("selects every area's checks for a change across areas, and the Linux shards for the renderer's and the locale tests together", () => {
    expect(selectCiScope(["src/App.tsx", "src/locales/pt-br.json", "server/index.ts"]))
      .toEqual({ areas: ["locales", "server", "web"], checks: checks("server") });
  });

  it("keeps filenames containing newlines as one path that can affect anything", () => {
    expect(selectCiScope(["src/first.md\nsecond.md"])).toEqual(FULL_SCOPE);
    expect(selectCiScope(["first\nsecond.md"])).toEqual(FULL_SCOPE);
  });

  it.each([
    [], [""], ["docs/../server/file.md"], ["./src/App.tsx"],
    [".github/workflows/ci.yml"], ["scripts/ci-scope.mjs"], ["scripts/testing/host-e2e.ts"], [".gitattributes"],
    ["package.json"], ["pnpm-lock.yaml"], ["pnpm-workspace.yaml"], ["tsconfig.json"], ["vite.config.ts"], [".oxlintrc.json"],
    ["third_party/browser/agent-browser-windows-stdio.patch"], ["scripts/testing/ci-retry-runner.ts"], ["unknown/file"], ["src/App.tsx", "package.json"],
  ])("runs everything for %j", (...files) => {
    expect(selectCiScope(files)).toEqual(FULL_SCOPE);
  });

  it("lists every check in some area and every check of an area in the full scope", () => {
    const named = new Set(Object.values(AREA_CHECKS).flat());
    for (const job of SELECTABLE_JOBS.filter((job) => job !== "vitest")) expect(named.has(job), job).toBe(true);
    for (const check of named) expect(check in VITEST_SUBSETS || FULL_SCOPE.checks.includes(check), check).toBe(true);
  });
});

describe("CI outputs", () => {
  it("runs a renderer change's tests on two Linux shards, with the node tests", () => {
    const out = ciOutputs(selectCiScope(["src/App.tsx"]), PR);
    expect(out).toMatchObject({ jobs: ["build", "vitest", "ui-smoke"], vitest_os: PR, packaged_server_os: LINUX });
    expect(out.vitest_matrix.include).toEqual([1, 2].map((shard) => ({
      os: "ubuntu-latest", part: `renderer tests ${shard}/2`, shard, shards: 2,
      files: VITEST_SUBSETS["web-tests"].files.join(" "), skip: "", e2e: "all", node_tests: shard === 1, workers: 4,
    })));
    expect(VITEST_SUBSETS["web-tests"].files.slice(0, 2)).toEqual(["src/", "scripts/"]);
    expect(Object.values(VITEST_SUBSETS).flatMap((subset) => subset.files).filter((file) => file.startsWith("electron/"))).toEqual([]);
  });

  it("runs a server change's tests on Linux and Windows, and its other checks", () => {
    expect(ciOutputs(selectCiScope(["server/index.ts"]), PR)).toEqual({ jobs: SERVER_JOBS, vitest_os: PR, packaged_server_os: LINUX, vitest_matrix: vitestMatrix(PR) });
  });

  it("runs the locale tests in their own shards, with the node tests, when no full Linux run covers them", () => {
    const out = ciOutputs(selectCiScope(["src/locales/pt-br.json"]), PR);
    expect(out.jobs).toEqual(["build", "vitest"]);
    expect(VITEST_SUBSETS["locale-tests"].files).toEqual([
      "src/",
      "scripts/generate-locale.test.mjs",
      "scripts/testing/bot-access-two-people.e2e.test.ts",
      "scripts/testing/bot-tools-ui.e2e.test.ts",
      "scripts/testing/key-readback.e2e.test.ts",
      "scripts/testing/secret-card-descriptions.test.ts",
      "scripts/testing/upstream-ref-ratchet.test.ts",
      "server/host/brief-words.test.ts", "server/host/connection-asks.test.ts", "server/host/connection-notice.test.ts",
      "server/host/commitments-host.test.ts",
      "server/email/send-hold.test.ts",
      "server/host/messenger-group-asks.test.ts",
      "server/host/messenger-group-host.test.ts",
      "server/host/messenger-group-notices.test.ts",
      "server/host/messenger-group-turns.test.ts",
      "server/messengers/group-operations.test.ts",
      "server/org-setup-requests.test.ts",
      "server/parked-cards.e2e.test.ts",
      "scripts/server-locale-plugin.test.ts",
      "server/server-lines.test.ts",
      "server/host/devs-reports.test.ts",
      "server/automation-reports.test.ts",
      "server/incidents.test.ts",
      "server/routes/server-company-mcp-sign-in.test.ts",
      "server/routes/server-personal-mcp-sign-in.test.ts",
      "server/routine-run-card.test.ts",
      "server/routine-held-reasons.test.ts",
      "server/host/team-notices-retry.test.ts",
      "server/connector-card-text.test.ts",
      "server/host/secret-cards.test.ts",
      "server/notify.test.ts",
      "server/room-lines.test.ts",
      "server/post-to-room.test.ts",
      "server/teammate-lines.test.ts",
      "server/thread-scaling.test.ts",
      "server/chat-notices.test.ts",
      "server/recall-disclosure.test.ts",
      "server/routine-cron-text.test.ts",
      "server/routine-cron-text-zh.test.ts",
      "server/routine-requests.test.ts",
      "server/routine-request-script.test.ts",
      "shared/identity/permissions.test.ts",
      "scripts/ci-workflow.test.ts",
      "scripts/pre-push-check.test.ts",
      "server/host/wait-words.test.ts",
      "server/email/host.test.ts",
      "server/email/inline-images.test.ts",
      "server/host/outside-lineage.test.ts",
      "server/memory-move.test.ts",
      "server/skill-switch.test.ts",
      "server/spend.test.ts",
      "server/host/usage-cap-gate.test.ts",
      "server/host/messenger-asks.test.ts",
      "server/host/messenger-outage.test.ts", "server/host/messenger-starts.test.ts",
      "server/identity/unit-work.test.ts",
      "server/messengers/core.guard.test.ts",
      "server/messengers/crash.test.ts",
      "server/messengers/drivers/telegram.test.ts",
      "server/messengers/operations.test.ts",
      "server/messengers/outbox.test.ts", "server/messengers/starts.test.ts",
      "server/messengers/stop.test.ts",
      "server/routes/studio.test.ts",
      "server/studio/changes.test.ts",
      "server/studio/choice-operations.test.ts",
      "server/studio/connection-operations.test.ts",
      "server/studio/history.test.ts",
      "server/studio/impact.test.ts",
      "server/studio/resource-operations.test.ts",
    ]);
    expect(out.vitest_matrix.include).toEqual([1, 2].map((shard) => ({
      os: "ubuntu-latest", part: `locale tests ${shard}/2`, shard, shards: 2,
      files: VITEST_SUBSETS["locale-tests"].files.join(" "), skip: "", e2e: "all", node_tests: shard === 1, workers: 4,
    })));
    expect(ciOutputs(selectCiScope(["src/locales/pt-br.json", "src/App.tsx"]), PR).vitest_matrix).toEqual(vitestMatrix(["ubuntu-latest"]));
  });

  it("runs the docs tests in one job for docs, and skips the build", () => {
    const out = ciOutputs(selectCiScope(["docs/analytics.md"]), PR);
    expect(out).toMatchObject({ jobs: ["vitest"] });
    expect(out.vitest_matrix.include).toEqual([{
      os: "ubuntu-latest", part: "docs tests", shard: 1, shards: 1, files: VITEST_SUBSETS["docs-tests"].files.join(" "), skip: "", e2e: "all", node_tests: false, workers: 4,
    }]);
    expect(ciOutputs(selectCiScope(["docs/analytics.md", "src/locales/pt-br.json"]), PR).vitest_matrix.include.map((entry: { part: string }) => entry.part))
      .toEqual(["locale tests 1/2", "locale tests 2/2", "docs tests"]);
  });

  it("skips the build and every job when nothing is selected, keeping a full matrix for the skipped vitest job", () => {
    expect(ciOutputs({ checks: [] }, PR)).toEqual(staticOnly(PR, false));
  });

  it("runs every job, on every platform the event covers, for the full scope", () => {
    expect(ciOutputs(FULL_SCOPE, ALL)).toEqual(everything(ALL));
    expect(ciOutputs(FULL_SCOPE, PR)).toEqual(everything(PR));
  });

  it("puts every e2e-capable platform's shards in the vitest job only when its tests are selected", () => {
    const windows = ciOutputs({ checks: ["host-tests"] }, ALL).vitest_matrix.include;
    expect(new Set(windows.map((entry: { os: string }) => entry.os))).toEqual(new Set(["macos-latest", "windows-latest"]));
  });

  it("runs Linux's and Windows' every shard and every x64 Linux check for main", () => {
    const out = ciOutputs(MAIN_SCOPE, MAIN);
    expect(out).toEqual(mainLane());
    expect(out.vitest_matrix.include.map((entry: { os: string }) => entry.os)).toEqual([...Array(12).fill("ubuntu-latest"), ...Array(8).fill("windows-latest")]);
    expect(out.packaged_server_os).toEqual(LINUX);
    expect(SELECTABLE_JOBS.filter((job) => !out.jobs.includes(job))).toEqual(["cloudflared-linux-arm64", "database-load"]);
    expect(MAIN_SCOPE.checks.every((check) => FULL_SCOPE.checks.includes(check))).toBe(true);
  });

  it("has no Linux package and no Windows computer-control job", () => {
    expect(SELECTABLE_JOBS.filter((job) => job === "package-linux" || job === "windows-cua")).toEqual([]);
  });

  it("leaves every Windows job out where the run's platforms leave Windows out", () => {
    const out = ciOutputs(FULL_SCOPE, LINUX);
    expect(out.jobs).toEqual(SELECTABLE_JOBS);
    expect(out.vitest_matrix).toEqual(vitestMatrix(LINUX));
    expect(out.packaged_server_os).toEqual(LINUX);
    expect(out.vitest_os).toEqual(LINUX);
    expect(LINUX_OS).toEqual(LINUX);
    expect(WINDOWS_OS).toEqual(PR);
  });

  it("runs only the static checks for a commit the merge queue already tested", () => {
    expect(ciOutputs(QUEUED_SCOPE, MAIN)).toEqual(staticOnly(MAIN, false));
  });

  it("names each event's lane: a pull request its areas, main and the merge queue Linux, the rest every platform", () => {
    expect(laneOf("pull_request")).toBe("pr");
    expect(laneOf("push")).toBe("main");
    expect(laneOf("merge_group")).toBe("main");
    for (const event of FULL_LANE_EVENTS) expect(laneOf(event), event).toBe("full");
    expect(FULL_LANE_EVENTS).toEqual(["schedule", "workflow_dispatch"]);
    expect(ALL_OS).toEqual(ALL);
  });
});

describe("the Linux work in the static job, on a Boat VM", () => {
  const linuxShards = vitestMatrix(LINUX).include;

  it("runs a server change's Linux shards, behavior evals and packaged server there, and no Linux job", () => {
    const out = moveLinuxIntoStatic(ciOutputs(selectCiScope(["server/index.ts"]), LINUX));
    expect(out.jobs).toEqual(SERVER_JOBS.filter((job) => !["vitest", "behavior-evals", "packaged-server"].includes(job)));
    expect(out.linux_lanes).toEqual({ vitest: linuxShards, evals: true, packaged_server: true });
    expect(out.vitest_matrix).toEqual(vitestMatrix(LINUX));
    expect(out.vitest_os).toEqual(LINUX);
  });

  it("keeps the Windows shards as a job, and the packaged server only on Linux", () => {
    const out = moveLinuxIntoStatic(ciOutputs(FULL_SCOPE, PR));
    expect(out.jobs).toEqual(SELECTABLE_JOBS.filter((job) => job !== "behavior-evals" && job !== "packaged-server"));
    expect(out.vitest_matrix).toEqual(vitestMatrix(["windows-latest"]));
    expect(out.packaged_server_os).toEqual(LINUX);
    expect(out.linux_lanes).toEqual({ vitest: linuxShards, evals: true, packaged_server: true });
    expect(moveLinuxIntoStatic(ciOutputs(MAIN_SCOPE, MAIN)).jobs).toEqual(MAIN_JOBS.filter((job) => job !== "behavior-evals" && job !== "packaged-server"));
  });

  it("runs a docs or translation change's subset there, and nothing when nothing is selected", () => {
    const docs = moveLinuxIntoStatic(ciOutputs({ checks: ["docs-tests"] }, LINUX));
    expect(docs.jobs).toEqual([]);
    expect(docs.linux_lanes).toEqual({ vitest: ciOutputs({ checks: ["docs-tests"] }, LINUX).vitest_matrix.include, evals: false, packaged_server: false });
    expect(moveLinuxIntoStatic(ciOutputs({ checks: [] }, LINUX))).toEqual({
      ...staticOnly(LINUX, false), linux_lanes: { vitest: [], evals: false, packaged_server: false },
    });
  });

  it("does it only when the static job is told it runs on Boat", () => {
    const { directory, git, base } = fixture("src/App.tsx");
    writeFileSync(join(directory, "src/App.tsx"), "changed\n");
    git("commit", "--quiet", "-am", "renderer");
    const eventPath = join(directory, "event.json");
    const outputPath = join(directory, "output.txt");
    writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } } }));
    const result = spawnSync(process.execPath, [script], {
      cwd: directory, encoding: "utf8", timeout: 5_000,
      env: { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_OUTPUT: outputPath, DMZ_CI_LINUX_IN_STATIC: "true" },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(outputs(readFileSync(outputPath, "utf8"))).toEqual(moveLinuxIntoStatic(ciOutputs(selectCiScope(["src/App.tsx"]), LINUX)));
    expect(result.stdout).toContain("this job runs 2 Linux vitest lane(s)");
  });
});

describe("Windows on a pull request", () => {
  const reason = (files: string[], lines: string[] = [], labels: string[] = []) =>
    windowsReason({ files, labels, hostE2e: Object.keys(HOST_E2E), lines: () => lines });

  it("runs for the windows label whatever changed", () => {
    expect(WINDOWS_LABEL).toBe("windows");
    expect(reason(["docs/guide.md"], [], ["bug", "windows"])).toBe('the "windows" label');
    expect(reason(["server/index.ts"], [], ["Windows-ish"])).toBeNull();
  });

  it.each([
    "build/installer.nsh", "scripts/build-cua-win.mjs", "electron/cua-windows-isolation.mjs",
    "scripts/smoke-cua-win-embedded.mjs", "server/win32-paths.ts", "server/shell/windows.ts", "server/foo.win32.test.ts",
    "pnpm-lock.yaml", "pnpm-workspace.yaml", ".gitattributes", "vite.config.ts",
    "third_party/browser/agent-browser-windows-stdio.patch", ".github/workflows/ci.yml", "scripts/ci-scope.mjs",
    "scripts/testing/host-e2e.ts", "scripts/testing/vitest-shard-weights.json", "server/testing/host-timeout.ts",
    "scripts/bundle-server.mjs", ...Object.keys(HOST_E2E),
  ])("runs for %s", (file) => {
    expect(reason(["src/App.tsx", file])).toBe(file);
  });

  it.each([
    "server/index.ts", "src/components/WindowFrame.tsx", "server/darwin.ts", "server/twin.ts", "scripts/verify-sidebar.ts",
    "scripts/control-dmz.ts", ".github/workflows/boat.yml", "tsconfig.json", "server/delta-context.e2e.test.ts",
    // Code no Windows job runs, a workflow the Windows jobs never ran and a package.json alone.
    "electron/cua.mjs", "electron-builder.yml", "scripts/smoke-packaged-server.mjs",
    "electron/main.mjs", "electron/chrome-rail.d.mts", ".github/workflows/package-win.yml",
    "scripts/ci-import-graph.mjs", "package.json",
  ])("waits for main for %s alone", (file) => {
    expect(reason([file])).toBeNull();
  });

  it.each([
    ['+  if (process.platform === "win32") return;'], ['-  if (os === "win32") wait(); // the folder stays'], ["+  const shell = \"powershell.exe\";"],
    ["+  join(env.USERPROFILE, x)"], ["+  spawn(cmd, args, { windowsHide: true })"], ["+  path.win32.join(a, b)"], ["+    runs-on: windows-latest"],
  ])("runs for a changed line %j", (line) => {
    expect(reason(["server/index.ts"], ["diff --git a/server/index.ts b/server/index.ts", line])).toBe(`the changed line ${JSON.stringify(line)}`);
  });

  it.each([
    ["server/index.ts", "-  // Windows keeps a running process's folder"],
    ["server/index.ts", "+   * On Windows (win32) the path is quoted."],
    ["server/index.ts", "+  /* win32 */ const quoted = true;"],
    ["server/index.ts", "+  const quoted = quote(path); // as cmd.exe wants on win32"],
    ["server/index.ts", '+  notice: "Open it on Windows or in PowerShell",'],
    ["src/components/Download.tsx", "+  <p>The Windows installer keeps your bots.</p>"],
    [".github/workflows/release.yml", "+  # windows-latest has no Docker"],
  ])("leaves %s's changed line %j to main: prose and comments are not code", (file, line) => {
    expect(reason([file], [`diff --git a/${file} b/${file}`, `+++ b/${file}`, line])).toBeNull();
  });

  it("reads a line as code of the file the diff names before it", () => {
    const line = "+# windows-latest";
    expect(reason(["x"], ["diff --git a/ci.yml b/ci.yml", line])).toBeNull();
    expect(reason(["x"], ["diff --git a/run.ts b/run.ts", line])).toBe(`the changed line ${JSON.stringify(line)}`);
    expect(codeOfLine('  const url = "http://host/win32"; // note', "a.ts")).toBe('  const url = "http://host/win32";');
  });

  it("reads only added and removed lines, not file headers or a window", () => {
    expect(reason(["server/index.ts"], [
      "--- a/server/Windows.ts", "+++ b/server/Windows.ts", "@@ -1 +1 @@ Windows", " Windows context", "+const frame = window.open(url);",
      "-  new BrowserWindow()", "+// two windows side by side",
    ])).toBeNull();
  });

  it("reads the lines only when no label or path decided, and runs Windows when they cannot be read", () => {
    const unread = () => { throw new Error("diff too large"); };
    expect(windowsReason({ files: ["pnpm-lock.yaml"], lines: unread })).toBe("pnpm-lock.yaml");
    expect(windowsReason({ files: ["server/index.ts"], lines: unread })).toBe("a change whose lines could not be read (diff too large)");
  });
});

/** Relative imports, `@/` included, that load code when run; `import type` loads nothing. */
const IMPORT = /(?:^|[^\w$.])(?:import|export)\s+(?!type\b)(?:[^"'`;]*?\sfrom\s*)?["']([^"']+)["']|(?:^|[^\w$.])(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/gm;
const CODE = /\.[cm]?[jt]sx?$/;
const TEST_FILE = /\.(?:test|node-test)\.[cm]?[jt]sx?$|(?:^|\/)(?:test|testing|fixtures)\//;

function codeFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) return [];
    const path = join(directory, entry.name);
    return entry.isDirectory() ? codeFiles(path) : CODE.test(entry.name) ? [path] : [];
  });
}

function resolveImport(from: string, specifier: string) {
  const base = (specifier.startsWith("@/") ? join(ROOT, "src", specifier.slice(2)) : specifier.startsWith(".") ? resolve(dirname(from), specifier) : null)
    ?.replace(/\?.*$/, "");
  if (!base) return null;
  const candidates = [base, base.replace(/\.js$/, ".ts"), ...["ts", "tsx", "mjs", "cjs", "js"].map((extension) => `${base}.${extension}`),
    ...["ts", "tsx", "js"].map((extension) => join(base, `index.${extension}`))];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null;
}

const importsOf = new Map<string, string[]>();
function imports(file: string) {
  if (!importsOf.has(file)) {
    importsOf.set(file, CODE.test(file)
      ? [...readFileSync(file, "utf8").matchAll(IMPORT)].flatMap((match) => resolveImport(file, match[1] ?? match[2]) ?? [])
      : []);
  }
  return importsOf.get(file)!;
}

/** Every repository file the given files load, transitively, themselves included. */
function importClosure(entries: string[]) {
  const seen = new Set<string>();
  const pending = [...entries];
  while (pending.length > 0) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    pending.push(...imports(file).filter((target) => !seen.has(target)));
  }
  return [...seen].map((file) => relative(ROOT, file).split("\\").join("/"));
}

describe("the repository's import graph", () => {
  it("lists every renderer file the server, Electron, evals, the workers or the sealed app frame test load", () => {
    const frameSmoke = readFileSync(join(ROOT, "scripts/testing/app-frame-sealed-ui.e2e.test.ts"), "utf8");
    expect(frameSmoke).toContain('resolveDir: join(ROOT, "src/components/app")');
    expect(frameSmoke).toContain("from \\\"./app-frame-host.ts\\\"");
    const runtime = ["server", "shared", "packages", "electron", "evals"]
      .flatMap((directory) => codeFiles(join(ROOT, directory)))
      .filter((file) => !TEST_FILE.test(relative(ROOT, file).split("\\").join("/")));
    expect(runtime.length).toBeGreaterThan(500);
    // The language packs the server reads its lines from stay locale changes (SRC_OUTSIDE_RENDERER says why).
    const loaded = importClosure([...runtime, join(ROOT, "src/components/app/app-frame-host.ts")])
      .filter((file) => file.startsWith("src/") && !/^src\/locales\/[^/]+\.json$/.test(file));
    expect(loaded.sort()).toEqual([...SRC_OUTSIDE_RENDERER].sort());
  });

  it("runs every test outside the renderer that reads a translation other than English with the locale tests", () => {
    const files = ["server", "shared", "packages", "evals", "scripts"]
      .flatMap((directory) => codeFiles(join(ROOT, directory)))
      // The selection names the catalogs without reading them.
      .filter((file) => !/[/\\]ci-scope\.(?:mjs|test\.ts)$/.test(file));
    const mentionsTranslations = (file: string) => {
      const text = readFileSync(file, "utf8");
      // A browser extension's own _locales folder is not one of ours.
      return [...text.matchAll(/(?<!_)locales/g)].some((match) => !/^locales\W{1,6}en\.json/.test(text.slice(match.index, match.index + 24)));
    };
    const readers = new Set(files.filter(mentionsTranslations));
    const affected = files
      .filter((file) => /\.test\.[cm]?[jt]s$/.test(file))
      .filter((file) => importClosure([file]).some((loaded) => /^src\/locales\/(?!en\.json$)/.test(loaded) || readers.has(join(ROOT, loaded))))
      .map((file) => relative(ROOT, file).split("\\").join("/"));
    expect(affected).toContain("scripts/generate-locale.test.mjs");
    expect(affected).toContain("server/host/brief-words.test.ts");
    expect(affected.filter((file) => !VITEST_SUBSETS["locale-tests"].files.some((filter) => file.includes(filter)))).toEqual([]);
  });

  it("runs every test that reads the docs with the docs tests or in static", () => {
    const ci = parse(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8"));
    const inStatic = (ci.jobs.static.steps as { run?: string }[]).flatMap((step) => step.run?.startsWith("pnpm exec vitest run ") ? step.run.split(" ").slice(4) : []);
    expect(inStatic).toContain("scripts/testing/verification-docs.test.ts");
    // A docs path a test reads from the repository root: join(ROOT, "docs", ...), new URL("docs/...", ROOT) or read("docs/...").
    const DOCS_READ = /(?:(?:join|resolve)\(\s*ROOT\s*,\s*|new URL\(\s*|\bread\w*\(\s*)["'`]((?:apps\/docs|docs)\b[^"'`]*|[A-Z][A-Z_]+\.md)["'`]/g;
    const readers = ["server", "shared", "packages", "electron", "evals", "scripts", "src"]
      .flatMap((directory) => codeFiles(join(ROOT, directory)))
      .filter((file) => /\.(?:test|node-test)\.[cm]?[jt]sx?$/.test(file) && !file.endsWith("ci-scope.test.ts"))
      .filter((file) => [...readFileSync(file, "utf8").replace(/(["'`])\s*,\s*(["'`])/g, "/").matchAll(DOCS_READ)]
        .some((match) => existsSync(join(ROOT, match[1]))))
      .map((file) => relative(ROOT, file).split("\\").join("/"))
      .sort();
    expect(readers).toEqual([...VITEST_SUBSETS["docs-tests"].files, ...inStatic.filter((file) => file === "scripts/testing/verification-docs.test.ts")].sort());
  });

  it("never loads a test file from other code, so a test under scripts/ affects only the jobs that run it", () => {
    const code = ["server", "shared", "packages", "electron", "evals", "scripts", "src"]
      .flatMap((directory) => codeFiles(join(ROOT, directory)));
    const loaders = code.filter((file) => imports(file).some((target) => /\.test\.[cm]?[jt]sx?$/.test(target)));
    expect(loaders.map((file) => relative(ROOT, file))).toEqual([]);
  });
});

describe("jobs that load only part of the server", () => {
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
  const reach = jobReach(ROOT, tracked);
  const reached = (file: string) => Object.keys(IMPORT_SCOPED_JOBS).filter((job) => reach[job](file));

  it("runs the browser driver, browser identity and behavior evals only for a change their tests load", () => {
    expect(reached("server/browser/cdp/connection.ts")).toEqual(["browser-driver", "browser-identity", "behavior-evals"].filter((job) => reach[job]("server/browser/cdp/connection.ts")));
    expect(reached("server/browser/cdp/connection.ts")).toContain("browser-driver");
    expect(reached("evals/runners/run-evals.ts")).toEqual(["behavior-evals"]);
    expect(reached("evals/README.md")).toEqual(["behavior-evals"]);
    expect(reached("Dockerfile")).toEqual(["browser-driver"]);
    // The bundled skills, which the server reads from skills/ when it starts.
    expect(reached("skills/pdf/SKILL.md")).toEqual(["behavior-evals"]);
    expect(reached("server/testing/setup.ts")).toEqual(["browser-driver", "browser-identity", "behavior-evals"]);
    // The evals start the server by its path (join(ROOT, "server", "index.ts")); the
    // browser driver does not.
    expect(reached("server/index.ts")).toEqual(["behavior-evals"]);
    const scope = selectCiScope(["server/index.ts"], { reach });
    expect(scope.checks).not.toContain("browser-driver");
    for (const job of ["build", "linux-tests", "packaged-server", "ui-smoke", "behavior-evals"]) {
      expect(scope.checks, job).toContain(job);
    }
  });

  it("runs behavior evals for a file only its typecheck reads, through a type-only import", () => {
    // tsc -p evals/tsconfig.json follows `import type`; no other typecheck covers evals/.
    const loads = importGraph(ROOT).closure(tracked.filter((file) => file.startsWith("evals/")));
    expect(loads).toContain("server/activity.ts");
    expect(readFileSync(join(ROOT, "server/activity.ts"), "utf8")).toMatch(/import type [^;]*"\.\.\/shared\/activity\.ts"/);
    expect(loads).not.toContain("shared/activity.ts");
    expect(reach["behavior-evals"]("shared/activity.ts")).toBe(true);
    expect(selectCiScope(["shared/activity.ts"], { reach }).checks).toContain("behavior-evals");
    // A JavaScript module's declaration file is what tsc reads for it.
    expect(importGraph(ROOT, { types: true }).imports("server/browser/egress/policy.ts")).toContain("shared/egress-addresses.d.mts");
  });

  it("counts a file beside one a job loads, other than code, as read by it", () => {
    const loaded = "server/browser/cdp/connection.ts";
    expect(reach["browser-driver"](loaded)).toBe(true);
    expect(reach["browser-driver"]("server/browser/cdp/a-new-asset.json")).toBe(true);
    expect(reach["browser-driver"]("server/browser/cdp/a-new-module.ts")).toBe(false);
  });

  it("runs a job for every change when its tests cannot be found", () => {
    const fallback = jobReach(ROOT, ["README.md"]);
    for (const job of Object.keys(IMPORT_SCOPED_JOBS)) expect(fallback[job]("server/index.ts"), job).toBe(true);
  });

  it("finds each job's tests, and every Node process the browser driver's code starts is one the graph follows", () => {
    const { closure } = importGraph(ROOT);
    const tests = tracked.filter((file) => /\.test\.[cm]?[jt]sx?$/.test(file));
    const entriesOf = (job: string) => JOB_TESTS[job as keyof typeof JOB_TESTS].flatMap((filter) => (filter.endsWith("/") ? tracked : tests).filter((file) => file.includes(filter)));
    for (const job of Object.keys(IMPORT_SCOPED_JOBS)) {
      expect(entriesOf(job).length, job).toBeGreaterThan(0);
      expect(tracked.filter((file) => /\.[cm]?[jt]sx?$/.test(file) && reach[job](file)).length, job).toBeGreaterThan(100);
    }
    // A process started from a path the graph cannot read (a variable) could load anything. Each start in the driver's
    // code was read by hand: its script is a `new URL(..., import.meta.url)` the graph follows. A new one fails here
    // until it is read too (and, if the graph cannot follow it, the driver goes back to running for every server change).
    const loaded = closure([...entriesOf("browser-driver"), "server/testing/setup.ts", "src/testing/all-locales.ts"]);
    const starts = loaded.filter((file) => /\.[cm]?[jt]sx?$/.test(file)
      && /\b(?:spawn|spawnSync|fork|execFile|execFileSync)\(\s*process\.execPath|\bnew Worker\(/.test(readFileSync(join(ROOT, file), "utf8")));
    // setup.ts loads message-db (and its search worker) only when a test file does, so the driver's tests do not.
    expect(starts.sort()).toEqual(["server/browser/cdp/s4-identity.e2e.test.ts"]);
    expect(loaded).toContain("server/browser/cdp/testing/hold-chrome.ts");
    expect(loaded).not.toContain("server/message-search.worker.ts");
    expect(reach["browser-driver"]("server/index.ts")).toBe(false);
  });

  it("names the very test files ci.yml's jobs run", () => {
    const ci = parse(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8"));
    const filters = (run: string) => run.split(/\s+/).filter((word) => /^(?:scripts|server|evals)\//.test(word));
    const runOf = (job: string, name: string) => (ci.jobs[job].steps as { name?: string; run?: string }[]).find((step) => step.name === name)!.run!;
    // Every part gets the whole list and runs its share; the web app's test runs after the build, in one part (duration-sequencer.test.ts).
    expect([...filters(runOf("ui-smoke", "Drive the real renderer through control-dmz ui")), ...filters(runOf("ui-smoke", "Drive the built web app"))].sort())
      .toEqual([...JOB_TESTS["ui-smoke"]].sort());
    expect(filters(runOf("browser-identity", "Drive a real Chrome through the launcher"))).toEqual(JOB_TESTS["browser-identity"]);
    expect(filters(runOf("browser-driver", "S4 on the runner's Google Chrome"))).toEqual(JOB_TESTS["browser-driver"]);
    // The container leg runs a subset of the same files.
    for (const filter of filters(runOf("browser-driver", "S4 inside the server image's runtime, as its own user"))) expect(JOB_TESTS["browser-driver"]).toContain(filter);
    expect(runOf("behavior-evals", "Eval vitest gate (redaction, trace, golden replay)")).toContain("--config evals/vitest.config.ts");
    // The real-box job names its suites once, in its env, for the run and for the check that every one of them ran.
    expect(ci.jobs["bot-box"].env.BOX_SUITES.split(/\s+/).filter(Boolean)).toEqual(JOB_TESTS["bot-box"]);
    expect(ci.jobs["database-load"].env.DATABASE_SUITES.split(/\s+/).filter(Boolean)).toEqual(JOB_TESTS["database-load"]);
  });
});

describe("the renderer's tests on a renderer change", () => {
  it("runs every test outside src/, scripts/ and electron/ that loads a renderer file or reads one", () => {
    const renderer = (file: string) => /^(?:src|public)\//.test(file) && !SRC_OUTSIDE_RENDERER.includes(file) && !WEB_SHARED.includes(file)
      && !/^src\/locales\/[^/]+\.json$/.test(file);
    // A path into the renderer written in the source: "../src/lib/x.ts", join(ROOT, "src", ...), or a list of folders to scan.
    const PATH = /["'`]((?:\.{1,2}\/)*(?:src|public)\/[^"'`$]*)["'`]/g;
    const reads = (file: string) => {
      const text = readFileSync(join(ROOT, file), "utf8");
      return [...text.matchAll(PATH)].some((match) => {
        const target = relative(ROOT, match[1].startsWith(".") ? resolve(dirname(join(ROOT, file)), match[1]) : join(ROOT, match[1])).split("\\").join("/");
        return renderer(target) && existsSync(join(ROOT, target));
      }) || /(?:join|resolve)\(\s*ROOT\s*,\s*["'`](?:src|public)["'`]/.test(text) || /\[[^\]\n]*["'`]server["'`][^\]\n]*["'`]src["'`]/.test(text);
    };
    const tests = ["server", "shared", "packages", "evals"]
      .flatMap((directory) => codeFiles(join(ROOT, directory)))
      .map((file) => relative(ROOT, file).split("\\").join("/"))
      .filter((file) => /\.(?:test|node-test)\.[cm]?[jt]sx?$/.test(file));
    // Every file that loads, at any depth, a renderer file or a file that reads one: one walk back from those.
    const { imports } = importGraph(ROOT);
    const code = ["server", "shared", "packages", "evals", "src", "scripts", "electron"]
      .flatMap((directory) => codeFiles(join(ROOT, directory))).map((file) => relative(ROOT, file).split("\\").join("/"));
    const loadedBy = new Map<string, string[]>();
    for (const file of code) for (const target of imports(file)) loadedBy.set(target, [...loadedBy.get(target) ?? [], file]);
    const seen = new Set([...code.filter((file) => !/^(?:src|public)\//.test(file) && reads(file)), ...[...loadedBy.keys()].filter(renderer)]);
    for (const pending = [...seen]; pending.length > 0;) {
      for (const loader of loadedBy.get(pending.pop()!) ?? []) if (!seen.has(loader)) { seen.add(loader); pending.push(loader); }
    }
    // A test that mounts a renderer page by its entry's path ("/scripts/testing/x-preview.tsx") or a vite build.
    const mounts = (file: string) => /mountPreview\(|["'`]\/(?:src|scripts)\/[^"'`]+\.tsx["'`]|DMZ_UI_DIST/.test(readFileSync(join(ROOT, file), "utf8"));
    for (const test of tests.filter(mounts)) {
      expect(VITEST_SUBSETS["web-tests"].files.some((filter) => test.includes(filter)), `${test} mounts the renderer`).toBe(true);
    }
    const affected = tests.filter((test) => seen.has(test));
    expect(affected).toContain("server/drafts.test.ts");
    expect(affected).toContain("server/app-settings/places.test.ts");
    expect(affected.filter((file) => !RENDERER_TESTS_ELSEWHERE.includes(file)), "missing from RENDERER_TESTS_ELSEWHERE").toEqual([]);
    expect(RENDERER_TESTS_ELSEWHERE.filter((file) => !affected.includes(file)), "listed in RENDERER_TESTS_ELSEWHERE for nothing").toEqual([]);
    for (const file of RENDERER_TESTS_ELSEWHERE) expect(VITEST_SUBSETS["web-tests"].files).toContain(file);
  });
});

describe("CI scope CLI", () => {
  it("runs only the docs tests, without the build, for a docs-only pull request", () => {
    const { directory, git, base } = fixture("docs/guide.md");
    writeFileSync(join(directory, "docs/guide.md"), "updated guide\n");
    git("commit", "--quiet", "-am", "docs");
    const { output, stderr } = run(directory, "pull_request", {
      pull_request: { base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } },
    });
    expect(output).toEqual(ciOutputs({ checks: ["docs-tests"] }, LINUX));
    expect(output).toMatchObject({ jobs: ["vitest"] });
    expect(stderr).toBe("");
  });

  it("ignores base-only server changes after the pull request diverges", () => {
    const { directory, git, base: common } = fixture("server/original.ts");
    writeFileSync(join(directory, "server/original.ts"), "base-only change\n");
    git("commit", "--quiet", "-am", "base change");
    const base = git("rev-parse", "HEAD");
    git("checkout", "--quiet", "--detach", common);
    writeFileSync(join(directory, "docs/guide.md"), "PR-only guide\n");
    git("add", "--", "docs/guide.md");
    git("commit", "--quiet", "-m", "PR docs");
    const { output, stderr } = run(directory, "pull_request", {
      pull_request: { base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } },
    });
    expect(output).toEqual(ciOutputs({ checks: ["docs-tests"] }, LINUX));
    expect(output).toMatchObject({ jobs: ["vitest"] });
    expect(stderr).toBe("");
  });

  it.each(["delete", "rename"])("retains the original source path on %s", (change) => {
    const source = "server/original.ts";
    const { directory, git, base } = fixture(source);
    if (change === "delete") git("rm", "--", source);
    else git("mv", "--", source, "docs/renamed.md");
    git("commit", "--quiet", "-m", change);
    const { output, stderr } = run(directory, "pull_request", {
      pull_request: { base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } },
    });
    // A server change that cannot break Windows first: its Windows jobs wait for main.
    expect(output).toEqual({ jobs: SERVER_JOBS, vitest_os: LINUX, packaged_server_os: LINUX, vitest_matrix: vitestMatrix(LINUX) });
    expect(stderr).toBe("");
  });

  it("runs a renderer pull request's tests on Linux, and a translation pull request's locale tests", () => {
    for (const [source, jobs, oses] of [["src/App.tsx", ["build", "vitest", "ui-smoke"], []], ["src/locales/pt-br.json", ["build", "vitest"], []],
      ["src/locales/en.json", ["build", "vitest", "ui-smoke"], ["ubuntu-latest"]]] as const) {
      const { directory, git, base } = fixture(source);
      writeFileSync(join(directory, source), "changed\n");
      git("commit", "--quiet", "-am", "change");
      const { output, stderr } = run(directory, "pull_request", {
        pull_request: { base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } },
      });
      expect(output).toEqual(ciOutputs(selectCiScope([source]), LINUX));
      expect(output.jobs).toEqual(jobs);
      expect(output.vitest_matrix.include.filter((entry: { files: string }) => !entry.files).map((entry: { os: string }) => entry.os))
        .toEqual(oses.flatMap((os) => Array(12).fill(os)));
      expect(stderr).toBe("");
    }
  });

  it("reads filenames with spaces without turning source into docs", () => {
    const source = "src/first second.md";
    const { directory, git, base } = fixture(source);
    writeFileSync(join(directory, source), "changed\n");
    git("commit", "--quiet", "-am", "change");
    const { output } = run(directory, "pull_request", {
      pull_request: { base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } },
    });
    expect(output).toEqual(ciOutputs({ checks: AREA_CHECKS.web }, LINUX));
  });

  it.each(["missing", "invalid", "unavailable", "empty"])("falls back loudly for a %s diff", (kind) => {
    const { directory, base } = fixture();
    const payload = kind === "missing" ? {} : {
      pull_request: { base: { sha: base }, head: { sha: kind === "invalid" ? "--help" : kind === "unavailable" ? "f".repeat(40) : base } },
    };
    const { output, stderr } = run(directory, "pull_request", payload);
    expect(output).toEqual(everything(ALL));
    expect(stderr).toContain("using all checks");
  });

  it.each(["schedule", "workflow_dispatch"])("runs everything on every platform for %s", (event) => {
    const { directory } = fixture("docs/guide.md");
    expect(run(directory, event, {}).output).toEqual(everything(ALL));
  });

  it("runs main's checks for a merge group, whatever it changes", () => {
    const { directory } = fixture("docs/guide.md");
    expect(run(directory, "merge_group", { merge_group: { head_sha: "f".repeat(40) } }).output).toEqual(mainLane());
  });
});

const pkg = (version: string, extra: Record<string, unknown> = {}) =>
  `${JSON.stringify({ name: "dmzbot", private: true, version, scripts: { test: "vitest run" }, ...extra }, null, 2)}\n`;

describe("version-only package.json", () => {
  it("is only a changed top-level version", () => {
    expect(versionOnlyPackageJson(pkg("0.1.100"), pkg("0.1.101"))).toBe(true);
    // the bump writes package.json with npm pkg set; formatting is not a change
    expect(versionOnlyPackageJson(pkg("0.1.100"), JSON.stringify(JSON.parse(pkg("0.1.101"))))).toBe(true);
  });

  it.each([
    ["the same version", pkg("0.1.100"), pkg("0.1.100")],
    ["a dependency added", pkg("0.1.100"), pkg("0.1.101", { dependencies: { zod: "4" } })],
    ["a script changed", pkg("0.1.100"), pkg("0.1.101").replace("vitest run", "vitest run --bail")],
    ["a nested version changed", pkg("0.1.100", { engines: { version: "1" } }), pkg("0.1.101", { engines: { version: "2" } })],
    ["other keys reordered", pkg("0.1.100"), JSON.stringify({ private: true, name: "dmzbot", version: "0.1.101", scripts: { test: "vitest run" } })],
    ["no version before", JSON.stringify({ name: "x" }), JSON.stringify({ name: "x", version: "1.0.0" })],
    ["not JSON", "{", pkg("0.1.101")],
    ["not an object", "[]", "[]"],
  ])("is false for %s", (_, before, after) => {
    expect(versionOnlyPackageJson(before, after)).toBe(false);
  });

  it("scopes a push by its own files", () => {
    const show = (rev: string) => (rev === "before" ? pkg("0.1.100") : pkg("0.1.101"));
    expect(selectPushScope(["package.json"], show)).toEqual({ runtime: false });
    expect(selectPushScope(["docs/ci.md", "README.md"], show)).toEqual({ runtime: false });
    expect(selectPushScope(["package.json", "pnpm-lock.yaml"], show)).toEqual({ runtime: true });
    expect(selectPushScope(["package.json", "docs/ci.md"], show)).toEqual({ runtime: true });
    expect(selectPushScope(["server/index.ts"], show)).toEqual({ runtime: true });
    expect(selectPushScope(["package.json"], () => pkg("0.1.100"))).toEqual({ runtime: true });
    expect(selectPushScope(["package.json"], () => { throw new Error("missing"); })).toEqual({ runtime: true });
  });

  it("never narrows a push the way it narrows a pull request", () => {
    const show = () => pkg("0.1.100");
    for (const file of ["apps/docs/content/index.mdx", "src/locales/pt-br.json", "src/App.tsx", "server/index.ts"]) {
      expect(selectPushScope([file], show), file).toEqual({ runtime: true });
    }
    expect(selectPushScope([], show)).toEqual({ runtime: true });
  });
});

type FakeRun = { id?: number; event: string; status: string; conclusion: string | null };

/** A GitHub that answers the CI runs of one commit and the jobs of one run; the
 * script under test runs asynchronously so this server can answer it. */
async function fakeRunsApi(runs: Record<string, FakeRun[]>, jobs: Record<number, Array<{ name: string; conclusion: string | null }>> = {}) {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url} ${request.headers.authorization}`);
    const url = new URL(request.url!, "http://x");
    const sha = url.searchParams.get("head_sha") ?? "";
    const runId = /^\/repos\/o\/r\/actions\/runs\/(\d+)\/jobs$/.exec(url.pathname)?.[1];
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(runId ? { jobs: jobs[Number(runId)] ?? [] } : { workflow_runs: runs[sha] ?? [] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, requests, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function runPush(directory: string, payload: unknown, env: Record<string, string | undefined>) {
  const eventPath = join(directory, "event.json");
  const outputPath = join(directory, "output.txt");
  writeFileSync(eventPath, JSON.stringify(payload));
  const childEnv: Record<string, string | undefined> = { ...process.env, GITHUB_EVENT_NAME: "push", GITHUB_EVENT_PATH: eventPath, GITHUB_OUTPUT: outputPath, ...env };
  for (const [key, value] of Object.entries(childEnv)) if (value === undefined) delete childEnv[key];
  const stderr = await new Promise<string>((resolve, reject) => {
    execFile(process.execPath, [script], { cwd: directory, env: childEnv as NodeJS.ProcessEnv, encoding: "utf8", timeout: 10_000 },
      (error, _stdout, stderr) => (error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stderr)));
  });
  return { output: outputs(readFileSync(outputPath, "utf8")), stderr };
}

describe("CI scope CLI on a push to main", () => {
  function pushFixture(change: (directory: string) => void) {
    const { directory, git } = fixture("server/index.ts");
    writeFileSync(join(directory, "package.json"), pkg("0.1.100"));
    git("add", "--", "package.json");
    git("commit", "--quiet", "-m", "package");
    const before = git("rev-parse", "HEAD");
    change(directory);
    git("add", "--all");
    git("commit", "--quiet", "-m", "change");
    return { directory, before, after: git("rev-parse", "HEAD") };
  }
  const bump = (directory: string) => writeFileSync(join(directory, "package.json"), pkg("0.1.101"));
  const docs = (directory: string) => writeFileSync(join(directory, "docs/guide.md"), "guide\n");
  const code = (directory: string) => writeFileSync(join(directory, "server/index.ts"), "changed\n");
  const green = [{ event: "push", status: "completed", conclusion: "success" }];
  const runsOf = (sha: string) => `GET /repos/o/r/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100 Bearer t`;
  const github = (api: { url: string }) => ({ GITHUB_API_URL: api.url, GH_TOKEN: "t", GITHUB_REPOSITORY: "o/r" });

  it.each([["the version bump", bump], ["a docs-only merge", docs]])("skips the runtime jobs for %s after a green commit", async (_, change) => {
    const { directory, before, after } = pushFixture(change);
    const api = await fakeRunsApi({ [before]: [{ event: "pull_request", status: "completed", conclusion: "failure" }, ...green] });
    try {
      const { output, stderr } = await runPush(directory, { before, after }, github(api));
      expect(output).toEqual(staticOnly(MAIN, true));
      expect(stderr).toBe("");
      expect(api.requests).toEqual([runsOf(after), runsOf(before)]);
    } finally {
      await api.close();
    }
  });

  it.each([["a code change", code], ["the version bump", bump]])("runs only the static checks for %s the merge queue already passed", async (_, change) => {
    const { directory, before, after } = pushFixture(change);
    // The queue lands its group's commit once the gate passes, before the run's last job has finished.
    const api = await fakeRunsApi({ [after]: [{ id: 77, event: "merge_group", status: "in_progress", conclusion: null }] }, {
      77: [{ name: "vitest (ubuntu-latest, shard 1/8)", conclusion: "success" }, { name: "CI", conclusion: "success" }],
    });
    try {
      const { output, stderr } = await runPush(directory, { before, after }, github(api));
      expect(output).toEqual(ciOutputs(QUEUED_SCOPE, MAIN));
      expect(stderr).toBe("");
    } finally {
      await api.close();
    }
  });

  it.each([
    ["failed its gate", [{ name: "CI", conclusion: "failure" }]],
    ["has not passed its gate yet", [{ name: "CI", conclusion: null }]],
  ])("runs main's checks for a commit whose merge-group run %s", async (_, gateJobs) => {
    const { directory, before, after } = pushFixture(code);
    const api = await fakeRunsApi({ [after]: [{ id: 78, event: "merge_group", status: "completed", conclusion: "failure" }] }, { 78: gateJobs });
    try {
      const { output, stderr } = await runPush(directory, { before, after }, github(api));
      expect(output).toEqual(mainLane());
      expect(stderr).toBe("");
      expect(api.requests).toEqual([runsOf(after), "GET /repos/o/r/actions/runs/78/jobs?per_page=100 Bearer t"]);
    } finally {
      await api.close();
    }
  });

  it.each([
    ["was replaced by this push", [{ event: "push", status: "completed", conclusion: "cancelled" }]],
    ["failed", [{ event: "push", status: "completed", conclusion: "failure" }]],
    ["never ran", []],
    ["only passed as a pull request", [{ event: "pull_request", status: "completed", conclusion: "success" }]],
  ])("runs main's checks for a version bump when the commit before it %s", async (_, runs) => {
    const { directory, before, after } = pushFixture(bump);
    const api = await fakeRunsApi({ [before]: runs });
    try {
      const { output, stderr } = await runPush(directory, { before, after }, github(api));
      expect(output).toEqual(mainLane());
      expect(stderr).toContain("has no green CI run of its own");
    } finally {
      await api.close();
    }
  });

  it("runs main's checks when the pushed commit's CI cannot be read", async () => {
    const { directory, before, after } = pushFixture(bump);
    const { output, stderr } = await runPush(directory, { before, after }, { GH_TOKEN: undefined, GITHUB_REPOSITORY: undefined });
    expect(output).toEqual(mainLane());
    expect(stderr).toContain("using main's checks");
  });

  it.each([
    ["a code change", code],
    ["a version bump with a dependency", (directory: string) => writeFileSync(join(directory, "package.json"), pkg("0.1.101", { dependencies: { zod: "4" } }))],
    ["a version bump with code", (directory: string) => { bump(directory); code(directory); }],
  ])("runs main's checks for %s, asking GitHub only about the merge queue", async (_, change) => {
    const { directory, before, after } = pushFixture(change);
    const api = await fakeRunsApi({ [before]: green });
    try {
      const { output, stderr } = await runPush(directory, { before, after }, github(api));
      expect(output).toEqual(mainLane());
      expect(stderr).toBe("");
      expect(api.requests).toEqual([runsOf(after)]);
    } finally {
      await api.close();
    }
  });

  it.each([
    ["a missing payload", {}],
    ["a new branch", { before: "0".repeat(40), after: "f".repeat(40) }],
    ["an unknown commit", { before: "f".repeat(40), after: "e".repeat(40) }],
  ])("falls back loudly to main's checks for %s", async (_, payload) => {
    const { directory } = fixture();
    const { output, stderr } = await runPush(directory, payload, {});
    expect(output).toEqual(mainLane());
    expect(stderr).toContain("using main's checks");
  });
});

describe("CI scope CLI on a pull request's Windows jobs", () => {
  function serverChange(content: string, file = "server/paths.ts") {
    const { directory, git, base } = fixture(file);
    writeFileSync(join(directory, file), content);
    git("commit", "--quiet", "-am", "change");
    return { directory, payload: { pull_request: { number: 7, base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } } } };
  }

  /** A GitHub that answers one pull request's labels and draft state, or fails with `status`. */
  async function fakeLabelsApi(labels: string[], status = 200, draft = false) {
    const requests: string[] = [];
    const server = createServer((request, response) => {
      requests.push(`${request.method} ${request.url} ${request.headers.authorization}`);
      response.statusCode = status;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(status === 200 ? { number: 7, draft, labels: labels.map((name) => ({ name })) } : { message: "nope" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { env: { GITHUB_API_URL: url, GH_TOKEN: "t", GITHUB_REPOSITORY: "o/r" }, requests, close: () => new Promise((resolve) => server.close(resolve)) };
  }

  async function runPullRequest(directory: string, payload: unknown, env: Record<string, string> = {}) {
    const eventPath = join(directory, "event.json");
    const outputPath = join(directory, "output.txt");
    writeFileSync(eventPath, JSON.stringify(payload));
    const childEnv: NodeJS.ProcessEnv = { ...process.env, GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_OUTPUT: outputPath, ...env };
    if (!env.GH_TOKEN) delete childEnv.GH_TOKEN;
    const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      execFile(process.execPath, [script], { cwd: directory, env: childEnv, encoding: "utf8", timeout: 10_000 },
        (error, out, err) => (error ? reject(new Error(`${error.message}\n${err}`)) : resolve({ stdout: out, stderr: err })));
    });
    return { output: outputs(readFileSync(outputPath, "utf8")), stdout, stderr };
  }

  const serverJobs = (oses: string[]) => ({ jobs: SERVER_JOBS, vitest_os: oses, packaged_server_os: LINUX, vitest_matrix: vitestMatrix(oses, { lane: "pr" }) });

  it("runs the Windows jobs for a changed line that names Windows, and says why", async () => {
    const { directory, payload } = serverChange('if (process.platform === "win32") quote();\n');
    const { output, stdout, stderr } = await runPullRequest(directory, payload);
    expect(output).toEqual(serverJobs(PR));
    expect(stdout).toContain('Windows runs for the changed line "+if (process.platform === \\"win32\\") quote();"');
    expect(stderr).toBe("");
  });

  it("leaves the Windows jobs to main for a change that cannot break Windows first, and says how to run them", async () => {
    const { directory, payload } = serverChange("export const greeting = \"hello\";\n");
    const { output, stdout, stderr } = await runPullRequest(directory, payload);
    expect(output).toEqual(serverJobs(LINUX));
    expect(stdout).toContain('label the PR "windows" and re-run');
    expect(stderr).toBe("");
  });

  it("runs the Windows jobs for a path that names Windows", async () => {
    const { directory, payload } = serverChange("app\n", "server/win32-paths.ts");
    expect((await runPullRequest(directory, payload)).output).toEqual(serverJobs(PR));
  });

  it("runs the Windows jobs for the label the pull request has now, so a re-run after labelling runs them", async () => {
    const { directory, payload } = serverChange("export const greeting = \"hello\";\n");
    const api = await fakeLabelsApi(["bug", "windows"]);
    try {
      const { output, stderr } = await runPullRequest(directory, payload, api.env);
      expect(output).toEqual(serverJobs(PR));
      expect(stderr).toBe("");
      expect(api.requests).toEqual(["GET /repos/o/r/pulls/7 Bearer t"]);
    } finally {
      await api.close();
    }
  });

  it("falls back to the labels in the event when GitHub cannot answer", async () => {
    const { directory, payload } = serverChange("export const greeting = \"hello\";\n");
    const api = await fakeLabelsApi([], 502);
    try {
      const labelled = { pull_request: { ...payload.pull_request, labels: [{ name: "windows" }] } };
      const { output, stderr } = await runPullRequest(directory, labelled, api.env);
      expect(output).toEqual(serverJobs(PR));
      expect(stderr).toContain("reading the pull request's labels and draft state from its event (HTTP 502");
    } finally {
      await api.close();
    }
  });

  it("runs no Windows job for the windows label when the change selects none", async () => {
    const { directory, git, base } = fixture("src/App.tsx");
    writeFileSync(join(directory, "src/App.tsx"), "if (navigator.platform === \"win32\") {}\n");
    git("commit", "--quiet", "-am", "renderer");
    const api = await fakeLabelsApi(["windows"]);
    try {
      const payload = { pull_request: { number: 7, base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } } };
      const { output } = await runPullRequest(directory, payload, api.env);
      expect(output).toEqual(ciOutputs(selectCiScope(["src/App.tsx"]), LINUX));
      expect(api.requests).toEqual(["GET /repos/o/r/pulls/7 Bearer t"]);
    } finally {
      await api.close();
    }
  });

  it("runs only the static checks for a draft, and tells the gate, as the pull request is now", async () => {
    const { directory, payload } = serverChange("export const greeting = \"hello\";\n");
    const api = await fakeLabelsApi([], 200, true);
    try {
      const { output, stdout, stderr } = await runPullRequest(directory, payload, api.env);
      expect(output).toEqual({ ...ciOutputs(DRAFT_SCOPE, LINUX), draft: true });
      expect(output.jobs).toEqual([]);
      expect(stdout).toContain("a draft runs only these static checks");
      expect(stdout).toContain("marked ready for review");
      expect(stderr).toBe("");
    } finally {
      await api.close();
    }
    // Marked ready: the event still says draft, GitHub does not.
    const again = serverChange("export const greeting = \"hello\";\n");
    const ready = await fakeLabelsApi([], 200, false);
    try {
      const drafted = { pull_request: { ...again.payload.pull_request, draft: true } };
      expect((await runPullRequest(again.directory, drafted, ready.env)).output).toEqual(serverJobs(LINUX));
    } finally {
      await ready.close();
    }
  });

  it("falls back to the event's draft state when GitHub cannot answer", async () => {
    const { directory, payload } = serverChange("export const greeting = \"hello\";\n");
    const drafted = { pull_request: { ...payload.pull_request, draft: true } };
    expect((await runPullRequest(directory, drafted)).output).toEqual({ ...ciOutputs(DRAFT_SCOPE, LINUX), draft: true });
  });

  it.each([[false], [true]])("runs every check on Linux and Windows for the full-ci label, a draft or not (draft: %s)", async (draft) => {
    const { directory, git, base } = fixture("docs/guide.md");
    writeFileSync(join(directory, "docs/guide.md"), "changed\n");
    git("commit", "--quiet", "-am", "docs");
    const api = await fakeLabelsApi(["bug", FULL_CI_LABEL], 200, draft);
    try {
      const payload = { pull_request: { number: 7, base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } } };
      const { output, stdout } = await runPullRequest(directory, payload, api.env);
      expect(FULL_CI_LABEL).toBe("full-ci");
      expect(output).toEqual(everything(PR));
      expect(stdout).toContain('every check, Linux and Windows, for the "full-ci" label');
    } finally {
      await api.close();
    }
  });
  describe("while CI_WINDOWS is not on (DMZ_CI_WINDOWS=off)", () => {
    // Windows is verified on the maintainer's own Windows machine (docs/changes/pull-requests.md), so ci.yml passes
    // "off" unless the CI_WINDOWS repository variable is "on", and the static job's log says when to verify it.
    const off = { DMZ_CI_WINDOWS: "off" };

    it("runs a change that can break Windows on Linux only, and says to verify Windows locally and why", async () => {
      const { directory, payload } = serverChange("app\n", "server/win32-paths.ts");
      const { output, stdout, stderr } = await runPullRequest(directory, payload, off);
      expect(output).toEqual(serverJobs(LINUX));
      expect(stdout).toContain("CI scope: no Windows job, because the CI_WINDOWS repository variable is not on: verify Windows locally (server/win32-paths.ts)");
      expect(stderr).toBe("");
    });

    it("says nothing about Windows for a change that cannot break it", async () => {
      const { directory, payload } = serverChange("export const greeting = \"hello\";\n");
      const { output, stdout } = await runPullRequest(directory, payload, off);
      expect(output).toEqual(serverJobs(LINUX));
      expect(stdout).not.toContain("verify Windows locally");
    });

    it("runs every check of the full-ci label on Linux only", async () => {
      const { directory, payload } = serverChange("export const greeting = \"hello\";\n");
      const api = await fakeLabelsApi([FULL_CI_LABEL]);
      try {
        const { output, stdout } = await runPullRequest(directory, payload, { ...api.env, ...off });
        const { scope, oses } = withoutWindows(FULL_SCOPE, PR);
        expect(output).toEqual(ciOutputs(scope, oses));
        expect(output.vitest_os).toEqual(LINUX);
        expect(stdout).toContain(`verify Windows locally (the "${FULL_CI_LABEL}" label)`);
      } finally {
        await api.close();
      }
    });

    it("tells a draft that can break Windows to verify it locally before it is marked ready", async () => {
      const { directory, payload } = serverChange("app\n", "server/win32-paths.ts");
      const api = await fakeLabelsApi([], 200, true);
      try {
        const { output, stdout } = await runPullRequest(directory, payload, { ...api.env, ...off });
        expect(output).toEqual({ ...ciOutputs(DRAFT_SCOPE, LINUX), draft: true });
        expect(stdout).toContain("verify Windows locally (server/win32-paths.ts)");
      } finally {
        await api.close();
      }
    });

    it("keeps the Windows jobs while the variable is on", async () => {
      const { directory, payload } = serverChange("app\n", "server/win32-paths.ts");
      expect((await runPullRequest(directory, payload, { DMZ_CI_WINDOWS: "on" })).output).toEqual(serverJobs(PR));
    });
  });
});

describe("CI scope without macOS (DMZ_CI_MACOS=off)", () => {
  // A private repository on GitHub Free pays a macOS minute about ten times a Linux one (docs/ci.md), so ci.yml passes
  // the CI_MACOS repository variable, "off" unless it is set, and ci-scope then selects no macOS job.
  it("drops the macOS shards from a scope", () => {
    expect(MACOS_CHECKS).toEqual([]);
    const { scope, oses } = withoutMacos(FULL_SCOPE, ALL);
    expect(scope).toEqual(FULL_SCOPE);
    expect(oses).toEqual(PR);
    expect(withoutMacos(MAIN_SCOPE, MAIN)).toEqual({ scope: MAIN_SCOPE, oses: MAIN });
  });

  it.each(["schedule", "workflow_dispatch"])("runs the full lane on Linux and Windows only for %s", (event) => {
    const { directory } = fixture("docs/guide.md");
    const { output } = run(directory, event, {}, { DMZ_CI_MACOS: "off" });
    const { scope, oses } = withoutMacos(FULL_SCOPE, ALL);
    expect(output).toEqual(ciOutputs(scope, oses));
    expect(output.vitest_os).toEqual(PR);
    expect(output.vitest_matrix.include.some((entry: { os: string }) => entry.os === "macos-latest")).toBe(false);
  });

  it("keeps a server pull request on Linux", () => {
    const source = "server/original.ts";
    const { directory, git, base } = fixture(source);
    git("rm", "--quiet", "--", source);
    git("commit", "--quiet", "-m", "delete");
    const { output, stderr } = run(directory, "pull_request", {
      pull_request: { base: { sha: base }, head: { sha: git("rev-parse", "HEAD") } },
    }, { DMZ_CI_MACOS: "off" });
    expect(output).toEqual({ jobs: SERVER_JOBS, vitest_os: LINUX, packaged_server_os: LINUX, vitest_matrix: vitestMatrix(LINUX) });
    expect(stderr).toBe("");
  });

  it.each(["on", ""])("keeps macOS when the variable is %j", (value) => {
    const { directory } = fixture("docs/guide.md");
    expect(run(directory, "schedule", {}, { DMZ_CI_MACOS: value }).output).toEqual(everything(ALL));
  });
});

describe("CI scope without Windows (DMZ_CI_WINDOWS=off)", () => {
  it("drops the Windows platform from a scope", () => {
    expect(WINDOWS_CHECKS).toEqual([]);
    expect(withoutWindows(FULL_SCOPE, ALL)).toEqual({
      scope: FULL_SCOPE,
      oses: ["macos-latest", "ubuntu-latest"],
    });
  });

  it.each(["schedule", "workflow_dispatch", "push"])("runs on Linux only for %s while CI_MACOS and CI_WINDOWS are off", (event) => {
    const { directory } = fixture("docs/guide.md");
    // A push with no readable commits falls back to main's lane, which would run Windows.
    const { output } = run(directory, event, {}, { DMZ_CI_MACOS: "off", DMZ_CI_WINDOWS: "off" });
    expect(output.vitest_os).toEqual(LINUX);
    expect(output.packaged_server_os).toEqual(LINUX);
    expect(output.vitest_matrix.include.every((entry: { os: string }) => entry.os === "ubuntu-latest")).toBe(true);
  });
});

describe("the real-box job", () => {
  it("runs on every server change and on a change to one of its suites, never on a renderer or docs change", () => {
    expect(selectCiScope(["server/bot-box/box.ts"]).checks).toContain("bot-box");
    expect(selectCiScope(["server/bot-box/self-check.linux.test.ts"]).checks).toContain("bot-box");
    expect(selectCiScope(["src/App.tsx"]).checks).not.toContain("bot-box");
    expect(selectCiScope(["docs/ci.md"]).checks).not.toContain("bot-box");
    expect(FULL_SCOPE.checks).toContain("bot-box");
  });

  it("names suites that exist, each a real-box Linux suite", () => {
    for (const file of JOB_TESTS["bot-box"]) {
      expect(file, file).toMatch(/\.linux\.test\.ts$/);
      expect(existsSync(join(ROOT, file)), file).toBe(true);
    }
  });

  it("runs every test that skips itself where this machine has no real box", () => {
    // Such a test asks detectBox about the machine it runs on; one that hands it a `probe` decides the answer itself and
    // runs in every shard. Left out of the job, it skips in the shards too and never runs in the CI.
    const asksTheMachine = (file: string) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      return /\bdetectBox\(/.test(source) && !/\bprobe: \(\) =>/.test(source);
    };
    const suites = codeFiles(join(ROOT, "server")).map((file) => relative(ROOT, file).split("\\").join("/"))
      .filter((file) => file.endsWith(".test.ts") && asksTheMachine(file));
    expect(suites).toContain("server/bot-box/self-check.linux.test.ts");
    expect(suites.filter((file) => !JOB_TESTS["bot-box"].includes(file)), "add each to JOB_TESTS[\"bot-box\"] and to BOX_SUITES in ci.yml").toEqual([]);
  });
});

describe("the database load job", () => {
  it("runs for a change under server/data/ and for every check, never for the rest of the server nor on main", () => {
    expect(JOB_PATHS["database-load"]).toEqual(["server/data/"]);
    for (const file of ["server/data/tools.ts", "server/data/a-new-asset.sql", ...JOB_TESTS["database-load"]]) {
      expect(selectCiScope([file], { reach: reachNothing }).checks, file).toContain("database-load");
    }
    for (const file of ["server/config.ts", "server/data-dir.ts", "src/App.tsx", "docs/ci.md"]) expect(selectCiScope([file]).checks, file).not.toContain("database-load");
    expect(selectCiScope([".github/workflows/ci.yml"]).checks).toContain("database-load");
    expect(ciOutputs(FULL_SCOPE, LINUX).jobs).toContain("database-load");
    // It downloads two images and four extensions: an outage of theirs must not turn main red and hold every merge.
    expect(MAIN_SCOPE.checks).not.toContain("database-load");
  });

  it("runs every test that asks for DuckDB's real extensions, but the one that starts the whole server", () => {
    const suites = codeFiles(join(ROOT, "server")).map((file) => relative(ROOT, file).split("\\").join("/"))
      .filter((file) => file.endsWith(".test.ts") && readFileSync(join(ROOT, file), "utf8").includes("DMZ_TEST_DUCKDB_EXTENSIONS"));
    expect(suites.sort()).toEqual([...JOB_TESTS["database-load"], "server/data/data.e2e.test.ts"].sort());
  });
});
