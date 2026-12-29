// What one reading of many bots keeps for the next of them must not carry one bot's skills into another: each bot is told
// what it is told alone, whatever engine, settings and project folder the others have.
import fs, { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { DATA_DIR, type AppConfig } from "../config.ts";
import type { BotRecord, Store } from "../store.ts";
import { createSkillsLibraryHost } from "./skills-library.ts";

// HOME and the data folder are this test file's own temporary ones (server/testing/setup.ts).
const ROOT = join(homedir(), "names-of-many");
const skill = (folder: string, name: string, does = `Does ${name}.`) => {
  mkdirSync(join(folder, name), { recursive: true });
  writeFileSync(join(folder, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${does}\n---\n\nSteps.\n`);
};
const project = (name: string) => {
  const at = join(ROOT, name);
  mkdirSync(join(at, ".git"), { recursive: true });
  skill(join(at, ".claude", "skills"), `${name}-claude`);
  skill(join(at, ".agents", "skills"), `${name}-agents`);
  skill(join(at, "agents", "skills"), `${name}-any`);
  // One name in both projects, saying something else in each.
  skill(join(at, ".claude", "skills"), "common", `How ${name} does it.`);
  return at;
};

const ENGINES: Record<string, { driverKind: string; environment: Record<string, string> }> = {
  one: { driverKind: "claudeAgent", environment: { DMZ_CLAUDE_INHERIT_USER_CONFIG: "1", CLAUDE_CONFIG_DIR: join(ROOT, "config-one") } },
  two: { driverKind: "claudeAgent", environment: { DMZ_CLAUDE_INHERIT_USER_CONFIG: "1", CLAUDE_CONFIG_DIR: join(ROOT, "config-two") } },
  three: { driverKind: "codex", environment: { HOME: join(ROOT, "home-three"), CODEX_HOME: join(ROOT, "codex-three") } },
};
const engineConfig = vi.fn((id: string) => ENGINES[id]);
let bots: Array<BotRecord & { expected: string[] }>, host: ReturnType<typeof createSkillsLibraryHost>;

beforeAll(() => {
  const [sales, law] = [project("sales"), project("law")];
  skill(join(ROOT, "config-one", "skills"), "of-one");
  skill(join(ROOT, "config-two", "skills"), "of-two");
  skill(join(ROOT, "codex-three", "skills"), "of-three");
  const bot = (id: string, instanceId: string, cwd: string, expected: string[]) =>
    ({ id, threadId: `t-${id}`, cwd, modelSelection: { instanceId }, expected }) as unknown as BotRecord & { expected: string[] };
  bots = [
    bot("a", "one", sales, ["of-one", "sales-claude", "sales-agents", "sales-any", "common"]),
    bot("b", "two", law, ["of-two", "law-claude", "law-agents", "law-any", "common"]),
    bot("c", "three", sales, ["of-three", "sales-agents", "sales-any", "sales-claude", "common"]),
    bot("d", "one", law, ["of-one", "law-claude", "law-agents", "law-any", "common"]),
  ];
  host = createSkillsLibraryHost({
    store: { bot: (id: string) => bots.find((one) => one.id === id), messagesFor: () => [], taskByThread: () => undefined, groupByThread: () => undefined } as unknown as Store,
    cfg: {} as AppConfig,
    appendSkillRequestCard: () => ({ requestId: "", summary: "" }),
    engineConfig,
    instanceOf: (instanceId) => ({ instanceId, driverKind: ENGINES[instanceId]!.driverKind }),
  });
});
afterAll(() => {
  if (!ROOT.startsWith(homedir()) || !DATA_DIR) throw new Error("not this test's home");
  rmSync(ROOT, { recursive: true, force: true });
});

const told = (bot: BotRecord, reading?: object) => host.listBotSkills(bot, bot.threadId, null, reading);

it("tells each bot of one reading what it is told alone, in whatever order they are read", () => {
  for (const bot of bots) expect(told(bot).map((one) => one.name).toSorted(), bot.id).toEqual(bot.expected.toSorted());
  for (const order of [bots, bots.toReversed()]) {
    const reading = {};
    for (const bot of order) expect(told(bot, reading), bot.id).toEqual(told(bot));
  }
});

it("asks the engine's settings and the disk once in a reading for what its bots share", () => {
  const spies = (["readdirSync", "openSync", "realpathSync", "lstatSync"] as const).map((name) => vi.spyOn(fs, name));
  syncBuiltinESMExports();
  engineConfig.mockClear();
  try {
    const reading = {};
    // "a" and "d" run on one engine, "a" and "c" in one project folder.
    for (const bot of bots) told(bot, reading);
    const asked = spies.flatMap((spy) => spy.mock.calls.map(([path]) => `${spy.getMockName()} ${String(path)}`)).filter((one) => one.includes(ROOT));
    expect(asked.filter((one, at) => asked.indexOf(one) !== at)).toEqual([]);
    expect(engineConfig.mock.calls.map(([id]) => id).toSorted()).toEqual(["one", "three", "two"]);
  } finally {
    for (const spy of spies) spy.mockRestore();
    syncBuiltinESMExports();
  }
});
