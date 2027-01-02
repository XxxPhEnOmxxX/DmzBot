import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { memberAudience, type Audience } from "../audience.ts";
import { personKey } from "../person-key.ts";
import { EngineHomes } from "./engine-homes.ts";
import { audienceHome } from "./layout.ts";

const ada = personKey({ id: "", email: "ada@example.com" }), bob = personKey({ id: "", email: "bob@example.com" });
let root = "", home = "", dataDir = "";
const audiences: Record<string, Audience> = { "t-ada": memberAudience(ada), "t-bob": memberAudience(bob), "t-room": "room:r1" };
const setup = () => ({ dataDir, serverHome: home, audienceOf: (threadId: string) => audiences[threadId] ?? "team", threads: () => [], log: () => {} });
const credentials = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: token } });
const put = (path: string, text: string, ageMs = 60_000) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const at = new Date(Date.now() - ageMs);
  utimesSync(path, at, at);
};
const claudeOf = (person: string) => join(audienceHome(dataDir, memberAudience(person)), ".claude", ".credentials.json");
const token = (path: string) => JSON.parse(readFileSync(path, "utf8")).claudeAiOauth.accessToken;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dmz-common-sign-ins-"));
  home = join(root, "home");
  dataDir = join(home, ".dmzbot");
  mkdirSync(home, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("an engine's sign-in is the installation's, in every engine home", () => {
  const serversOwn = () => join(home, ".claude", ".credentials.json");

  it("keeps each audience's engine home apart, with the server's Claude sign-in in every one, with nothing to turn on", () => {
    const homes = new EngineHomes();
    homes.start(setup());
    put(serversOwn(), credentials("common"));
    const forBob = homes.within("t-bob", () => homes.forSpawn({ HOME: home }))!;
    const forRoom = homes.within("t-room", () => homes.forSpawn({ HOME: home }))!;
    expect(forBob.home).not.toBe(forRoom.home);
    for (const homed of [forBob, forRoom]) {
      const target = join(homed.home, ".claude", ".credentials.json");
      expect(token(target)).toBe("common");
      expect(homed.shared).toContainEqual({ source: serversOwn(), target });
      expect(homed).not.toHaveProperty("personal");
    }
  });

  it("has no mode that keeps a person's sign-in apart: a start that asks for it gives the server's all the same", () => {
    const homes = new EngineHomes();
    const asked = { ...setup(), commonSignIns: false, ownAudience: () => true };
    homes.start(asked);
    put(serversOwn(), credentials("common"));
    put(claudeOf(ada), credentials("ada-old"), 120_000);
    homes.within("t-ada", () => homes.forSpawn({ HOME: home }));
    expect(token(claudeOf(ada))).toBe("common");
    expect("ownSignIns" in homes).toBe(false);
  });
});
