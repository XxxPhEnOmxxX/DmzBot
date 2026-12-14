// Whoever keeps whose a conversation is (host/conversation-person.ts) hears of each one before anyone is told of it.
import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import { Store } from "./store.ts";

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

function listening() {
  const store = new Store(() => ({ instanceId: "claude", model: "m" }));
  const order: string[] = [];
  store.threadStarted = (bot, threadId, how) => { order.push(`started ${threadId}${how.first ? " first" : ""}${how.copiedFrom ? ` from ${how.copiedFrom}` : ""}${store.bot(bot.id) ? "" : " unknown bot"}`); };
  store.onChange((change) => { if (change.type === "bot") order.push("told"); });
  return { store, order };
}

it("a bot's first one, before the bot is finished or shown", () => {
  const { store, order } = listening();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false, settle: (made) => { store.patchBot(made.id, { title: "Set up" }); } });
  expect(order[0]).toBe(`started ${bot.threadId} first`);
  expect(order.filter((line) => line.startsWith("started"))).toHaveLength(1);
});

it("one opened on a bot, after whoever opened it was recorded", () => {
  const { store, order } = listening();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  order.length = 0;
  const task = store.createTask(bot.id, "Work", false, undefined, undefined, undefined, undefined, undefined, () => { order.push("recorded"); })!;
  expect(order).toEqual(["recorded", `started ${task.threadId}`, "told"]);
});

it("a fork, after whoever forked it was recorded, and what it was copied from", () => {
  const { store, order } = listening();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  const answer = store.appendMessage(bot.threadId, { role: "bot", kind: "text", text: "First answer" });
  order.length = 0;
  const fork = store.forkTask(bot.id, bot.threadId, answer.id, undefined, () => { order.push("recorded"); })!;
  expect(order).toEqual(["recorded", `started ${fork.threadId} from ${bot.threadId}`, "told"]);
});

it("the fresh one a bot is left with when its last open one is deleted, and no other", () => {
  const { store, order } = listening();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  const second = store.createTask(bot.id, "Second")!;
  order.length = 0;
  store.deleteTask(bot.id, second.threadId);
  expect(order.filter((line) => line.startsWith("started"))).toEqual([]);
  order.length = 0;
  store.deleteTask(bot.id, bot.threadId);
  expect(order.slice(0, 2)).toEqual([`started ${store.bot(bot.id)!.threadId}`, "told"]);
});

it("the first one of a bot a reviewed team setup makes", () => {
  const { store, order } = listening();
  const chief = store.createBot({ name: "Chief" }, { seedMessages: false });
  store.patchBot(chief.id, { chiefOfStaff: true });
  order.length = 0;
  store.applyTeamSetup({ version: 1, requestId: "setup-1", botId: chief.id, threadId: chief.threadId, newTeams: [],
    operations: [{ action: "create", botId: "helper", threadId: "helper-main", fields: { name: "Helper", modelSelection: { instanceId: "claude", model: "m" } } }] } as never);
  expect(order[0]).toBe("started helper-main first");
});
