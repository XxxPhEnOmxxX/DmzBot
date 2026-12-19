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
const SERVER_MODE = /serverMode:\s*true|["']--server-mode["']|\bstartIdentityServer\(|DMZ_MODE:\s*["']server["']|\bserverModeEnvironment\(/;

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

/** A test or describe whose title says "local mode": it proves (or names) a mode the server no longer has. The ratchet that
 * first looked only at launchers let these through; the title is what a reader sees, so it is what is counted. */
const LOCAL_TITLE = /\b(?:describe|it|test)(?:\.\w+)*(?:\.each\([^)]*\))?\(\s*[`"'][^`"'\n]*\blocal mode\b/gi;
export function localTitles(source: string): number {
  return (withoutComments(source).match(LOCAL_TITLE) ?? []).length;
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

function localTitlesNow(): string[] {
  return trackedTests().flatMap((file) => {
    const count = localTitles(readFileSync(new URL(file, ROOT), "utf8"));
    return count ? [`${file}: ${count}`] : [];
  }).sort();
}

// prettier-ignore
const STILL_LOCAL: readonly string[] = [
  "server/control-dmz.test.ts",
];

/** "file: n" of each file that runs in server mode and still launches n local servers. */
// prettier-ignore
const MIXED_LOCAL: readonly string[] = [
];

/** "file: n" of each test file with n tests or describes titled "local mode". Only goes down; 4b.7 empties it. */
// prettier-ignore
const LOCAL_TITLES: readonly string[] = [
  "scripts/testing/route-permission-ratchet.test.ts: 2",
  "server/bot-access.test.ts: 1",
  "server/bot-box/box.test.ts: 1",
  "server/bot-box/broker-fixed-blocks.test.ts: 1",
  "server/bot-box/credential-ratchet.test.ts: 1",
  "server/bot-box/egress-gate.test.ts: 1",
  "server/bot-box/sign-in-masks.test.ts: 1",
  "server/browser/backends.test.ts: 1",
  "server/browser/egress/policy.test.ts: 1",
  "server/host/automation-authority.test.ts: 1",
  "server/host/chief-notices-dmzbot.test.ts: 2",
  "server/host/cloud-team-host.test.ts: 1",
  "server/host/internal-turn-gate.test.ts: 1",
  "server/host/mcp-url-checks.test.ts: 1",
  "server/host/member-uploads.test.ts: 1",
  "server/host/person-github-host.test.ts: 1",
  "server/host/prestart-person.test.ts: 1",
  "server/host/run-owner.test.ts: 1",
  "server/host/server-connections.test.ts: 1",
  "server/host/session-bearer.test.ts: 1",
  "server/host/team-private.test.ts: 1",
  "server/host/visibility-host.test.ts: 1",
  "server/identity/server-mode.test.ts: 2",
  "server/identity/trust-fields.test.ts: 1",
  "server/identity/workspace-requester.test.ts: 1",
  "server/mcp-http.test.ts: 1",
  "server/request-auth.test.ts: 1",
  "server/routes/bot-access.test.ts: 1",
  "server/routes/bot-patch.test.ts: 1",
  "server/routes/bots-create.test.ts: 1",
  "server/routes/teams.test.ts: 1",
  "server/safe-fetch-put.test.ts: 1",
  "server/safe-fetch.test.ts: 1",
  "server/thread-pages.e2e.test.ts: 1",
  "server/vps-routing.test.ts: 1",
  "src/components/AdminOnly.dom.test.ts: 1",
  "src/components/ApprovalModeSelector.server.dom.test.ts: 1",
  "src/components/SignInRequestCard.test.ts: 1",
  "src/components/pairing-shortcuts.server.dom.test.ts: 6",
  "src/components/settings/settings-permissions.test.ts: 3",
  "src/identity/identity-events.dom.test.ts: 2",
  "src/identity/identity-root.dom.test.ts: 1",
  "src/lib/bot-duplicate.test.ts: 1",
  "src/lib/use-permission.dom.test.ts: 1",
  "src/state/per-person.test.ts: 2",
];

const writing = process.env.DMZ_FIXTURE_RATCHET_WRITE === "1";
if (writing) {
  const rewritten = (text: string, name: string, entries: readonly string[]): string => {
    const head = `const ${name}: readonly string[] = [\n`, open = text.indexOf(head) + head.length;
    return text.slice(0, open) + entries.map((entry) => `  ${JSON.stringify(entry)},\n`).join("") + text.slice(text.indexOf("];", open));
  };
  writeFileSync(SELF, rewritten(rewritten(rewritten(readFileSync(SELF, "utf8"), "STILL_LOCAL", stillLocalNow()), "MIXED_LOCAL", mixedLocalNow()), "LOCAL_TITLES", localTitlesNow()));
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

describe("the tests titled local mode", () => {
  it("gain none: a test of a mode the server has no more is not written", () => {
    expect(grownMixed(writing ? localTitlesNow() : LOCAL_TITLES, localTitlesNow()), "title the new test for what the server does, or delete it with its proofs").toEqual([]);
  });

  it("counts a describe or an it whose title says local mode, and no other mention", () => {
    expect(localTitles(`describe("in local mode", () => { it("a local model", () => {}); it.each([1])("local mode: x", () => {}); });`)).toBe(2);
    expect(localTitles(`// it("local mode", () => {})\nit("keeps a local model", () => {});`)).toBe(0);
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
