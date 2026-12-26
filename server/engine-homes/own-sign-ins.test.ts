import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { audienceMember, memberAudience, type Audience } from "../audience.ts";
import { planBox } from "../bot-box/plan.ts";
import { personKey } from "../person-key.ts";
import { EngineHomes } from "./engine-homes.ts";
import { audienceHome } from "./layout.ts";

const ADA = "ada@example.com";
const ada = personKey({ id: "", email: ADA }), bob = personKey({ id: "", email: "bob@example.com" }), carol = personKey({ id: "", email: "carol@example.com" });
let root = "", home = "", dataDir = "";
/** `t-shared`: Carol's chat she shared with someone, which is nobody's own. */
const audiences: Record<string, Audience> = { "t-ada": memberAudience(ada), "t-bob": memberAudience(bob), "t-room": "room:r1", "t-main": "team", "t-shared": memberAudience(carol) };
const setup = () => ({ dataDir, serverHome: home, audienceOf: (threadId: string) => audiences[threadId] ?? "team", threads: () => [], log: () => {},
  ownAudience: (audience: Audience) => audienceMember(audience) !== null && audience !== memberAudience(carol) });
const credentials = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: token } });
const put = (path: string, text: string, ageMs = 60_000) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const at = new Date(Date.now() - ageMs);
  utimesSync(path, at, at);
};
const own = (person: string) => join(audienceHome(dataDir, memberAudience(person)), ".claude", ".credentials.json");
const token = (path: string) => JSON.parse(readFileSync(path, "utf8")).claudeAiOauth.accessToken;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dmz-own-sign-ins-"));
  home = join(root, "home");
  dataDir = join(home, ".dmzbot");
  mkdirSync(home, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("a Claude subscription sign-in on a Team Cloud is each person's own", () => {
  it("is never copied or bound into another member's home or box, nor kept in a shared chat's home", () => {
    const homes = new EngineHomes();
    homes.start(setup());
    put(own(ada), credentials("ada-own"));
    put(join(audienceHome(dataDir, "room:r1"), ".claude", ".credentials.json"), credentials("stale-copy"));
    const forBob = homes.within("t-bob", () => homes.forSpawn({ HOME: home, PATH: "/usr/bin" }))!;
    expect(existsSync(own(bob))).toBe(false);
    expect(forBob.shared.some((file) => file.source.endsWith(".credentials.json") || file.target.endsWith(".credentials.json"))).toBe(false);
    if (process.platform !== "win32") {
      const plan = planBox({ dataDir, home, codeRoots: [], engineRoots: [], bridges: [] }, { command: "/bin/sh", args: [], cwd: join(dataDir, "workspaces", "bot-a"), env: forBob.env, home: forBob.home, shared: forBob.shared });
      const sources = plan.mounts.map((mount) => ("source" in mount ? String(mount.source) : ""));
      expect(sources.some((source) => source.includes(".credentials.json") || source.startsWith(audienceHome(dataDir, memberAudience(ada))))).toBe(false);
    }
    homes.within("t-room", () => homes.forSpawn({ HOME: home }));
    expect(existsSync(join(audienceHome(dataDir, "room:r1"), ".claude", ".credentials.json"))).toBe(false);
    // Ada's own spawn keeps hers where her engine looks.
    homes.within("t-ada", () => homes.forSpawn({ HOME: home }));
    expect(token(own(ada))).toBe("ada-own");
  });

  it("is signed in to in the home a member's own chats run in", () => {
    const homes = new EngineHomes();
    homes.start(setup());
    const session = { id: "s1", email: "Ada@Example.com" };
    expect(homes.forPerson({ HOME: home }, personKey(session))!.home).toBe(homes.within("t-ada", () => homes.forSpawn({ HOME: home }))!.home);
  });

});

describe("a server whose provider sign-in is common to everyone (server mode)", () => {
  const server = () => ({ ...setup(), commonSignIns: true });
  const serversOwn = () => join(home, ".claude", ".credentials.json");

  it("keeps each audience's engine home apart, with the server's Claude sign-in in every one", () => {
    const homes = new EngineHomes();
    homes.start(server());
    put(serversOwn(), credentials("common"));
    const forBob = homes.within("t-bob", () => homes.forSpawn({ HOME: home }))!;
    const forRoom = homes.within("t-room", () => homes.forSpawn({ HOME: home }))!;
    expect(forBob.home).not.toBe(forRoom.home);
    for (const homed of [forBob, forRoom]) {
      const target = join(homed.home, ".claude", ".credentials.json");
      expect(token(target)).toBe("common");
      expect(homed.shared).toContainEqual({ source: serversOwn(), target });
      expect(homed.personal).toEqual([]);
    }
  });

  it("says whose sign-ins the homes hold: each person's on a team, nobody's own on a server or with no homes", () => {
    const homes = new EngineHomes();
    expect(homes.ownSignIns()).toBe(false);
    homes.start(setup());
    expect(homes.ownSignIns()).toBe(true);
    homes.start(server());
    expect([homes.active(), homes.ownSignIns()]).toEqual([true, false]);
  });
});
