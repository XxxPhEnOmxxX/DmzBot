import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import type { Notification } from "../../shared/notification.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import type { EmailHeader } from "../connected-reads.ts";
import { ensureDefaultBot } from "../default-bot.ts";
import { closeMessageDb } from "../message-db.ts";
import { RoutineManager } from "../routines.ts";
import { Store, type BotRecord } from "../store.ts";
import { createProactive, WATCH_NAME } from "./proactive.ts";
import { proactiveOwner } from "./proactive-owner.ts";

// DmzBot owns the proactive side: the "Keep an eye on my day" routine, the brief and the add-a-key suggestion. Each
// `start()` reads the store, the routines and the proactive files from disk, as the server does when it starts.
const selection = () => ({ instanceId: "claude", model: "claude-sonnet-5" });
const ada: EmailHeader = { id: "m1", threadId: "t1", at: 0, from: "Ada <ada@x.test>", subject: "Q3 numbers", preview: "Can you send them?" };

function start() {
  const store = new Store(selection);
  const notified: Notification[] = [];
  const reads: string[] = [];
  let routines: RoutineManager | null = null;
  const proactive = createProactive({
    store, cfg: {} as AppConfig, dataDir: DATA_DIR, routines: () => routines,
    composio: {
      configured: () => true,
      connectedServices: async () => ({ gmail: { connected: true }, googlecalendar: { connected: true } }),
      relayMcp: async (_cfg: AppConfig, payload: never) => {
        const frame = payload as { method: string; params?: { arguments?: { tools?: Array<{ tool_slug: string }> } } };
        if (frame.method === "tools/call") reads.push(frame.params!.arguments!.tools![0]!.tool_slug);
        return { status: 200, bytes: new TextEncoder().encode("{}"), transportSessionId: "s" };
      },
    },
    registry: { get: () => ({ driverKind: "claudeAgent", adapter: {} as never }) },
    mainThread: (botId) => store.bot(botId)?.threadId, threadBusy: () => false, notify: (notification) => { if (notification) notified.push(notification); },
    engineName: () => "Claude", needsYou: () => [], hostTimeZone: () => "UTC", decide: () => {}, stale: () => false, release: () => {}, owned: () => {},
  });
  routines = new RoutineManager({ file: join(DATA_DIR, "routines.json"), botState: () => "ready", createTask: () => ({ threadId: "t" }), startTurn: async () => {}, checks: proactive.checks });
  const manager = routines;
  return {
    store, proactive, routines: manager, notified, reads,
    briefing: () => manager.listRoutines().filter((routine) => routine.deliver === "brief"),
    on: () => manager.listRoutines().filter((routine) => routine.deliver === "brief" && routine.enabled),
  };
}

const briefCards = (store: Store, bot: BotRecord) => store.messagesFor(bot.threadId).filter((message) => message.serverCard && message.widget?.root.title === "Your brief");
describe("DmzBot keeps an eye on the day", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("on a new install, its DmzBot gets the one watch, once", () => {
    const first = start();
    first.store.seedIfEmpty();
    const maus = ensureDefaultBot(first.store, { dataDir: DATA_DIR })!;
    expect(maus).toMatchObject({ defaultBot: {} });
    expect(first.proactive.ensureWatch()).toMatchObject({ name: WATCH_NAME, botId: maus.id, enabled: true });
    const again = start();
    expect(again.proactive.ensureWatch()).toBeNull();
    expect(again.briefing().map((routine) => routine.botId)).toEqual([maus.id]);
  });

  it("on an install where DmzBot comes later, the watch is made on it and on no bot before", () => {
    const first = start();
    const clive = first.store.createBot({ name: "Clive" });
    expect(first.proactive.ensureWatch()).toBeNull();
    const maus = ensureDefaultBot(first.store, { dataDir: DATA_DIR })!;
    expect(proactiveOwner(first.store)?.id).toBe(maus.id);
    expect(first.proactive.ensureWatch()!.botId).toBe(maus.id);
    expect(start().briefing().map((routine) => routine.botId)).not.toContain(clive.id);
  });

  it("keeps one watch on when another briefing routine arrives on DmzBot, deleting none", () => {
    const first = start();
    const maus = ensureDefaultBot(first.store, { dataDir: DATA_DIR })!;
    const watch = first.proactive.ensureWatch()!;
    start().proactive.ensureWatch();
    const own = first.routines.create({ name: "Arrived watch", prompt: "Watch.", botId: maus.id, enabled: true, checks: ["mail"], deliver: "brief",
      schedule: { type: "interval", everyMinutes: 15, anchorAt: Date.now() + 60_000 } });
    const after = start();
    after.proactive.ensureWatch();
    expect(after.on().map((routine) => routine.id)).toEqual([own.id]);
    expect(after.briefing().map((routine) => routine.id).sort()).toEqual([watch.id, own.id].sort());
  });

  it("posts the brief, its notification, the presence answer and the add-a-key card to DmzBot hidden from the sidebar", async () => {
    const first = start();
    const maus = ensureDefaultBot(first.store, { dataDir: DATA_DIR })!;
    const watch = first.proactive.ensureWatch()!;
    first.store.patchBot(maus.id, { sidebarHidden: true, welcomed: true });
    const after = start();
    after.proactive.ensureWatch();
    await after.proactive.brief.report({ routine: watch, at: Date.now(), picked: [{ email: ada, why: "Ada needs the numbers.", needsReply: true }] });
    const hidden = after.store.bot(maus.id)!;
    expect(hidden.sidebarHidden).toBe(true);
    expect(briefCards(after.store, hidden)).toHaveLength(1);
    expect(JSON.stringify(briefCards(after.store, hidden)[0]!.widget!.root)).toContain("Tell me to stop, or what to watch for.");
    expect(after.notified.at(-1)).toMatchObject({ kind: "brief", botId: maus.id, threadId: hidden.threadId });
    expect(await after.proactive.brief.active("desktop", "UTC")).toMatchObject({ open: { botId: maus.id, threadId: hidden.threadId } });
    await after.proactive.checks.check(watch, { manual: true });
    expect(after.store.messagesFor(hidden.threadId).filter((message) => message.setupSuggestion)).toHaveLength(1);
  });
});
