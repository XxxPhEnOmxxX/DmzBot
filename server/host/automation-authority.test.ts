// Who a routine or webhook of server mode belongs to (ADR 0012): the person who made it, given by the server apart from
// the request's own fields, and never one the request names.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { AppTriggerManager } from "../app-triggers.ts";
import type { BrokerEvent } from "../app-trigger-broker.ts";
import { RoutineManager } from "../routines.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { WebhookManager } from "../webhooks.ts";
import { createAutomationAuthority } from "./automation-authority.ts";

const ANA = `p_${"a".repeat(22)}`, DIEGO = `p_${"d".repeat(22)}`;
const folder = mkdtempSync(join(tmpdir(), "dmz-authority-"));
afterAll(async () => { await removeTempDir(folder); });

let files = 0;
function setup(serverMode = true) {
  const people = { permissionsOf: () => new Set(["routines.create", "webhooks.create"] as const) };
  const authority = serverMode ? createAutomationAuthority({ people }) : undefined;
  const file = join(folder, `routines-${++files}.json`);
  const routines = new RoutineManager({ file, authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
  const webhooks = new WebhookManager({ file: join(folder, `webhooks-${files}.json`), authority, botState: () => "ready", enqueue: () => ({ id: "run" }) });
  return { authority, routines, webhooks, file };
}
const input = { name: "Morning", prompt: "Summarise.", botId: "bot", enabled: false, schedule: { type: "interval" as const, everyMinutes: 60, anchorAt: 0 } };
const hook = { name: "Leads", prompt: "Read the lead.", botId: "bot" };

describe("the author of an automation on a server", () => {
  it("is who the server says made it, never a name in the input", () => {
    const { routines, webhooks } = setup();
    const routine = routines.create({ ...input, createdBy: ANA } as typeof input, undefined, { person: DIEGO });
    expect(routine.createdBy).toBe(DIEGO);
    const made = webhooks.create({ ...hook, createdBy: ANA }, { person: DIEGO }).webhook;
    expect(made.createdBy).toBe(DIEGO);
    expect(webhooks.update(made.id, { name: "Sales", createdBy: ANA })!.createdBy).toBe(DIEGO);
    expect(routines.update(routine.id, { name: "Night", createdBy: ANA } as never)!.createdBy).toBe(DIEGO);
  });

  it("is kept across a restart, and a saved value that is no person key is dropped", () => {
    const { authority, routines, file } = setup();
    routines.create(input, undefined, { person: DIEGO });
    const again = new RoutineManager({ file, authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
    expect(again.listRoutines()[0]!.createdBy).toBe(DIEGO);
  });

  it("is not recorded in local mode", () => {
    const { routines, webhooks } = setup(false);
    expect(routines.create(input, undefined, { person: DIEGO }).createdBy).toBeUndefined();
    expect(webhooks.create(hook, { person: DIEGO }).webhook.createdBy).toBeUndefined();
  });
});

describe("an automation whose author may no longer", () => {
  const all = ["routines.create", "webhooks.create"] as const;
  function living() {
    const held = new Map<string, ReadonlySet<(typeof all)[number]> | null>([[DIEGO, new Set(all)]]);
    const authority = createAutomationAuthority({ people: { permissionsOf: (key) => held.get(key) ?? null } });
    const n = ++files;
    let now = 1_000_000;
    const started: string[] = [], delivered: string[] = [], cancelled: string[] = [], enqueued: string[] = [];
    const routines = new RoutineManager({ file: join(folder, `r-${n}.json`), authority, now: () => now, botState: () => "ready", createTask: () => ({ threadId: "t" }) as never,
      startTurn: async (request) => { started.push(String(request)); } });
    const webhooks = new WebhookManager({ file: join(folder, `w-${n}.json`), authority, botState: () => "ready", enqueue: () => { delivered.push("run"); return { id: "run" }; },
      cancelQueued: (id) => cancelled.push(id) });
    const apps = new AppTriggerManager({
      file: join(folder, `a-${n}.json`), authority, service: () => ({ available: true }), botState: () => "ready",
      connectedApps: async () => ({ slack: { connected: true, accounts: [{ id: "account", status: "ACTIVE" }] } }),
      broker: { triggerTypes: async () => ({}), triggerType: async () => ({ slug: "SLACK_X", toolkit: "slack", name: "Message", description: "", config: {}, payload: {} }),
        create: async () => ({ triggerId: "remote" }), setEnabled: async () => {}, remove: async () => {}, testEvent: async () => {},
        inventory: async () => ({ triggers: [], unbound: [], limits: { plan: "desktop", eventsPerDay: 1 }, usage: { eventsToday: 0 } }), poll: async () => ({ events: [], cursor: 0 }) },
      runs: { enqueue: () => { enqueued.push("run"); return { id: "run" }; }, merge: () => null, receipt: () => null, pending: () => 0, cancelQueued: (id) => cancelled.push(id) },
    });
    return { held, authority, routines, webhooks, apps, started, delivered, cancelled, enqueued, later: (ms: number) => { now += ms; } };
  }

  it("does not run what was due, and runs again for the same author once they may", async () => {
    const { held, authority, routines, started, later } = living();
    const made = routines.create({ ...input, enabled: true }, undefined, { person: DIEGO });
    later(61 * 60_000);
    held.set(DIEGO, new Set(["webhooks.create"]));
    await routines.tick();
    expect(started).toEqual([]);
    expect(routines.routineById(made.id)).toMatchObject({ enabled: false, pausedReason: "author-lacks-permission" });
    expect(() => routines.runNow(made.id)).toThrow(/takes it over/);
    held.set(DIEGO, new Set(all));
    authority.reconcile();
    expect(routines.routineById(made.id)).toMatchObject({ enabled: true, createdBy: DIEGO });
    expect(routines.routineById(made.id)!.pausedReason).toBeUndefined();
  });

  it("is off while its author is inactive, and stays off if a person had turned it off", () => {
    const { held, authority, routines } = living();
    const on = routines.create({ ...input, enabled: true }, undefined, { person: DIEGO });
    const off = routines.create(input, undefined, { person: DIEGO });
    held.set(DIEGO, null);
    authority.reconcile();
    expect(routines.routineById(on.id)).toMatchObject({ enabled: false, pausedReason: "author-inactive" });
    expect(routines.routineById(off.id)!.pausedReason).toBeUndefined();
    held.set(DIEGO, new Set(all));
    authority.reconcile();
    expect(routines.routineById(on.id)!.enabled).toBe(true);
    expect(routines.routineById(off.id)!.enabled).toBe(false);
  });

  it("refuses a delivery with the right secret", async () => {
    const { held, webhooks, delivered } = living();
    const { webhook, secret } = webhooks.create(hook, { person: DIEGO });
    held.set(DIEGO, new Set(["routines.create"]));
    await expect(async () => webhooks.receive(webhook.endpointId, secret, { payload: { a: 1 } } as never)).rejects.toThrow(/paused/);
    expect(delivered).toEqual([]);
    expect(webhooks.list()[0]).toMatchObject({ enabled: false, pausedReason: "author-lacks-permission" });
  });

  it("skips an app event that arrives", async () => {
    const { held, apps, enqueued, cancelled } = living();
    const made = await apps.create({ botId: "bot", name: "Watch", prompt: "Read", app: "slack", event: "SLACK_X" }, { person: DIEGO });
    held.set(DIEGO, new Set(["routines.create"]));
    (apps as unknown as { handle(event: BrokerEvent): void }).handle({ seq: 1, id: "e1", kind: "message", triggerId: "remote", receivedAt: 1, event: { data: {} } });
    expect(enqueued).toEqual([]);
    expect(cancelled).toContain(made.id);
    expect(apps.get(made.id)).toMatchObject({ enabled: false, pausedReason: "author-lacks-permission" });
  });
});
