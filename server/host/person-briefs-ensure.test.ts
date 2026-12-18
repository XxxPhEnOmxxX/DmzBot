// Server mode: a person's brief routine stays theirs through ensure and its upgrade (2026-12-17-21).
import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import { ensureDefaultBot } from "../default-bot.ts";
import { closeMessageDb } from "../message-db.ts";
import { RoutineManager } from "../routines.ts";
import { Store } from "../store.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import { createProactive } from "./proactive.ts";

const ANA = `p_${"a".repeat(22)}`;
const OLD_PROMPT = { en: "Gathers what is waiting for you and what your routines did. It consults no email and no calendar.", pt: "Junta o que espera por você e o que suas rotinas fizeram. Não consulta e-mail nem agenda." };

function start() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = ensureDefaultBot(store, { dataDir: DATA_DIR, person: ANA })!;
  const permissions = new Set<Permission>(["routines.create"]);
  let routines: RoutineManager | null = null;
  const proactive = createProactive({
    store, cfg: {} as AppConfig, dataDir: DATA_DIR, routines: () => routines,
    composio: { configured: () => false, connectedServices: async () => ({}), relayMcp: async () => ({ status: 200, bytes: new Uint8Array(), transportSessionId: "s" }) },
    registry: { get: () => ({ driverKind: "claudeAgent", adapter: {} as never }) },
    mainThread: (botId) => store.bot(botId)?.threadId, threadBusy: () => false, notify: () => {}, engineName: () => "Claude", needsYou: () => [], hostTimeZone: () => "UTC",
    decide: () => {}, stale: () => false, release: () => {}, owned: () => {},
    people: {
      active: () => [ANA], may: (_person, permission) => permissions.has(permission), isActive: () => true,
      visible: () => ({ everything: false, thread: () => true, bot: () => true, group: () => true, routineShown: () => true, goneRoom: () => false }) as never,
      needsYou: () => [], privateTo: (threadId) => (threadId === bot.threadId ? ANA : null), maySpend: () => true,
    },
  });
  const authority = createAutomationAuthority({ people: { permissionsOf: () => permissions } });
  routines = new RoutineManager({ authority, file: join(DATA_DIR, "routines.json"), botState: () => "ready", createTask: () => ({ threadId: "t" }), startTurn: async () => {}, checks: proactive.checks });
  const manager = routines;
  const mine = () => manager.listRoutines().filter((routine) => routine.deliver === "brief");
  const arrive = () => proactive.people!.arrive(ANA, "desktop", "UTC", "en");
  /** Made as it was before this change: runs alone and the old words. */
  const asBefore = async () => {
    await arrive();
    manager.update(mine()[0]!.id, { checks: ["runs"], prompt: OLD_PROMPT.en }, undefined, { person: ANA });
  };
  return { manager, mine, arrive, asBefore };
}

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

describe("a person's brief routine through ensure", () => {
  it("is brought up to date while paused, and stays paused at its own interval", async () => {
    const s = start();
    await s.asBefore();
    const id = s.mine()[0]!.id;
    s.manager.update(id, { enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } }, undefined, { person: ANA });
    await s.arrive();
    expect(s.mine()).toHaveLength(1);
    expect(s.mine()[0]).toMatchObject({ id, checks: ["calendar", "mail", "runs"], createdBy: ANA, enabled: false, schedule: { type: "interval", everyMinutes: 60 }, nextRunAt: null });
    expect(s.mine()[0]!.prompt).not.toBe(OLD_PROMPT.en);
    expect(s.mine()[0]!.pausedReason).toBeUndefined();
  });

  it("changes nothing in one whose words they changed", async () => {
    const s = start();
    await s.asBefore();
    const id = s.mine()[0]!.id;
    s.manager.update(id, { prompt: "Only what my routines did." }, undefined, { person: ANA });
    const before = JSON.stringify(s.mine()[0]);
    await s.arrive();
    expect(JSON.stringify(s.mine()[0])).toBe(before);
  });

  it("is not made again once they delete it", async () => {
    const s = start();
    await s.asBefore();
    s.manager.remove(s.mine()[0]!.id);
    await s.arrive();
    expect(s.mine()).toEqual([]);
  });

  it("keeps the interval they set when it is brought up to date", async () => {
    const s = start();
    await s.asBefore();
    const id = s.mine()[0]!.id;
    s.manager.update(id, { schedule: { type: "interval", everyMinutes: 120, anchorAt: Date.now() + 7_200_000 } }, undefined, { person: ANA });
    const next = s.mine()[0]!.nextRunAt;
    await s.arrive();
    expect(s.mine()[0]).toMatchObject({ checks: ["calendar", "mail", "runs"], enabled: true, nextRunAt: next, schedule: { type: "interval", everyMinutes: 120 } });
  });
});
