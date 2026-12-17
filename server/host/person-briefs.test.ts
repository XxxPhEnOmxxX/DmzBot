// Server mode: a person's brief over the real store and routines, with a fake connected app of the company's
// (2026-12-17-16).
import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import { ensureDefaultBot } from "../default-bot.ts";
import { closeMessageDb } from "../message-db.ts";
import { RoutineManager } from "../routines.ts";
import { Store } from "../store.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import { createProactive } from "./proactive.ts";

const ANA = `p_${"a".repeat(22)}`;
const BIA = `p_${"b".repeat(22)}`;
const selection = () => ({ instanceId: "claude", model: "claude-sonnet-5" });

function start(options: { dreamt?: { threads?: string[] }; others?: string[] } = {}) {
  const store = new Store(selection);
  const botFor = (person: string) => store.bots.find((one) => one.defaultBot?.person === person) ?? ensureDefaultBot(store, { dataDir: DATA_DIR, person })!;
  const bot = botFor(ANA), others = (options.others ?? []).map(botFor);
  const state = { active: true, permissions: new Set<Permission>(["routines.create"]), reads: [] as string[], turns: 0, unreadable: new Set<string>(), capped: false };
  let routines: RoutineManager | null = null;
  const proactive = createProactive({
    store, cfg: {} as AppConfig, dataDir: DATA_DIR, routines: () => routines,
    composio: {
      configured: () => true,
      connectedServices: async () => ({ gmail: { connected: true }, googlecalendar: { connected: true } }),
      relayMcp: async (_cfg: AppConfig, payload: never) => {
        state.reads.push(JSON.stringify(payload));
        return { status: 200, bytes: new TextEncoder().encode("{}"), transportSessionId: "s" };
      },
    },
    registry: { get: () => ({ driverKind: "claudeAgent", adapter: {} as never }) },
    mainThread: (botId) => store.bot(botId)?.threadId, threadBusy: () => false, notify: () => {},
    engineName: () => "Claude", needsYou: () => [], hostTimeZone: () => "UTC", decide: () => { state.turns++; }, stale: () => false, release: () => {}, owned: () => {},
    ideas: () => ({ ideas: ["Make the weekly orchid note a routine"], conversations: 2, ...options.dreamt }),
    people: {
      active: () => (state.active ? [ANA, ...(options.others ?? [])] : []),
      may: (_person, permission) => state.permissions.has(permission),
      isActive: () => state.active,
      visible: () => ({ everything: false, thread: (id: string) => !state.unreadable.has(id), bot: () => true, group: () => true, routineShown: () => true, goneRoom: () => false }) as never,
      needsYou: () => [],
      privateTo: (threadId) => [bot, ...others].find((one) => one.threadId === threadId)?.defaultBot?.person ?? null,
      maySpend: () => !state.capped,
    },
  });
  const authority = createAutomationAuthority({ people: { permissionsOf: () => (state.active ? state.permissions : null) } });
  routines = new RoutineManager({ authority, file: join(DATA_DIR, "routines.json"), botState: () => "ready", createTask: () => ({ threadId: "t" }), startTurn: async () => { state.turns++; }, checks: proactive.checks });
  const manager = routines;
  const cardsIn = (threadId: string) => JSON.stringify(store.messagesFor(threadId).filter((message) => message.serverCard).map((message) => message.widget?.root));
  return {
    bot, others, state, proactive, routines: manager, people: proactive.people!, cardsIn,
    mine: () => manager.listRoutines().filter((routine) => routine.deliver === "brief"),
    cards: () => cardsIn(bot.threadId),
    arrive: () => proactive.people!.arrive(ANA, "desktop", "UTC", "en"),
  };
}

describe("a person's brief", () => {
  beforeEach(() => {
    closeMessageDb();
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("never reads the company's connected apps, whatever its routine is set to check", async () => {
    const server = start();
    await server.arrive();
    const [routine] = server.mine();
    server.routines.update(routine!.id, { checks: ["calendar", "mail", "runs"] });
    await server.proactive.checks.check(server.routines.listRoutines()[0]!, { manual: true });
    expect(server.state.reads).toEqual([]);
    expect(server.cards()).not.toMatch(/Important emails|Your day/);
  });

  it("leaves no shared watch of the place's", () => {
    const server = start();
    expect(server.proactive.ensureWatch()).toBeNull();
    expect(server.mine()).toEqual([]);
  });

  it("is made once the person may hold routines, and never again once deleted", async () => {
    const server = start();
    server.state.permissions.clear();
    await server.arrive();
    expect(server.mine()).toEqual([]);
    server.state.permissions.add("routines.create");
    await server.arrive();
    expect(server.mine()).toMatchObject([{ createdBy: ANA, botId: server.bot.id }]);
    server.routines.remove(server.mine()[0]!.id);
    await server.arrive();
    expect(server.mine()).toEqual([]);
  });

  it("is not made or changed for someone deactivated", async () => {
    const server = start();
    server.state.active = false;
    await server.arrive();
    expect(server.mine()).toEqual([]);
    expect(server.cards()).toBe("[]");
  });

  it("shows the ideas of their own DmzBot, while they read every chat the dream read", async () => {
    const server = start({ dreamt: { threads: ["chat-1", "chat-2"] } });
    expect(server.people.dreams(server.bot.id)).toBe(false);
    await server.arrive();
    expect(server.people.dreams(server.bot.id)).toBe(true);
    server.state.capped = true;
    expect(server.people.dreams(server.bot.id), "a reached cap holds the night's model call").toBe(false);
    server.state.capped = false;
    expect(server.cards()).toContain("weekly orchid note");
    server.state.unreadable.add("chat-2");
    server.people.changed();
    await vi.waitFor(() => expect(server.cards()).not.toContain("weekly orchid note"));
  });

  /** A failed run of Ana's own brief routine, in both people's sight, and the word that it settled. */
  async function failAnas(options: { paused?: boolean; capped?: boolean; inactive?: boolean } = {}) {
    const server = start({ others: [BIA] });
    await server.arrive();
    await server.people.arrive(BIA, "desktop", "UTC", "en");
    const mine = server.mine().find((one) => one.createdBy === ANA)!;
    if (options.paused) server.routines.update(mine.id, { enabled: false });
    server.state.capped = options.capped === true;
    server.state.active = options.inactive !== true;
    const run = { id: "run-failed", routineId: mine.id, routineName: "Orchid check", botId: server.bot.id, status: "failed", deliver: "brief", checkKey: "k", error: "no orchids", createdAt: Date.now(), finishedAt: Date.now() };
    vi.spyOn(server.routines, "listRuns").mockReturnValue([run as never]);
    server.proactive.checks.settled(run as never);
    await new Promise((done) => setTimeout(done, 100));
    return server;
  }

  it("shows a failure of its own routine at once, and changes nobody else's card", async () => {
    const server = await failAnas();
    expect(server.cards()).toContain("Orchid check");
    expect(server.cardsIn(server.others[0]!.threadId)).not.toContain("Orchid check");
  });

  it("says so with the cap reached too, with no model call", async () => {
    const server = await failAnas({ capped: true });
    expect(server.cards()).toContain("Orchid check");
    expect(server.state.turns).toBe(0);
  });

  it.each(["paused", "inactive"] as const)("leaves the card as it was when the brief is %s", async (why) => {
    const server = await failAnas({ [why]: true });
    expect(server.cards()).not.toContain("Orchid check");
    expect(server.cardsIn(server.others[0]!.threadId)).not.toContain("Orchid check");
  });
});
