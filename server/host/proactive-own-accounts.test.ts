import { describe, expect, it } from "vitest";

import { DATA_DIR, type AppConfig } from "../config.ts";
import type { Routine } from "../routines.ts";
import { Store } from "../store.ts";
import { createProactive, type ProactiveDeps } from "./proactive.ts";

// Server mode (2026-12-17-21): a routine reads mail and calendar with its author's own connected apps, or nothing.
const ANA = "p_ana000000000000000000", BIA = "p_bia000000000000000000";

function server(options: { author?: boolean } = {}) {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const shared = store.createBot({ name: "Shared" });
  /** The installation each request to the connected apps was made with; "place" is the company's. */
  const asked: string[] = [];
  const who = (as: unknown) => (as as { token?: string } | undefined)?.token ?? "place";
  const connected = new Set([ANA]);
  const proactive = createProactive({
    store, cfg: {} as AppConfig, dataDir: DATA_DIR, routines: () => null,
    composio: {
      configured: () => true,
      connectedServices: async (_cfg: AppConfig, as?: unknown) => { asked.push(who(as)); return { gmail: { connected: true }, googlecalendar: { connected: true } }; },
      relayMcp: async (_cfg: AppConfig, _payload: never, _session?: string, _before?: unknown, _signal?: AbortSignal, as?: unknown) => {
        asked.push(who(as));
        return { status: 200, bytes: new TextEncoder().encode("{}"), transportSessionId: "s" };
      },
    },
    registry: { get: () => ({ driverKind: "claudeAgent", adapter: {} as never }) },
    mainThread: () => undefined, threadBusy: () => false, notify: () => {}, engineName: () => "Claude", needsYou: () => [], hostTimeZone: () => "UTC",
    decide: () => {}, stale: () => false, release: () => {}, owned: () => {},
    people: { active: () => [ANA, BIA], may: () => true, isActive: () => true, visible: () => ({} as never), needsYou: () => [], privateTo: () => null, maySpend: () => true },
    ...(options.author === false ? {} : {
      own: {
        person: (routine: Routine, firedBy?: string) => (routine.createdBy && (firedBy === undefined || firedBy === routine.createdBy) ? routine.createdBy : null),
        apps: (person: string) => (connected.has(person) ? { cfg: {} as AppConfig, as: { url: "https://broker.test", token: person } } : null),
      },
    }),
  } satisfies ProactiveDeps);
  const routine = (createdBy?: string): Routine => ({
    id: `r-${createdBy ?? "none"}`, name: "Mail", prompt: "Read my mail", target: "bot", botId: shared.id, runOn: "computer", enabled: true,
    schedule: { type: "interval", everyMinutes: 60, anchorAt: 0 }, durationMinutes: 30, nextRunAt: null, createdAt: Date.now() - 3_600_000, updatedAt: 0,
    checks: ["calendar", "mail"], ...(createdBy ? { createdBy } : {}),
  });
  const check = (createdBy?: string, firedBy?: string) => proactive.checks.check(routine(createdBy), firedBy ? { manual: true, firedBy } : { manual: false });
  return { asked, check };
}

describe("a routine's mail and calendar checks on a server", () => {
  it("use the author's own connected apps alone", async () => {
    const s = server();
    await s.check(ANA);
    expect(new Set(s.asked)).toEqual(new Set([ANA]));
  });

  it("never fall back to the company's: no author, an author with nothing connected, another's Run now, or a server that can't say whose", async () => {
    const s = server();
    for (const result of [await s.check(), await s.check(BIA), await s.check(ANA, BIA)]) expect(result.quiet?.outputCode).toBe("routines.server.needsAccount");
    const unwired = server({ author: false });
    expect((await unwired.check(ANA)).quiet?.outputCode).toBe("routines.server.needsAccount");
    expect([...s.asked, ...unwired.asked]).toEqual([]);
  });
});
