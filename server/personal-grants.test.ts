import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { personKeyOf } from "./person-key.ts";
import { PeopleConnections } from "./team-connections.ts";

const ADA = personKeyOf("ada"), BEN = personKeyOf("ben"), CARLA = personKeyOf("carla");

function setup(dataDir = mkdtempSync(join(tmpdir(), "dmz-grants-"))) {
  return { dataDir, people: new PeopleConnections({ dataDir, clients: () => undefined, isOwnerLive: () => true }) };
}

describe("which bots a person's connections serve", () => {
  it("serves her own bots unasked, and another person's only once she allows that bot", () => {
    const { people } = setup();
    expect(people.allows(ADA, "mine", ADA)).toBe(true);
    expect(people.allows(ADA, "bens", BEN)).toBe(false);
    expect(people.allows(ADA, "nobodys", null)).toBe(false);
    people.setBot(ADA, "bens", BEN, true);
    expect(people.allows(ADA, "bens", BEN)).toBe(true);
    expect(people.allows(CARLA, "bens", BEN), "her release is hers alone").toBe(false);
  });

  it("lets her take even her own bot away, and keeps it after a restart", () => {
    const { people, dataDir } = setup();
    people.setBot(ADA, "mine", ADA, false);
    expect(people.allows(ADA, "mine", ADA)).toBe(false);
    expect(setup(dataDir).people.allows(ADA, "mine", ADA)).toBe(false);
    expect(statSync(join(dataDir, "people-connections", "grants.json")).mode & 0o777).toBe(0o600);
  });

  it("asks her again once the bot has another owner, who configures it", () => {
    const { people } = setup();
    people.setBot(ADA, "bens", BEN, true);
    expect(people.allows(ADA, "bens", CARLA)).toBe(false);
  });

  it("serves no bot while the record can't be read: what she took away may be in it", () => {
    const { people, dataDir } = setup();
    people.setBot(ADA, "mine", ADA, false);
    writeFileSync(join(dataDir, "people-connections", "grants.json"), "{broken");
    expect(people.allows(ADA, "mine", ADA)).toBe(false);
    expect(() => people.setBot(ADA, "mine", ADA, true)).toThrow(/grants\.json/);
  });

  it("forgets them with everything else of hers", async () => {
    const { people } = setup();
    people.setBot(ADA, "bens", BEN, true);
    people.setBot(CARLA, "bens", BEN, true);
    await people.forgetPerson(ADA);
    expect(people.allows(ADA, "bens", BEN)).toBe(false);
    expect(people.allows(CARLA, "bens", BEN)).toBe(true);
  });
});

describe("what another sign-in of hers keeps here (github/<person>/)", () => {
  it("is counted as hers to take away, and goes with everything else, nobody else's with it", async () => {
    const { people, dataDir } = setup();
    for (const person of [ADA, CARLA]) {
      mkdirSync(join(dataDir, "people-connections", "github", person), { recursive: true });
      writeFileSync(join(dataDir, "people-connections", "github", person, "token.json"), "{}");
    }
    expect(people.held().sort()).toEqual([ADA, CARLA].sort());
    await people.forgetPerson(ADA);
    expect(existsSync(join(dataDir, "people-connections", "github", ADA))).toBe(false);
    expect(existsSync(join(dataDir, "people-connections", "github", CARLA, "token.json"))).toBe(true);
    expect(people.held()).toEqual([CARLA]);
  });

  it("is never a path out of its folder", async () => {
    const { people, dataDir } = setup();
    mkdirSync(join(dataDir, "people-connections", "github"), { recursive: true });
    await people.forgetPerson("..");
    expect(existsSync(join(dataDir, "people-connections", "github"))).toBe(true);
  });
});
