import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { teamPowers } from "./team-powers.ts";
import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { Store } from "./store.ts";
import { readRegistry } from "./testing/registry.ts";

const selection = (): ModelSelection => ({ instanceId: "claude", model: "claude-sonnet-5" });
// What an older server saved on a bot; the fields are gone from the record's type.
const retired = { chiefOfStaff: true, managedSections: ["Sales"] };
const stored = (bot: object) => Object.keys(bot).filter((key) => key in retired);

describe("the department Chief's fields", () => {
  beforeEach(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("are discarded when a saved bot is read, and are not written again", () => {
    const first = new Store(selection);
    const bot = first.createBot({});
    Object.assign(first.bot(bot.id)!, retired);
    first.patchBot(bot.id, { name: "Saved" });

    const read = new Store(selection).bot(bot.id)!;

    expect(stored(read)).toEqual([]);
    expect(teamPowers(read)).toBe(false);
  });
});

describe("the department of a bot or a room", () => {
  beforeEach(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("is discarded when saved ones are read, so it is neither sent nor written again", () => {
    const first = new Store(selection);
    const bot = first.createBot({});
    const room = first.createGroup("Sales", [bot.id], false, { bulletin: "Ours." });
    Object.assign(first.bot(bot.id)!, { section: "Sales" });
    Object.assign(first.group(room.id)!, { section: "Sales" });
    first.patchBot(bot.id, { name: "Saved" });
    first.patchGroup(room.id, { name: "Saved room" });
    expect(readRegistry(DATA_DIR).bots[0]).toHaveProperty("section", "Sales");

    const read = new Store(selection);

    expect(read.bot(bot.id)).not.toHaveProperty("section");
    expect(read.group(room.id)).not.toHaveProperty("section");
    expect(JSON.stringify(readRegistry(DATA_DIR))).not.toContain('"section"');
  });

  it("shows the current default notice on a room that still holds the one naming departments, and no other", () => {
    const first = new Store(selection);
    const bot = first.createBot({});
    const old = "Default all-team coordination group. Use threads here to coordinate across departments and keep everyone aligned.";
    const untouched = first.createGroup("Everyone", [bot.id], false, { bulletin: old });
    const edited = first.createGroup("Mine", [bot.id], false, { bulletin: `${old} And mind the deadline.` });

    const read = new Store(selection);

    expect(read.group(untouched.id)?.bulletin).toBe("Default all-team coordination group. Use threads here to coordinate and keep everyone aligned.");
    expect(read.group(edited.id)?.bulletin).toBe(`${old} And mind the deadline.`);
  });
});
