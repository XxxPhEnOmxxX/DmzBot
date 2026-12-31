// What switching the curator on would archive at once, told without touching anything (2026-12-27-92).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { listSkills } from "../skills.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { learnSkill } from "../testing/learned-skills.ts";
import { appendUsage, flushUsageLedger } from "../usage-ledger.ts";
import { createSkillCurator } from "./host.ts";
import { readCuration, restartCount } from "./state.ts";

const DAY = 86_400_000, START = Date.UTC(2026, 0, 10, 12);
const dataDir = mkdtempSync(join(tmpdir(), "dmz-curator-preview-"));
afterEach(async () => { await removeTempDir(dataDir); });

it("names what the first pass would archive on aged data, writes nothing, and the pass then does just that", async () => {
  const bot = `preview-${process.pid}`;
  for (const name of ["old", "recent", "unseen"]) learnSkill(bot, name);
  restartCount(bot, "old", START); restartCount(bot, "recent", START + 30 * DAY);
  for (let day = 1; day <= 40; day++) void appendUsage(dataDir, { at: new Date(START + day * DAY).toISOString(), turn: true, botId: bot, botName: bot, threadId: "t", instanceId: "i", driverKind: "claudeAgent", model: "m", input: 1, output: 1, costUsd: null, trigger: { kind: "user" } });
  await flushUsageLedger(dataDir);
  const curator = createSkillCurator({ dataDir, bots: () => [bot], busy: () => false, enabled: () => false, citations: () => [], lists: () => true, now: () => START + 41 * DAY });

  const before = readCuration(bot);
  expect(await curator.preview()).toEqual([{ botId: bot, name: "old", workDays: 40 }]);
  expect(readCuration(bot)).toEqual(before);
  expect(listSkills(bot).filter((skill) => skill.archived)).toEqual([]);

  const on = createSkillCurator({ dataDir, bots: () => [bot], busy: () => false, enabled: () => true, citations: () => [], lists: () => true, now: () => START + 41 * DAY });
  await on.sweep();
  expect(listSkills(bot).filter((skill) => skill.archived).map((skill) => skill.name)).toEqual(["old"]);
});
