// The test files that still start a server in local mode (2026-12-14-26). Server mode is the fixture's default since
// step 3d, so local mode is what a file asks for by name. The list only goes down, and step 4b empties it with the mode.
//
// The list is written by this file, never by hand:
//   DMZ_FIXTURE_RATCHET_WRITE=1 pnpm exec vitest run scripts/testing/fixture-mode-ratchet.test.ts
// rewrites STILL_LOCAL to what `startsLocalServer` finds in the tracked test files, and MIXED_LOCAL to the files in server
// mode that still launch a local server, with how many (`localLaunches`); the diff is the review. MIXED_LOCAL only goes
// down too.
//
// A file starts a local server when it says `serverMode: false`, passes `--local-mode`, launches a home of its own
// (launchOwnHomeFixture), or spawns node on the server's entry (`server/index.ts`, `dist-server/index.js`, `serve`)
// with an environment that is not server mode's: no default reaches that last one. A file that starts one some other way
// (an entry in a variable, a preview script) escapes the count. A file leaves the list once it also says
// `serverMode: true`, passes `--server-mode`, calls startIdentityServer or sets `DMZ_MODE: "server"`.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const SELF = new URL(import.meta.url);

const LAUNCHER = /\b(?:launchVerificationServer|launchRestartableServer|useIndexServer|launchUi|verificationServerArgs|verificationServerEnvironment)\(/;
/** A home of its own, or `ui launch`'s flag: each says local by itself. The option counts beside a launcher. */
const LOCAL_BY_ITSELF = /\blaunchOwnHomeFixture\(|["']--local-mode["']/;
const LOCAL_OPTION = /serverMode:\s*false/;
const SPAWN = /spawn(?:Sync)?\(\s*process\.execPath\s*,\s*\[[^\]]*?(?:["'/]index\.ts["']|server\/index\.ts|dist-server\/index\.js|["']serve["'])/;
const SERVER_MODE = /serverMode:\s*true|["']--server-mode["']|\bstartIdentityServer\(|DMZ_MODE:\s*["']server["']/;

const startsOne = (source: string): boolean =>
  LOCAL_BY_ITSELF.test(source) || (LAUNCHER.test(source) && LOCAL_OPTION.test(source)) || SPAWN.test(source);

/** Whether a test file's source starts a local server, and none in server mode by name. */
export function startsLocalServer(source: string): boolean {
  return startsOne(source) && !SERVER_MODE.test(source);
}

const withoutComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** How many local servers a file that also says server mode still asks for by name. */
export function localLaunches(source: string): number {
  return startsOne(source) && SERVER_MODE.test(source) ? (withoutComments(source).match(/serverMode:\s*false|["']--local-mode["']/g) ?? []).length : 0;
}

/** The entries of `now` whose file `list` does not name, or names with a lower count. */
export function grownMixed(list: readonly string[], now: readonly string[]): string[] {
  const split = (entry: string): [string, number] => [entry.slice(0, entry.lastIndexOf(": ")), Number(entry.slice(entry.lastIndexOf(": ") + 2))];
  const allowed = new Map(list.map(split));
  return now.filter((entry) => { const [file, count] = split(entry); return count > (allowed.get(file) ?? 0); });
}

function trackedTests(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    // This file's own examples name the launchers; it starts nothing.
    .split("\0").filter((file) => /\.test\.(?:ts|tsx|mts|mjs|js)$/.test(file) && file !== "scripts/testing/fixture-mode-ratchet.test.ts");
}

function stillLocalNow(): string[] {
  return trackedTests().filter((file) => startsLocalServer(readFileSync(new URL(file, ROOT), "utf8"))).sort();
}

function mixedLocalNow(): string[] {
  return trackedTests().flatMap((file) => {
    const count = localLaunches(readFileSync(new URL(file, ROOT), "utf8"));
    return count ? [`${file}: ${count}`] : [];
  }).sort();
}

// prettier-ignore
const STILL_LOCAL: readonly string[] = [
  "companion/test/proxy.test.ts",
  "scripts/testing/dictation.e2e.test.ts",
  "scripts/testing/key-readback.e2e.test.ts",
  "scripts/testing/workspace-backup-ui.e2e.test.ts",
  "server/admin-activity.e2e.test.ts",
  "server/app-settings.e2e.test.ts",
  "server/bot-link-own.e2e.test.ts",
  "server/bot-link-servers.e2e.test.ts",
  "server/bot-link.e2e.test.ts",
  "server/bot-move-places.e2e.test.ts",
  "server/bot-visibility.e2e.test.ts",
  "server/browser-shutdown.e2e.test.ts",
  "server/bulk-delete-tasks.e2e.test.ts",
  "server/card-answerers.e2e.test.ts",
  "server/chief-shared-department-bot.e2e.test.ts",
  "server/cli-login.e2e.test.ts",
  "server/cli-service-trust.e2e.test.ts",
  "server/cli.test.ts",
  "server/desktop-computer.e2e.test.ts",
  "server/desktop-updates.e2e.test.ts",
  "server/direct-screen-settlement-api.test.ts",
  "server/email-connector.e2e.test.ts",
  "server/email-signin.test.ts",
  "server/engine-prestart-opened.e2e.test.ts",
  "server/engine-status-seed.e2e.test.ts",
  "server/group-local-vm.e2e.test.ts",
  "server/guarded-messages-api.test.ts",
  "server/headless-cli.e2e.test.ts",
  "server/headless/connect-existing-file.e2e.test.ts",
  "server/headless/login.e2e.test.ts",
  "server/host-lazy-claim.e2e.test.ts",
  "server/hosted-desktop.e2e.test.ts",
  "server/independent-threads-api.test.ts",
  "server/live-azure-access.e2e.test.ts",
  "server/mcp-sign-in-card.e2e.test.ts",
  "server/memory-capture-restart.e2e.test.ts",
  "server/openai-boat.e2e.test.ts",
  "server/org-library.e2e.test.ts",
  "server/own-home.e2e.test.ts",
  "server/paired-thread-targets-api.test.ts",
  "server/parent-port.e2e.test.ts",
  "server/people-invite.test.ts",
  "server/person-names.e2e.test.ts",
  "server/phone-claim.e2e.test.ts",
  "server/phone-shared-vm.e2e.test.ts",
  "server/phone-standalone-keys.test.ts",
  "server/phones-member-routine.e2e.test.ts",
  "server/phones.e2e.test.ts",
  "server/place-move-back.e2e.test.ts",
  "server/place-move.e2e.test.ts",
  "server/place-view.e2e.test.ts",
  "server/places-elsewhere.e2e.test.ts",
  "server/places/place-new-bot.e2e.test.ts",
  "server/places/place-servers.e2e.test.ts",
  "server/portable-hermes.e2e.test.ts",
  "server/post-to-room.test.ts",
  "server/postiz.e2e.test.ts",
  "server/proactive-routines.e2e.test.ts",
  "server/published-pages.e2e.test.ts",
  "server/remote-sessions.test.ts",
  "server/replay-tool-history.e2e.test.ts",
  "server/reply-behaviour.e2e.test.ts",
  "server/request-auth.e2e.test.ts",
  "server/routine-same-conversation.e2e.test.ts",
  "server/saved-login.e2e.test.ts",
  "server/self-help.e2e.test.ts",
  "server/self-hosted-lent-pc.e2e.test.ts",
  "server/self-hosted-speaker-labels.e2e.test.ts",
  "server/session-credentials.e2e.test.ts",
  "server/setup-import.e2e.test.ts",
  "server/shared-computers.e2e.test.ts",
  "server/shared-computers.gate.test.ts",
  "server/sign-in-code.e2e.test.ts",
  "server/skills-for-all-bots.e2e.test.ts",
  "server/surface-pins.e2e.test.ts",
  "server/tailnet-listener.e2e.test.ts",
  "server/talk-server.e2e.test.ts",
  "server/team-lifecycle.e2e.test.ts",
  "server/team-setup.e2e.test.ts",
  "server/themes.tool.e2e.test.ts",
  "server/thread-memory.e2e.test.ts",
  "server/two-places.e2e.test.ts",
  "server/usage-attribution.e2e.test.ts",
  "server/verification-fixture.e2e.test.ts",
  "server/workspace-backup-workflow.test.ts",
];

/** "file: n" of each file that runs in server mode and still launches n local servers. */
// prettier-ignore
const MIXED_LOCAL: readonly string[] = [
  "scripts/control-dmz.test.ts: 1",
  "server/bot-api-as-owner.e2e.test.ts: 1",
  "server/bot-thread-frames.e2e.test.ts: 1",
  "server/bot-usage.e2e.test.ts: 1",
  "server/browser-live-routes.test.ts: 1",
  "server/chat-followups-restart.test.ts: 1",
  "server/chat-pages.e2e.test.ts: 1",
  "server/chatgpt-plan-api.test.ts: 1",
  "server/chief-rooms.e2e.test.ts: 1",
  "server/cloud-computer-lazy.e2e.test.ts: 1",
  "server/computer-engine-removal.e2e.test.ts: 1",
  "server/config-reload.e2e.test.ts: 1",
  "server/connected-app-tools.e2e.test.ts: 1",
  "server/control-dmz.test.ts: 2",
  "server/default-bot.e2e.test.ts: 1",
  "server/delta-context.e2e.test.ts: 1",
  "server/direct-coordination.e2e.test.ts: 1",
  "server/doctor/doctor.e2e.test.ts: 4",
  "server/folder-pages.e2e.test.ts: 1",
  "server/full-access-workflows.e2e.test.ts: 1",
  "server/helper-model.e2e.test.ts: 1",
  "server/identity/authorization.e2e.test.ts: 1",
  "server/identity/routes.e2e.test.ts: 2",
  "server/identity/server-mode.e2e.test.ts: 1",
  "server/incidents.e2e.test.ts: 1",
  "server/index-11.test.ts: 1",
  "server/index-12.test.ts: 1",
  "server/index-14.test.ts: 1",
  "server/index-15.test.ts: 1",
  "server/index-2.test.ts: 1",
  "server/index-3.test.ts: 1",
  "server/index-4.test.ts: 1",
  "server/index-5.test.ts: 1",
  "server/index-7.test.ts: 1",
  "server/index-8.test.ts: 1",
  "server/index-9.test.ts: 1",
  "server/index.test.ts: 1",
  "server/live-call.e2e.test.ts: 1",
  "server/long-running-chief.e2e.test.ts: 2",
  "server/main-thread.e2e.test.ts: 2",
  "server/memory-layer.e2e.test.ts: 1",
  "server/onboarding-model-default.e2e.test.ts: 1",
  "server/parallel-threads.e2e.test.ts: 1",
  "server/presets.e2e.test.ts: 1",
  "server/recent-work.e2e.test.ts: 1",
  "server/registry-c2-start.e2e.test.ts: 1",
  "server/room-coordination.e2e.test.ts: 1",
  "server/routes/bot-memory.test.ts: 1",
  "server/routine-results.e2e.test.ts: 1",
  "server/shared-user-profile.e2e.test.ts: 1",
  "server/spend-cap-api.test.ts: 1",
  "server/testing/fixture-default.test.ts: 2",
];

const writing = process.env.DMZ_FIXTURE_RATCHET_WRITE === "1";
if (writing) {
  const rewritten = (text: string, name: string, entries: readonly string[]): string => {
    const head = `const ${name}: readonly string[] = [\n`, open = text.indexOf(head) + head.length;
    return text.slice(0, open) + entries.map((entry) => `  ${JSON.stringify(entry)},\n`).join("") + text.slice(text.indexOf("];", open));
  };
  writeFileSync(SELF, rewritten(rewritten(readFileSync(SELF, "utf8"), "STILL_LOCAL", stillLocalNow()), "MIXED_LOCAL", mixedLocalNow()));
}

describe("the test files still in local mode", () => {
  const now = stillLocalNow();
  // A writing run checks the list it just wrote.
  const list: readonly string[] = writing ? now : STILL_LOCAL;
  const listed = new Set(list);

  it("gains no file: a new server starts in server mode", () => {
    const added = now.filter((file) => !listed.has(file));
    expect(added, "start these servers with serverMode: true (or startIdentityServer)").toEqual([]);
  });

  it("keeps no file that moved to server mode or is gone", () => {
    const found = new Set(now);
    const left = list.filter((file) => !found.has(file));
    expect(left, "take these off STILL_LOCAL (DMZ_FIXTURE_RATCHET_WRITE=1 rewrites it)").toEqual([]);
  });

  it("is sorted and lists each file once, as the writer leaves it", () => {
    expect([...list]).toEqual([...listed].sort());
  });

  it("never counts server/cloud-home.test.ts, which only names the entry and leaves with 2026-12-13-06", () => {
    expect(listed.has("server/cloud-home.test.ts")).toBe(false);
  });
});

describe("what counts as starting a local server", () => {
  it("is a file that asks for local mode by name, or starts its own home", () => {
    expect(startsLocalServer(`await launchVerificationServer(env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: false });`)).toBe(true);
    expect(startsLocalServer(`useIndexServer({ serverMode: false });`)).toBe(true);
    expect(startsLocalServer(`await launchUi(["--local-mode"]);`)).toBe(true);
    expect(startsLocalServer(`await launchOwnHomeFixture();`)).toBe(true);
    expect(startsLocalServer(`const env = verificationServerEnvironment(process.env, dir, port, { serverMode: false });`)).toBe(true);
  });

  it("is not a launcher left to its default, which is server mode", () => {
    expect(startsLocalServer(`const fixture = await launchVerificationServer({});`)).toBe(false);
    expect(startsLocalServer(`useIndexServer(); await launchRestartableServer(); await launchUi([]);`)).toBe(false);
    expect(startsLocalServer(`spawn(process.execPath, ["--experimental-strip-types", CLI, "ui", "launch"])`)).toBe(false);
  });

  it("is a spawn of node on the server's entry or on serve, which no default reaches", () => {
    expect(startsLocalServer(`spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {})`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, ["--experimental-strip-types", ENTRY, "serve", "--port", "1"])`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, [join(HERE, "fake-cli.ts")])`)).toBe(false);
    expect(startsLocalServer(`spawn(process.execPath, [join(SERVER_DIR, "index.ts")], { env: { DMZ_MODE: "server" } })`)).toBe(false);
  });

  it("ends once the file also runs a server in server mode by name", () => {
    expect(startsLocalServer(`useIndexServer({ serverMode: false }); useIndexServer({ serverMode: true });`)).toBe(false);
    expect(startsLocalServer(`useIndexServer({ serverMode: false }); const server = await startIdentityServer();`)).toBe(false);
  });
});

describe("the server-mode files that keep a local block", () => {
  const now = mixedLocalNow();
  const list: readonly string[] = writing ? now : MIXED_LOCAL;

  it("gains no file and no launch: a local block only leaves", () => {
    expect(grownMixed(list, now), "start these servers with serverMode: true").toEqual([]);
  });

  it("keeps no count higher than the file has", () => {
    const found = new Set(now);
    expect(list.filter((entry) => !found.has(entry)), "take these down (DMZ_FIXTURE_RATCHET_WRITE=1 rewrites MIXED_LOCAL)").toEqual([]);
  });
});

describe("what counts as a local launch in a server-mode file", () => {
  it("is each serverMode: false of a file that also runs in server mode", () => {
    const server = `useIndexServer({ serverMode: true });`;
    expect(localLaunches(server)).toBe(0);
    expect(localLaunches(`${server}\nuseIndexServer({ serverMode: false });\nlaunchUi({ serverMode:false });`)).toBe(2);
    expect(localLaunches(`useIndexServer({ serverMode: false });`), "such a file is in STILL_LOCAL").toBe(0);
  });

  it("is none in a file that starts no server and only hands the option to a function", () => {
    expect(localLaunches(`createHost({ serverMode: true });\ncreateHost({ serverMode: false });`)).toBe(0);
  });

  it("is never one a comment mentions", () => {
    expect(localLaunches(`useIndexServer({ serverMode: true }); // not serverMode: false\n/* serverMode: false */\n// serverMode: false`)).toBe(0);
  });

  it("refuses a new file and a higher count, and lets a count fall", () => {
    const list = ["server/a.test.ts: 1", "server/b.test.ts: 2"];
    expect(grownMixed(list, ["server/a.test.ts: 1", "server/b.test.ts: 1"])).toEqual([]);
    expect(grownMixed(list, ["server/a.test.ts: 2", "server/b.test.ts: 2"])).toEqual(["server/a.test.ts: 2"]);
    expect(grownMixed(list, [...list, "server/c.test.ts: 1"])).toEqual(["server/c.test.ts: 1"]);
  });
});
