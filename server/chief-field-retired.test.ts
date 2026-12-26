import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { chiefLevel } from "./chief-level.ts";
import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { Store } from "./store.ts";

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
    const bot = first.createBot({ section: "Sales" });
    Object.assign(first.bot(bot.id)!, retired);
    first.patchBot(bot.id, { name: "Saved" });

    const read = new Store(selection).bot(bot.id)!;

    expect(stored(read)).toEqual([]);
    expect(chiefLevel(read)).toBe(false);
  });
});
