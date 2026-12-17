// Which chat a run of an automation may report into (2026-12-17-39), with the real destinations and the real app trigger
// manager: its author's, never the bot owner's, and nobody's without an author.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { AppTriggerBroker } from "../app-trigger-broker.ts";
import { AppTriggerManager } from "../app-triggers.ts";
import { createAutomationDestinations } from "../automation-destinations.ts";
import { CLOUD_NOBODY_KEY } from "../cloud-sharing.ts";
import type { Routine } from "../routines.ts";
import { routineHome } from "../routine-home.ts";
import type { TaskRecord } from "../store.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import { createAutomationPerson, createRunAudience } from "./automation-person.ts";

const OWNER = `p_${"o".repeat(22)}`, BIA = `p_${"b".repeat(22)}`;
const folder = mkdtempSync(join(tmpdir(), "dmz-automation-person-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const personOf = createAutomationPerson((botId) => (botId === "dmz" ? OWNER : undefined));

/** A bot of the owner's with these chats, each private to a person. */
function destinations(item: (id: string) => { createdBy?: string } | undefined = () => undefined) {
  const tasks: TaskRecord[] = [], of = new Map<string, string>();
  const chat = (title: string, person: string, askedAt?: number) => {
    const task = { threadId: `t${tasks.length + 1}`, title, ...(askedAt ? { askedAt } : {}) } as TaskRecord;
    tasks.push(task);
    of.set(task.threadId, person);
    return task.threadId;
  };
  const main = chat("Main", OWNER, 1);
  const built = createAutomationDestinations({
    store: {
      bot: () => ({ id: "bot" }) as never, messagesFor: () => [],
      taskByThread: (_bot, id) => tasks.find((task) => task.threadId === id),
      createTask: (...args: unknown[]) => {
        const id = chat(args[1] as string, OWNER), task = tasks.find((one) => one.threadId === id)!;
        (args[8] as ((created: TaskRecord) => void) | undefined)?.(task);
        return task;
      },
    },
    mainThread: () => main,
    ownersChat: (botId, threadId, one) => of.get(threadId) === (one ? personOf(botId, one) : OWNER),
    homes: { home: personOf, opened: (threadId, person) => of.set(threadId, person) },
    item, runs: () => [],
  });
  return { built, of, chat, main };
}

const routine = (over: Partial<Routine>) => ({ id: "r", botId: "bot", name: "Digest", createdBy: BIA, ...over }) as Routine;

describe("whose chat an automation's run is", () => {
  it("is its author's, a person's own DmzBot's theirs, and nobody's without an author", () => {
    expect(personOf("bot", { createdBy: BIA })).toBe(BIA);
    expect(personOf("dmz", {})).toBe(OWNER);
    expect(personOf("bot", {})).toBe(CLOUD_NOBODY_KEY);
    expect(personOf("bot", { createdBy: "bia@example.test" })).toBe(CLOUD_NOBODY_KEY);
  });

  it("leaves the owner's results chat to the owner, and opens the author's", () => {
    const { built, of, chat, main } = destinations();
    const theirs = chat("Digest · Results", OWNER, 5);
    const to = built.routine(routine({ resultsThreadId: theirs }), false)!;
    expect([theirs, main]).not.toContain(to.threadId);
    expect(of.get(to.threadId)).toBe(BIA);
    expect(of.get(theirs)).toBe(OWNER);
  });

  it("opens nobody's chat for one without an author, never the owner's", () => {
    const { built, of, main } = destinations();
    const to = built.routine(routine({ createdBy: undefined }), false)!;
    expect(to.threadId).not.toBe(main);
    expect(of.get(to.threadId)).toBe(CLOUD_NOBODY_KEY);
  });

  it("gives an app event and a posted message the author's chat", () => {
    const { built, of, main } = destinations(() => ({ createdBy: BIA }));
    expect(of.get(built.event({ webhookId: "a", webhookName: "Mail", botId: "bot", eventSource: "app" })!)).toBe(BIA);
    expect(of.get(built.postThread({ botId: "bot", resultsThreadId: main, createdBy: BIA }, false)!)).toBe(BIA);
    expect(built.canChooseEventThread("bot", main, BIA)).toBe(false);
  });

  it("does not let an app trigger's event go to a chat of someone who is not its author", async () => {
    const { built, of, chat, main } = destinations((id) => authority.item(id));
    const runs: { webhookId: string; webhookName: string; botId: string; resultsThreadId?: string }[] = [];
    let served = false;
    const broker = {
      triggerTypes: async () => ({}),
      triggerType: async () => ({ slug: "SLACK_CHANNEL_MESSAGE_RECEIVED", toolkit: "slack", name: "Message", description: "", config: {}, payload: {} }),
      create: async () => ({ triggerId: "remote" }), setEnabled: async () => {}, remove: async () => {}, testEvent: async () => {},
      inventory: async () => ({ triggers: [], unbound: [], limits: { plan: "desktop", eventsPerDay: 100 }, usage: { eventsToday: 0 } }),
      poll: async () => (served ? { events: [], cursor: 1 } : (served = true, { cursor: 1, events: [{ seq: 1, id: "e1", triggerId: "remote", kind: "trigger", receivedAt: 1, event: { data: { text: "hi" } } }] })),
    } as unknown as AppTriggerBroker;
    const authority = createAutomationAuthority({ people: { permissionsOf: () => new Set(["webhooks.create" as const]) } });
    const manager = new AppTriggerManager({
      file: join(folder, "triggers.json"), broker, authority, service: () => ({ available: true }),
      connectedApps: async () => ({ slack: { connected: true, accounts: [{ id: "account", status: "ACTIVE" }] } }),
      botState: () => "ready", canChooseEventThread: built.canChooseEventThread,
      runs: { enqueue: (input) => { runs.push(input); return { id: "run" }; }, merge: () => null, receipt: () => null, pending: () => 0, cancelQueued: () => {} },
    });
    const made = await manager.create({ botId: "bot", name: "Watch", prompt: "p", app: "slack", event: "SLACK_CHANNEL_MESSAGE_RECEIVED" }, { person: BIA });
    const mine = chat("Mine", BIA, 1);
    await expect(manager.update(made.id, { preferredThreadId: main }, {}, { person: BIA })).rejects.toThrow();
    await manager.update(made.id, { preferredThreadId: mine }, {}, { person: BIA });
    await manager.pollOnce();
    expect(manager.attempts()).toMatchObject([{ outcome: "started" }]);
    expect(runs.map((run) => run.resultsThreadId)).toEqual([mine]);
    // Without a chat chosen, the run's own chat is the author's.
    expect(of.get(built.event({ ...runs[0]!, resultsThreadId: undefined, eventSource: "app" } as never)!)).toBe(BIA);
  });

  it("keeps a routine where it lives when its author answers in the results chat opened for them", () => {
    const place = { botId: "bot", name: "Digest", resultsThreadId: "x" };
    const deps = { privateTo: () => BIA, task: () => ({ title: "Digest · Results", askedAt: 5 }) };
    expect(routineHome(place, { ...deps, ownersChat: () => false })).toBeNull();
    expect(routineHome(place, { ...deps, ownersChat: () => true })).toBe(BIA);
    expect(routineHome(place, deps)).toBe(BIA);
  });
});

describe("whose a run's notices are", () => {
  const item = (createdBy?: string) => ({ createdBy });
  const items: Record<string, { createdBy?: string }> = { routine: item(BIA), hook: item(BIA), trigger: item(BIA), owners: item(OWNER), authorless: item(), private: item(OWNER) };
  const audience = createRunAudience({
    perPerson: true, home: (id) => (id === "private" ? BIA : null), item: (id) => items[id],
    runPerson: personOf, ownerOf: (botId) => (botId === "shared" || botId === "dmz" ? OWNER : null),
    askedPerson: (_botId, threadId) => (threadId === "bias" ? BIA : OWNER),
  });
  const run = (routineId: string, botId = "shared") => ({ routineId, botId });

  it("is someone else's for a routine, a webhook and an app trigger of another person, on an owned bot or a team one", () => {
    for (const id of ["routine", "hook", "trigger"]) {
      expect(audience.another(run(id))).toBe(BIA);
      expect(audience.another(run(id, "team"))).toBe(BIA);
    }
    expect(audience.another(run("private"))).toBe(BIA);
  });

  it("is not for the owner's own, one with no author, one of their own DmzBot, or one that is gone", () => {
    expect(audience.another(run("owners"))).toBeNull();
    expect(audience.another(run("authorless"))).toBeNull();
    expect(audience.another(run("routine", "dmz"))).toBeNull();
    expect(audience.another(run("gone"))).toBeNull();
  });

  it("keeps a push from whoever the conversation would give it to, when that is not its author", () => {
    expect(audience.keptFromOwner(run("hook"), "shared", "main")).toBe(true);
    expect(audience.keptFromOwner(run("hook"), "shared", "bias")).toBe(false);
    expect(audience.keptFromOwner(run("owners"), "shared", "main")).toBe(false);
  });
});
