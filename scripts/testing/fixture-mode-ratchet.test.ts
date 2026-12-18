// The test files that still start a server in local mode (2026-12-14-26, step 2). The list only goes down: a new file
// that starts a server does it with `serverMode: true` (launchVerificationServer, launchRestartableServer,
// useIndexServer) or through startIdentityServer, and a file that moved to server mode, or is gone, leaves the list.
//
// The list is written by this file, never by hand:
//   DMZ_FIXTURE_RATCHET_WRITE=1 pnpm exec vitest run scripts/testing/fixture-mode-ratchet.test.ts
// rewrites STILL_LOCAL to what `startsLocalServer` finds in the tracked test files, and MIXED_LOCAL to the files in server
// mode that still launch a local server, with how many (`localLaunches`); the diff is the review. MIXED_LOCAL only goes
// down too, and step 4b empties it. A launch that says no mode, in a file that counts as moved, escapes both lists.
//
// What counts as starting a server is the inventory's rule, by call site rather than by mention: a call of one of the
// launchers, or a spawn of node on the server's entry (`server/index.ts`, `dist-server/index.js`), on `serve` or on
// `launch`. A file that starts one some other way (an entry in a variable, a preview script) escapes the count. A file
// counts as moved once it says `serverMode: true`, calls startIdentityServer, sets `DMZ_MODE: "server"` or hands
// `"--server-mode"` to `control-dmz ui launch`, or builds the server's environment with `serverModeEnvironment(`.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const SELF = new URL(import.meta.url);

const LAUNCHER = /\b(?:launchVerificationServer|launchRestartableServer|useIndexServer|launchOwnHomeFixture|launchUi|verificationServerArgs)\(/;
const SPAWN = /spawn(?:Sync)?\(\s*process\.execPath\s*,\s*\[[^\]]*?(?:["'/]index\.ts["']|server\/index\.ts|dist-server\/index\.js|["'](?:serve|launch)["'])/;
const SERVER_MODE = /serverMode:\s*true|\bstartIdentityServer\(|DMZ_MODE:\s*["']server["']|["']--server-mode["']|\bserverModeEnvironment\(/;

const startsServer = (source: string): boolean => LAUNCHER.test(source) || SPAWN.test(source);

/** Whether a test file's source starts a server, and none of it in server mode. */
export function startsLocalServer(source: string): boolean {
  return startsServer(source) && !SERVER_MODE.test(source);
}

const withoutComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** How many local servers a file that also runs in server mode still asks for. */
export function localLaunches(source: string): number {
  return startsServer(source) && SERVER_MODE.test(source) ? (withoutComments(source).match(/serverMode:\s*false/g) ?? []).length : 0;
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
  "scripts/testing/org-library-ui.e2e.test.ts",
  "scripts/testing/workspace-backup-ui.e2e.test.ts",
  "server/app-settings.e2e.test.ts",
  "server/browser-shutdown.e2e.test.ts",
  "server/chief-shared-department-bot.e2e.test.ts",
  "server/cli-login.e2e.test.ts",
  "server/cli.test.ts",
  "server/direct-screen-settlement-api.test.ts",
  "server/email-connector.e2e.test.ts",
  "server/email-signin.test.ts",
  "server/guarded-messages-api.test.ts",
  "server/headless-cli.e2e.test.ts",
  "server/headless/connect-existing-file.e2e.test.ts",
  "server/headless/login.e2e.test.ts",
  "server/independent-threads-api.test.ts",
  "server/live-azure-access.e2e.test.ts",
  "server/org-library.e2e.test.ts",
  "server/paired-thread-targets-api.test.ts",
  "server/parent-port.e2e.test.ts",
  "server/people-invite.test.ts",
  "server/person-names.e2e.test.ts",
  "server/phone-claim.e2e.test.ts",
  "server/phone-standalone-keys.test.ts",
  "server/phones-member-routine.e2e.test.ts",
  "server/phones.e2e.test.ts",
  "server/post-to-room.test.ts",
  "server/published-pages.e2e.test.ts",
  "server/remote-sessions.test.ts",
  "server/saved-login.e2e.test.ts",
  "server/self-hosted-speaker-labels.e2e.test.ts",
  "server/sign-in-code.e2e.test.ts",
  "server/tailnet-listener.e2e.test.ts",
  "server/talk-server.e2e.test.ts",
];

/** "file: n" of each file that runs in server mode and still launches n local servers. */
// prettier-ignore
const MIXED_LOCAL: readonly string[] = [
  "server/bot-api-as-owner.e2e.test.ts: 1",
  "server/chat-pages.e2e.test.ts: 1",
  "server/chatgpt-plan-api.test.ts: 1",
  "server/control-dmz.test.ts: 1",
  "server/direct-coordination.e2e.test.ts: 1",
  "server/folder-pages.e2e.test.ts: 1",
  "server/helper-model.e2e.test.ts: 1",
  "server/index-11.test.ts: 1",
  "server/index-14.test.ts: 1",
  "server/index-7.test.ts: 1",
  "server/index-9.test.ts: 1",
  "server/live-call.e2e.test.ts: 1",
  "server/onboarding-model-default.e2e.test.ts: 1",
  "server/parallel-threads.e2e.test.ts: 1",
  "server/presets.e2e.test.ts: 1",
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
  it("is a launcher's call, not its import or a mention of the entry", () => {
    expect(startsLocalServer(`const fixture = await launchVerificationServer({});`)).toBe(true);
    expect(startsLocalServer(`useIndexServer();`)).toBe(true);
    expect(startsLocalServer(`import { launchVerificationServer } from "../scripts/control-dmz.ts";`)).toBe(false);
    expect(startsLocalServer(`// as server/index.ts does\nconst INDEX = readFileSync("server/index.ts");`)).toBe(false);
  });

  it("is a spawn of node on the server's entry, on serve or on launch", () => {
    expect(startsLocalServer(`spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {})`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, ["--experimental-strip-types", ENTRY, "serve", "--port", "1"])`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, ["--experimental-strip-types", CLI, "ui", "launch"])`)).toBe(true);
    expect(startsLocalServer(`spawn(process.execPath, [join(HERE, "fake-cli.ts")])`)).toBe(false);
  });

  it("ends once the file runs its server in server mode", () => {
    expect(startsLocalServer(`await launchVerificationServer(env, undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });`)).toBe(false);
    expect(startsLocalServer(`const server = await startIdentityServer();`)).toBe(false);
    expect(startsLocalServer(`spawn(process.execPath, [join(SERVER_DIR, "index.ts")], { env: { DMZ_MODE: "server" } })`)).toBe(false);
    expect(startsLocalServer(`spawn(process.execPath, ["--experimental-strip-types", CLI, "ui", "launch", "--server-mode"])`)).toBe(false);
    expect(startsLocalServer(`await launchUi(["--entry", "settings", "--server-mode"]);`)).toBe(false);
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
