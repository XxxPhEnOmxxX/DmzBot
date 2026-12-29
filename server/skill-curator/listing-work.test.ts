// What listing a bot's skills asks of the curator's file: one read however many skills it has, and none for names alone.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { afterEach, expect, it, vi } from "vitest";

import { learnSkill } from "../testing/learned-skills.ts";
import { listSkills } from "../skills.ts";
import { archiveSkill } from "./archive.ts";

afterEach(() => { vi.restoreAllMocks(); syncBuiltinESMExports(); });

function reads(work: () => unknown): number {
  const spy = vi.spyOn(fs, "readFileSync");
  syncBuiltinESMExports();
  try {
    work();
    return spy.mock.calls.filter(([path]) => String(path).endsWith("skill-curator.json")).length;
  } finally {
    spy.mockRestore();
    syncBuiltinESMExports();
  }
}

it("reads it once for a whole listing, and not at all for the names", () => {
  const bot = `listed-${process.pid}`;
  for (const name of ["one", "two", "three", "four"]) learnSkill(bot, name);
  archiveSkill(bot, "two", 30);
  expect(reads(() => expect(listSkills(bot).filter((skill) => skill.archived).map((skill) => skill.name)).toEqual(["two"]))).toBe(1);
  expect(reads(() => expect(listSkills(bot, { names: {} })).toHaveLength(4))).toBe(0);
});
