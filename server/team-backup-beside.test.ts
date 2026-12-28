import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";

const DATA = vi.hoisted(() => ({ dir: "" }));
vi.hoisted(() => { DATA.dir = `${process.env.TMPDIR ?? "/tmp"}/dmz-beside-${process.pid}`; process.env.DMZ_DATA_DIR = DATA.dir; });
import { createBotHolds } from "./host/bot-holds.ts";
import { createLimitsBeside } from "./team-backup-beside.ts";
import { disabledNativeSkillNames, setNativeSkillEnabled } from "./native-skill-choices.ts";
import { librarySkillOptOuts, setLibrarySkillOptOut } from "./skill-library.ts";
import type { UsageCapsConfig } from "./usage-caps.ts";

const pauses = mkdtempSync(join(tmpdir(), "dmz-beside-pauses-"));
afterAll(() => { for (const dir of [pauses, DATA.dir]) rmSync(dir, { recursive: true, force: true }); });

let caps: UsageCapsConfig | undefined;
const units = new Map([["sales", { parentId: null, name: "Sales" }]]);
const holds = createBotHolds({ dataDir: pauses, bots: () => [{ id: "ada", name: "Ada", unitId: "sales" }], units: () => units, line: (_language, key) => key, changed: () => {} });
const beside = createLimitsBeside({ holds, caps: () => caps, saveCaps: (next) => { caps = next; } });

it("reads a bot paused with its group as paused, and one with nothing off as only that", () => {
  expect(beside(true).read("ada")).toEqual({ paused: false });
  holds.set("unit", "sales", true);
  expect(beside(true).read("ada")).toEqual({ paused: true });
  holds.set("unit", "sales", false);
});

it("carries the skills off and the cap to another bot, beside the caps already there", () => {
  caps = { stops: "everything", server: { dailyUsd: 90 }, bots: { ada: { dailyUsd: 3, monthlyUsd: 0 } } };
  setLibrarySkillOptOut("ada", "quotes", true);
  setNativeSkillEnabled("ada", "deploy", false);
  const kept = beside(true).read("ada");
  expect(kept).toEqual({ paused: false, skillsOff: { library: ["quotes"], engine: ["deploy"], imported: [] }, usageCap: { dailyUsd: 3 } });
  beside(true).write("copy", kept);
  expect([[...librarySkillOptOuts("copy")], disabledNativeSkillNames("copy"), holds.held("copy")]).toEqual([["quotes"], ["deploy"], false]);
  expect(caps).toEqual({ stops: "everything", server: { dailyUsd: 90 }, bots: { ada: { dailyUsd: 3, monthlyUsd: 0 }, copy: { dailyUsd: 3 } } });

  beside(true).forget("copy");
  expect(Object.keys(caps!.bots!)).toEqual(["ada"]);
});

it("keeps a cap from who may not see it, and brings back paused what a file is silent about", () => {
  expect(beside(false).read("ada")).toMatchObject({ paused: true, capHidden: true });
  expect(beside(false).read("ada")).not.toHaveProperty("usageCap");
  beside(true).write("silent", {});
  expect(holds.held("silent")).toBe(true);
});
