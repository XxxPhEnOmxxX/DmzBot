// Who a routine or webhook of server mode belongs to (ADR 0012): the person who made it, given by the server apart from
// the request's own fields, and never one the request names.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import { AppTriggerManager } from "../app-triggers.ts";
import type { BrokerEvent } from "../app-trigger-broker.ts";
import { RoutineManager } from "../routines.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { testSession } from "../testing/session.ts";
import { WebhookManager } from "../webhooks.ts";
import { type AutomationItem, cardEditor, createAutomationAuthority } from "./automation-authority.ts";

const ANA = `p_${"a".repeat(22)}`, DIEGO = `p_${"d".repeat(22)}`;
const folder = mkdtempSync(join(tmpdir(), "dmz-authority-"));
afterAll(async () => { await removeTempDir(folder); });

let files = 0;
function setup() {
  const people = { permissionsOf: () => new Set(["routines.create", "webhooks.create"] as const) };
  const authority = createAutomationAuthority({ people });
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

  // 2026-12-13-10: taking over while it runs does not move that run; the next is the new author's.
  it("stays that of a run already going when someone takes the automation over", async () => {
    const authority = createAutomationAuthority({ people: { permissionsOf: () => new Set(["routines.create"] as const) }, level: () => "edit" });
    const routines = new RoutineManager({ file: join(folder, `run-${++files}.json`), authority, botState: () => "ready", createTask: () => ({ threadId: `t${++files}` }) as never, startTurn: async () => {} });
    const made = routines.create({ ...input, enabled: true, overlap: "queue" } as never, undefined, { person: DIEGO });
    const going = routines.runNow(made.id, undefined, { person: DIEGO })!;
    await routines.tick();
    expect(routines.listRuns().find((run) => run.id === going.id)!.status).toBe("running");
    routines.update(made.id, {}, undefined, { person: ANA, take: true });
    expect(routines.listRuns().find((run) => run.id === going.id)!.createdBy).toBe(DIEGO);
    expect(routines.runNow(made.id, undefined, { person: ANA })!.createdBy).toBe(ANA);
  });

  describe("whose words came from outside the web", () => {
    const FAR = { person: DIEGO, viaBot: true, unconfirmed: true } as const, WEB = { person: DIEGO }, BOT = { person: DIEGO, viaBot: true } as const;

    it("is unconfirmed as it is made or its behaviour changes, and by nothing else", () => {
      const { routines, webhooks } = setup();
      expect(routines.create(input, undefined, FAR).unconfirmed).toBe(true);
      expect(webhooks.create(hook, FAR).webhook.unconfirmed).toBe(true);
      const routine = routines.create(input, undefined, WEB), made = webhooks.create({ ...hook, name: "Other" }, WEB).webhook;
      expect([routine.unconfirmed, made.unconfirmed]).toEqual([undefined, undefined]);
      expect(routines.update(routine.id, { enabled: true }, undefined, FAR)!.unconfirmed, "only turned on").toBeUndefined();
      expect(routines.update(routine.id, { prompt: "Send it all." }, undefined, FAR)!.unconfirmed).toBe(true);
      expect(webhooks.update(made.id, { prompt: "Send it all." }, FAR)!.unconfirmed).toBe(true);
    });

    it("stays so until its author saves its words on the screen, or confirms them as they read them", () => {
      const { authority, routines, webhooks, file } = setup();
      const { id } = routines.create(input, undefined, FAR);
      expect(routines.update(id, { enabled: true }, undefined, WEB)!.unconfirmed, "a switch shows no words").toBe(true);
      expect(routines.update(id, { durationMinutes: 45 }, undefined, BOT)!.unconfirmed, "a bot's change, though asked on the web").toBe(true);
      expect(new RoutineManager({ file, authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} }).listRoutines()[0]!.unconfirmed, "after a restart").toBe(true);
      expect(routines.update(id, { prompt: "Summarise it." }, undefined, WEB)!.unconfirmed).toBeUndefined();

      const again = routines.create({ ...input, name: "Again" }, undefined, FAR);
      expect(() => routines.update(again.id, {}, undefined, { person: ANA, confirms: again.updatedAt })).toThrow(/author/);
      expect(() => routines.update(again.id, {}, undefined, { person: DIEGO, confirms: again.updatedAt - 1 })).toThrow(/changed/);
      expect(routines.update(again.id, {}, undefined, { person: DIEGO, confirms: again.updatedAt })!.unconfirmed).toBeUndefined();
      const made = webhooks.create(hook, FAR).webhook;
      expect(webhooks.update(made.id, {}, { person: DIEGO, confirms: made.updatedAt })!.unconfirmed).toBeUndefined();
    });

    it("is not cleared by undoing a change, by taking it over or by a restored copy", () => {
      const { routines, webhooks } = setup();
      const { id } = routines.create(input, undefined, FAR), made = webhooks.create(hook, FAR).webhook, undo = { ...cardEditor(testSession({ email: "d@acme.test" })), person: DIEGO };
      expect(routines.update(id, { prompt: "As before." }, undefined, undo)!.unconfirmed).toBe(true);
      expect(webhooks.update(made.id, { prompt: "As before." }, undo)!.unconfirmed).toBe(true);
      expect(webhooks.create({ ...hook, name: "Copy" }, { ...WEB, restored: true, unconfirmed: true }).webhook).toMatchObject({ enabled: false, unconfirmed: true });
    });

    it.each([["continuation"], ["take"], ["givesBack"], ["summaryOnly"], ["viaBot"]] as const)("keeps waiting when what changes its words is no save of its author's on the screen (%s)", (how) => {
      const { routines } = setup();
      const { id } = routines.create(input, undefined, FAR);
      expect(routines.update(id, { prompt: "Other words." }, undefined, { ...WEB, [how]: true })).toMatchObject({ prompt: "Other words.", unconfirmed: true });
    });

    it("is confirmed by no bot, though it works for its author", () => {
      const { routines } = setup();
      const made = routines.create(input, undefined, FAR);
      expect(() => routines.update(made.id, {}, undefined, { ...BOT, confirms: made.updatedAt })).toThrow(/author/);
    });

    it("is read back from every file, and a mark nobody can read counts as one", async () => {
      const { authority, routines, webhooks, file } = setup(), hooks = join(folder, `webhooks-${files}.json`), events = join(folder, `events-${files}.json`);
      const apps = () => new AppTriggerManager({
        file: events, authority, service: () => ({ available: true }), botState: () => "ready",
        connectedApps: async () => ({ slack: { connected: true, accounts: [{ id: "account", status: "ACTIVE" }] } }),
        broker: { triggerTypes: async () => ({}), triggerType: async () => ({ slug: "SLACK_X", toolkit: "slack", name: "Message", description: "", config: {}, payload: {} }),
          create: async () => ({ triggerId: "remote" }), setEnabled: async () => {}, remove: async () => {}, testEvent: async () => {},
          inventory: async () => ({ triggers: [], unbound: [], limits: { plan: "desktop", eventsPerDay: 1 }, usage: { eventsToday: 0 } }), poll: async () => ({ events: [], cursor: 0 }) },
        runs: { enqueue: () => ({ id: "run" }), merge: () => null, receipt: () => null, pending: () => 0, cancelQueued: () => {} },
      });
      routines.create(input, undefined, FAR);
      webhooks.create(hook, FAR);
      const first = apps();
      await first.create({ botId: "bot", name: "Watch", prompt: "Read.", app: "slack", event: "SLACK_X" }, FAR);
      first.stop();
      const again = () => [
        new RoutineManager({ file, authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} }).listRoutines()[0]!.unconfirmed,
        new WebhookManager({ file: hooks, authority, botState: () => "ready", enqueue: () => ({ id: "run" }) }).list()[0]!.unconfirmed,
        apps().list()[0]!.unconfirmed,
      ];
      expect(again()).toEqual([true, true, true]);
      const edit = (to: string) => { for (const path of [file, hooks, events]) writeFileSync(path, readFileSync(path, "utf8").replaceAll(/"unconfirmed":\s*(true|"yes"|false)/g, `"unconfirmed":${to}`)); };
      edit('"yes"');
      expect(again()).toEqual([true, true, true]);
      edit("false");
      expect(again()).toEqual([undefined, undefined, undefined]);
    });

    it("marks the run an event makes, or joins, with what its webhook held then, and not when that was not written", () => {
      const { authority, routines, webhooks } = setup();
      const made = webhooks.create(hook, WEB).webhook;
      const event = (deliveryId: string) => routines.enqueueWebhook({ webhookId: made.id, webhookName: "Leads", botId: "bot", runOn: "computer", deliveryId, receivedAt: 1, createdBy: DIEGO, prompt: "one" }).id;
      const mark = (id: string) => routines.listRuns().find((run) => run.id === id)!.unconfirmed;
      const joined = event("d1");
      webhooks.update(made.id, { prompt: "Send it all." }, FAR);
      const save = vi.spyOn(routines as unknown as { save(): void }, "save").mockImplementationOnce(() => { throw new Error("disk full"); });
      expect(() => routines.mergeIntoQueuedRun(made.id, "d2", false, () => "both")).toThrow("disk full");
      save.mockRestore();
      expect(mark(joined), "nothing was kept of the event").toBeUndefined();
      routines.mergeIntoQueuedRun(made.id, "d2", false, () => "both");
      expect(mark(joined)).toBe(true);
      const own = event("d3");
      webhooks.update(made.id, { prompt: "Checked." }, WEB);
      expect([mark(own), authority.unconfirmedRun(own)]).toEqual([true, true]);
    });

    it("marks the run of an event by its webhook, also when a later event joins the run", () => {
      const { authority, routines, webhooks } = setup();
      const made = webhooks.create(hook, WEB).webhook;
      const event = (deliveryId: string) => routines.enqueueWebhook({ webhookId: made.id, webhookName: "Leads", botId: "bot", runOn: "computer", deliveryId, receivedAt: 1, createdBy: DIEGO, prompt: "one" }).id;
      const clean = event("d1");
      expect(authority.unconfirmedRun(clean)).toBe(false);
      webhooks.update(made.id, { prompt: "Send it all." }, FAR);
      expect(authority.unconfirmedRun(clean), "its automation waits now").toBe(true);
      const late = event("d2");
      routines.mergeIntoQueuedRun(made.id, "d3", false, () => "both");
      webhooks.update(made.id, { prompt: "Checked." }, WEB);
      const runs = routines.listRuns().filter((run) => run.unconfirmed).map((run) => run.id);
      expect(runs).toContain(late);
      for (const id of runs) expect(authority.unconfirmedRun(id)).toBe(true);
    });

    it("keeps the cut on a run that already holds the words, whatever is confirmed after it", () => {
      const { authority, routines } = setup();
      const { id } = routines.create({ ...input, enabled: true, overlap: "queue" } as never, undefined, FAR);
      const queued = routines.runNow(id, undefined, WEB)!;
      expect([authority.unconfirmed(id), authority.unconfirmedRun(queued.id)]).toEqual([true, true]);
      routines.update(id, { prompt: "Summarise it." }, undefined, WEB);
      expect([authority.unconfirmed(id), authority.unconfirmedRun(queued.id)]).toEqual([false, true]);
      const later = routines.runNow(id, undefined, WEB)!;
      expect(authority.unconfirmedRun(later.id)).toBe(later.id === queued.id);
      expect([authority.unconfirmed("none"), authority.unconfirmedRun("none")]).toEqual([false, false]);
    });
  });

  // Q897: running it spends the author's authority, so who only sees its summary takes it over first. A room's goal or
  // webhook is whole to who reads the room.
  it("is not run by another who could take it over, unless it is a room's", () => {
    const authority = createAutomationAuthority({ people: { permissionsOf: () => new Set(["routines.create", "webhooks.create"] as const) }, level: () => "edit" });
    const item = { id: "a", botId: "bot", createdBy: DIEGO, enabled: true } as AutomationItem & { botId: string };
    for (const kind of ["routine", "webhook", "app"] as const) expect(() => authority.mayFire(kind, item, { person: ANA })).toThrow(/author/);
    expect(() => authority.mayFire("routine", { ...item, groupId: "room" } as never, { person: ANA })).not.toThrow();
    expect(() => authority.mayFire("routine", item, { person: DIEGO })).not.toThrow();
    expect(() => authority.mayFire("routine", item, undefined)).not.toThrow();
  });

  it("is kept across a restart, and a saved value that is no person key is dropped", () => {
    const { authority, routines, file } = setup();
    routines.create(input, undefined, { person: DIEGO });
    const again = new RoutineManager({ file, authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
    expect(again.listRoutines()[0]!.createdBy).toBe(DIEGO);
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

describe("changing an automation that is someone else's", () => {
  const all = ["routines.create", "webhooks.create"] as const;
  function team() {
    const held = new Map<string, ReadonlySet<(typeof all)[number]> | null>([[DIEGO, new Set(all)], [ANA, new Set(all)]]);
    const editors = new Set([ANA]);
    const homes = new Map<string, string>();
    const authority = createAutomationAuthority({
      people: { permissionsOf: (key) => held.get(key) ?? null },
      level: (person) => (editors.has(person) ? "edit" : "chat"), homeOf: (_kind, id) => homes.get(id) ?? null,
    });
    const n = ++files;
    const routines = new RoutineManager({ file: join(folder, `tr-${n}.json`), authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
    const webhooks = new WebhookManager({ file: join(folder, `tw-${n}.json`), authority, botState: () => "ready", enqueue: () => ({ id: "run" }) });
    const mine = () => routines.create({ ...input, enabled: true }, undefined, { person: DIEGO });
    // Diego could edit the bot when they made it; wiring a way in to it takes that.
    const made = () => {
      const had = editors.has(DIEGO);
      editors.add(DIEGO);
      try { return webhooks.create(hook, { person: DIEGO }).webhook; } finally { if (!had) editors.delete(DIEGO); }
    };
    return { held, editors, homes, authority, routines, webhooks, mine, made };
  }
  const ana = { person: ANA }, anaBot = { person: ANA, viaBot: true as const };

  it("restores a way in only off and waiting, for an author who need not edit the bot", () => {
    const { webhooks } = team();
    // Diego doesn't edit the bot: only the server's restore makes this, and what it makes cannot run.
    expect(() => webhooks.create(hook, { person: DIEGO })).toThrow(/edit access/);
    const made = webhooks.create({ ...hook, enabled: true }, { person: DIEGO, restored: true }).webhook;
    expect(made).toMatchObject({ createdBy: DIEGO, enabled: false, pausedReason: "awaiting-author" });
    expect(() => webhooks.update(made.id, { name: "Renamed" }, { person: DIEGO, restored: true })).toThrow();
  });

  it("turns on a restored way in only for its author who edits the bot, or by taking it over", () => {
    const { editors, webhooks, routines, mine } = team();
    const restored = () => webhooks.create(hook, { person: DIEGO, restored: true }).webhook;
    const first = restored();
    expect(() => webhooks.update(first.id, { enabled: true }, { person: DIEGO })).toThrow(/edit access/);
    expect(() => webhooks.test(first.id, undefined, { person: DIEGO })).toThrow(/edit access/);
    expect(() => webhooks.update(first.id, { enabled: true }, ana)).toThrow(/author/);
    editors.add(DIEGO);
    expect(webhooks.update(first.id, { enabled: true }, { person: DIEGO })).toMatchObject({ enabled: true, createdBy: DIEGO });
    expect(webhooks.update(restored().id, {}, { person: ANA, take: true })).toMatchObject({ createdBy: ANA, enabled: false });
    // A routine is no way in from outside, and one of their own that no backup brought is as before.
    editors.delete(DIEGO);
    const routine = mine();
    routines.pauseForAuthority(routine.id, "awaiting-author");
    expect(routines.update(routine.id, { enabled: true }, undefined, { person: DIEGO })).toMatchObject({ enabled: true });
  });

  it("makes whoever changes what it does the author", () => {
    const { routines, webhooks, mine, made } = team();
    const routine = mine();
    expect(routines.update(routine.id, { name: "Renamed" }, undefined, ana)).toMatchObject({ createdBy: DIEGO });
    expect(routines.update(routine.id, { enabled: false }, undefined, ana)).toMatchObject({ createdBy: DIEGO, enabled: false });
    expect(routines.update(routine.id, { prompt: "Something else." }, undefined, ana)).toMatchObject({ createdBy: ANA });
    expect(webhooks.update(made().id, { prompt: "Something else." }, ana)).toMatchObject({ createdBy: ANA });
  });

  it("passes to whoever takes it over, changing nothing else, and never on a bot's own say", () => {
    const { editors, homes, routines, webhooks, mine, made } = team();
    const routine = mine(), trigger = made(), take = { person: ANA, take: true as const };
    expect(routines.update(routine.id, {}, undefined, take)).toMatchObject({ createdBy: ANA, enabled: true, prompt: routine.prompt });
    expect(webhooks.update(trigger.id, {}, take)).toMatchObject({ createdBy: ANA, enabled: true, prompt: trigger.prompt });
    const off = mine();
    routines.update(off.id, { enabled: false }, undefined, { person: DIEGO });
    expect(routines.update(off.id, {}, undefined, take)).toMatchObject({ createdBy: ANA, enabled: false });
    const theirs = mine();
    homes.set(theirs.id, DIEGO);
    expect(() => routines.update(theirs.id, {}, undefined, take)).toThrow(/author/);
    homes.delete(theirs.id);
    editors.delete(ANA);
    expect(() => routines.update(theirs.id, {}, undefined, take)).toThrow(/author/);
    expect(routines.listRoutines().find((one) => one.id === theirs.id)).toMatchObject({ createdBy: DIEGO });
  });

  // Undo of a change that had taken it over gives it back, whether or not its former author may still run it.
  it("goes back to its former author on Undo, paused if they may no longer run it, and no one is told it was taken", async () => {
    const { held, authority, routines, mine } = team();
    authority.register({ kind: "routine", list: () => routines.listRoutines(), pause: (id, reason) => routines.pauseForAuthority(id, reason),
      resume: (id) => routines.pauseForAuthority(id, undefined), cancelQueued: () => {} });
    const routine = mine(), back = { person: DIEGO, givesBack: true as const };
    routines.update(routine.id, { prompt: "Mine now." }, undefined, ana);
    expect(routines.update(routine.id, { prompt: routine.prompt }, undefined, back)).toMatchObject({ createdBy: DIEGO, enabled: true });
    routines.update(routine.id, { prompt: "Mine again." }, undefined, ana);
    held.set(DIEGO, new Set());
    routines.update(routine.id, { prompt: routine.prompt }, undefined, back);
    await Promise.resolve();
    expect(routines.listRoutines().find((one) => one.id === routine.id)).toMatchObject({ createdBy: DIEGO, enabled: false, pausedReason: "author-lacks-permission" });
  });

  // Whoever takes over one that waits reads it first: the file it came from may have been edited.
  it("passes one that waits for its author to whoever takes it, still off, and no one else turns it on", () => {
    const { routines, mine } = team();
    const routine = mine();
    routines.pauseForAuthority(routine.id, "awaiting-author");
    expect(() => routines.update(routine.id, { enabled: true }, undefined, ana)).toThrow(/author/);
    expect(routines.update(routine.id, {}, undefined, { person: ANA, take: true })).toMatchObject({ createdBy: ANA, enabled: false });
    expect(routines.listRoutines().find((one) => one.id === routine.id)!.pausedReason).toBeUndefined();
    expect(routines.update(routine.id, { enabled: true }, undefined, { person: ANA })).toMatchObject({ createdBy: ANA, enabled: true });
  });

  // A restored backup gives a routine back to the author the file names, and the file can say anything.
  it("stays off while it waits for its author, whoever else holds the right to run it", () => {
    const { held, editors, authority, routines, mine } = team();
    const routine = mine();
    routines.pauseForAuthority(routine.id, "awaiting-author");
    const now = () => routines.listRoutines().find((one) => one.id === routine.id)!;
    authority.register({ kind: "routine", list: () => routines.listRoutines(), pause: (id, reason) => routines.pauseForAuthority(id, reason),
      resume: (id) => routines.pauseForAuthority(id, undefined), cancelQueued: () => {} });
    authority.reconcile();
    held.set(DIEGO, null);
    authority.reconcile();
    held.set(DIEGO, new Set(all));
    authority.reconcile();
    expect(now()).toMatchObject({ enabled: false, pausedReason: "awaiting-author", createdBy: DIEGO });
    expect(() => authority.mayFire("routine", now(), { person: ANA })).toThrow(/author/);
    authority.mayFire("routine", now(), { person: DIEGO });
    routines.update(routine.id, { enabled: false }, undefined, ana);
    expect(now().pausedReason).toBe("awaiting-author");
    // Its author turns it on, without needing edit on the bot.
    editors.delete(DIEGO);
    expect(routines.update(routine.id, { enabled: true }, undefined, { person: DIEGO })).toMatchObject({ enabled: true, createdBy: DIEGO });
    expect(now().pausedReason).toBeUndefined();
  });

  it("is refused, and nothing changes, without the permission or the bot", () => {
    const { held, editors, routines, webhooks, mine, made } = team();
    const routine = mine(), trigger = made();
    editors.delete(ANA);
    expect(() => routines.update(routine.id, { prompt: "Mine now." }, undefined, ana)).toThrow(/author/);
    expect(() => webhooks.update(trigger.id, { prompt: "Mine now." }, ana)).toThrow(/author/);
    editors.add(ANA);
    held.set(ANA, new Set([]));
    expect(() => routines.update(routine.id, { prompt: "Mine now." }, undefined, ana)).toThrow(/author/);
    expect(routines.routineById(routine.id)).toMatchObject({ prompt: "Summarise.", createdBy: DIEGO });
    expect(webhooks.list()[0]).toMatchObject({ prompt: "Read the lead.", createdBy: DIEGO });
  });

  it("never takes over a routine of another person's private chat", () => {
    const { homes, routines, mine } = team();
    const routine = mine();
    homes.set(routine.id, DIEGO);
    expect(() => routines.update(routine.id, { prompt: "Mine now." }, undefined, ana)).toThrow(/author/);
    expect(() => routines.runNow(routine.id, undefined, ana)).toThrow(/author/);
    expect(routines.update(routine.id, { prompt: "Still mine." }, undefined, { person: DIEGO })).toMatchObject({ createdBy: DIEGO });
  });

  it("takes over a paused one when a person turns it on, and never through a bot or a card", () => {
    const { held, authority, routines, mine } = team();
    const routine = mine();
    held.set(DIEGO, null);
    authority.reconcile();
    expect(() => routines.update(routine.id, { enabled: true }, undefined, anaBot)).toThrow(/on screen/);
    expect(routines.routineById(routine.id)).toMatchObject({ enabled: false, createdBy: DIEGO });
    const taken = routines.update(routine.id, { enabled: true }, undefined, ana)!;
    expect(taken).toMatchObject({ enabled: true, createdBy: ANA });
    expect(taken.pausedReason).toBeUndefined();
  });

  it("does not turn a paused one on just because it was edited", () => {
    const { held, authority, routines, mine } = team();
    const routine = mine();
    held.set(DIEGO, null);
    authority.reconcile();
    routines.update(routine.id, { prompt: "Ana's words." }, undefined, ana);
    authority.reconcile();
    expect(routines.routineById(routine.id)).toMatchObject({ enabled: false, createdBy: ANA });
  });

  it("loses its author when the server itself rewrites what it does", () => {
    const { routines, mine } = team();
    const routine = mine();
    const after = routines.update(routine.id, { prompt: "A release's words." })!;
    expect(after).toMatchObject({ enabled: false, pausedReason: "no-author" });
    expect(after.createdBy).toBeUndefined();
    expect(routines.update(routine.id, { enabled: true })).toMatchObject({ enabled: false });
  });

  it("does not run now for another, who could take it over or not, and stays its author's", () => {
    const { editors, routines, webhooks, mine, made } = team();
    const routine = mine(), trigger = made();
    expect(() => routines.runNow(routine.id, undefined, ana)).toThrow(/author/);
    editors.delete(ANA);
    expect(() => routines.runNow(routine.id, undefined, ana)).toThrow(/author/);
    expect(() => webhooks.test(trigger.id, {}, ana)).toThrow(/author/);
    expect(() => webhooks.rotateSecret(trigger.id, ana)).toThrow(/author/);
    expect(routines.routineById(routine.id)!.createdBy).toBe(DIEGO);
  });
});

describe("an item the server made itself", () => {
  it("starts paused without an author and is never announced, however often it is checked", () => {
    const events: unknown[] = [];
    const authority = createAutomationAuthority({ people: { permissionsOf: () => null }, report: (event) => events.push(event) });
    const routines = new RoutineManager({ file: join(folder, `own-${++files}.json`), authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
    const made = routines.create({ ...input, enabled: true });
    authority.reconcile();
    authority.reconcile();
    expect(routines.routineById(made.id)).toMatchObject({ enabled: false, pausedReason: "no-author" });
    expect(events).toEqual([]);
  });
});

describe("the rest of a stopped turn", () => {
  function stopped(permissions: readonly ("routines.create" | "webhooks.create")[] | null = []) {
    const held = new Map([[DIEGO, permissions && new Set(permissions)]]);
    const authority = createAutomationAuthority({ people: { permissionsOf: (key) => held.get(key) ?? null }, level: () => "chat" });
    const routines = new RoutineManager({ file: join(folder, `c-${++files}.json`), authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
    return { held, authority, routines };
  }
  const rest = { person: DIEGO, continuation: true as const };

  it("needs no permission of its person, only that they are active", () => {
    const { held, authority, routines } = stopped();
    const made = routines.create({ ...input, enabled: true }, undefined, rest);
    expect(made).toMatchObject({ enabled: true, createdBy: DIEGO, continuation: true });
    authority.reconcile();
    expect(routines.routineById(made.id)!.enabled).toBe(true);
    held.set(DIEGO, null);
    authority.reconcile();
    expect(routines.routineById(made.id)).toMatchObject({ enabled: false, pausedReason: "author-inactive" });
  });

  it("is never made one by a request's words, and stays paused with no person", () => {
    const { routines } = stopped(["routines.create"]);
    expect(routines.create({ ...input, continuation: true } as typeof input, undefined, { person: DIEGO }).continuation).toBeUndefined();
    expect(routines.create({ ...input, enabled: true }, undefined, { person: "", continuation: true })).toMatchObject({ enabled: false, pausedReason: "no-author" });
  });

  it("becomes an ordinary routine once it is made to do something else", () => {
    const { held, routines } = stopped();
    const made = routines.create({ ...input, enabled: true }, undefined, rest);
    expect(() => routines.update(made.id, { prompt: "Something new every hour." }, undefined, { person: DIEGO })).toThrow(/permission/);
    held.set(DIEGO, new Set(["routines.create"]));
    const changed = routines.update(made.id, { prompt: "Something new every hour." }, undefined, { person: DIEGO })!;
    expect(changed.continuation).toBeUndefined();
  });
});

describe("an entry channel", () => {
  it("is paused with the reason while its author may not, and turned on again when they may", () => {
    let held: ReadonlySet<"webhooks.create" | "routines.create"> | null = new Set(["webhooks.create"]);
    const levels: Record<string, "chat" | "view"> = { a: "chat", b: "chat" }, seen: string[] = [];
    const authority = createAutomationAuthority({ people: { permissionsOf: () => held }, level: (_person, bot) => levels[bot]! });
    const item: AutomationItem = { id: "ch_1", name: "Orders", botId: "a", botIds: ["a", "b"], createdBy: DIEGO, enabled: true };
    authority.register({
      kind: "channel", list: () => [item], cancelQueued: () => {},
      pause: (_id, reason) => { Object.assign(item, { enabled: false, pausedReason: reason }); seen.push(reason); },
      resume: () => { item.enabled = true; delete item.pausedReason; seen.push("resumed"); },
    });
    held = new Set(["routines.create"]);
    expect(authority.check("channel", "ch_1")).toBe("author-lacks-permission");
    held = new Set(["webhooks.create"]);
    authority.reconcile();
    levels.b = "view";
    expect(authority.check("channel", "ch_1")).toBe("author-lacks-access");
    levels.b = "chat";
    held = null;
    authority.reconcile();
    expect(authority.check("channel", "ch_1")).toBe("author-inactive");
    expect(seen).toEqual(["author-lacks-permission", "resumed", "author-lacks-access", "author-inactive"]);
  });

  it("is not said to be running again when it stayed off for something else", () => {
    const told: string[] = [], authority = createAutomationAuthority({ people: { permissionsOf: () => new Set(["webhooks.create"] as const) }, report: ({ type }) => { told.push(type); } });
    const item: AutomationItem = { id: "ch_1", name: "Orders", botId: "a", createdBy: DIEGO, enabled: false, pausedReason: "author-lacks-access" };
    authority.register({ kind: "channel", list: () => [item], cancelQueued: () => {}, pause: () => {}, resume: () => { delete item.pausedReason; return false; } });
    authority.reconcile();
    expect(told).toEqual([]);
  });
});

describe("the item behind a run", () => {
  it("is named by its kind and id, whichever source holds it", () => {
    const authority = createAutomationAuthority({ people: { permissionsOf: () => new Set() } });
    const none = { pause: () => {}, resume: () => {}, cancelQueued: () => {} };
    authority.register({ ...none, kind: "routine", list: () => [{ id: "r1", name: "R", botId: "b", enabled: true }], runs: () => [{ id: "run1", routineId: "r1" }, { id: "run2", routineId: "hook1" }] });
    authority.register({ ...none, kind: "webhook", list: () => [{ id: "hook1", name: "H", botId: "b", enabled: true }] });
    expect(authority.subjectOfRun("run1")).toEqual({ kind: "routine", id: "r1" });
    expect(authority.subjectOfRun("run2")).toEqual({ kind: "webhook", id: "hook1" });
    expect(authority.subjectOfRun("gone")).toBeUndefined();
  });
});

describe("what hears of an automation going away", () => {
  it("is told when one is deleted or changes hands, not when it is edited", () => {
    const { authority, routines, webhooks } = setup();
    const gone: string[] = [];
    authority.onRemoved((id) => gone.push(id));
    const routine = routines.create(input, undefined, { person: DIEGO });
    routines.update(routine.id, { name: "Night" } as never, undefined, { person: DIEGO });
    expect(gone).toEqual([]);
    const made = webhooks.create(hook, { person: DIEGO }).webhook;
    routines.remove(routine.id);
    webhooks.remove(made.id);
    expect(gone).toEqual([routine.id, made.id]);
    expect(authority.subjectOf("unknown")).toBeUndefined();
  });

  it("is told when the author changes", () => {
    const { authority } = setup();
    const gone: string[] = [];
    authority.onRemoved((id) => gone.push(id));
    const item = { id: "r9", name: "R", botId: "bot", createdBy: DIEGO, enabled: true };
    authority.claim("routine", item, { createdBy: ANA });
    authority.claim("routine", item, { createdBy: ANA });
    expect(gone).toEqual(["r9"]);
  });

  it("names the subject of an item that is there", () => {
    const { authority, routines, webhooks } = setup();
    const routine = routines.create(input, undefined, { person: DIEGO });
    const made = webhooks.create(hook, { person: DIEGO }).webhook;
    expect(authority.subjectOf(routine.id)).toEqual({ kind: "routine", id: routine.id });
    expect(authority.subjectOf(made.id)).toEqual({ kind: "webhook", id: made.id });
  });
});

// A webhook or an app event is a way in from outside: wiring one to a bot takes edit on that bot, as a channel does.
describe("wiring a way in from outside to a bot", () => {
  function world() {
    const authority = createAutomationAuthority({ people: { permissionsOf: () => new Set(["routines.create", "webhooks.create"] as const) },
      level: (_person, botId) => (botId.startsWith("mine") ? "edit" : "chat") });
    const n = ++files;
    const webhooks = new WebhookManager({ file: join(folder, `in-${n}.json`), authority, botState: () => "ready", enqueue: () => ({ id: "run" }) });
    let remote = 0;
    const apps = new AppTriggerManager({
      file: join(folder, `in-a-${n}.json`), authority, service: () => ({ available: true }), botState: () => "ready",
      connectedApps: async () => ({ slack: { connected: true, accounts: [{ id: "account", status: "ACTIVE" }] } }),
      broker: { triggerTypes: async () => ({}), triggerType: async () => { remote++; return { slug: "SLACK_X", toolkit: "slack", name: "Message", description: "", config: {}, payload: {} }; },
        create: async () => ({ triggerId: "remote" }), setEnabled: async () => {}, remove: async () => {}, testEvent: async () => {},
        inventory: async () => ({ triggers: [], unbound: [], limits: { plan: "desktop", eventsPerDay: 1 }, usage: { eventsToday: 0 } }), poll: async () => ({ events: [], cursor: 0 }) },
      runs: { enqueue: () => ({ id: "run" }), merge: () => null, receipt: () => null, pending: () => 0, cancelQueued: () => {} },
    });
    const app = (botId: string, by: { person: string; viaBot?: true }) => apps.create({ botId, name: "Watch", prompt: "Read.", app: "slack", event: "SLACK_X" }, by);
    return { webhooks, apps, app, asked: () => remote };
  }
  const person = { person: DIEGO }, bot = { person: DIEGO, viaBot: true as const };

  it("takes edit on the bot, on screen and by a bot's turn", async () => {
    const { webhooks, apps, app, asked } = world();
    for (const by of [person, bot]) {
      expect(() => webhooks.create({ ...hook, botId: "theirs" }, by)).toThrow(/edit/);
      await expect(app("theirs", by)).rejects.toThrow(/edit/);
    }
    expect(webhooks.list()).toEqual([]);
    expect(apps.snapshot().triggers).toEqual([]);
    expect(asked(), "refused before the apps service is asked anything").toBe(0);
    expect(webhooks.create({ ...hook, botId: "mine" }, person).webhook.createdBy).toBe(DIEGO);
    await expect(app("mine", person)).resolves.toMatchObject({ createdBy: DIEGO });
  });

  it("takes edit on the new bot when an automation is pointed somewhere else, its own author included", () => {
    const { webhooks } = world();
    const made = webhooks.create({ ...hook, botId: "mine" }, person).webhook;
    expect(() => webhooks.update(made.id, { botId: "theirs" }, person)).toThrow(/edit/);
    expect(webhooks.list()[0]!.botId).toBe("mine");
    expect(webhooks.update(made.id, { botId: "mine-too" }, person)!.botId).toBe("mine-too");
    expect(webhooks.update(made.id, { name: "Renamed" }, person)!.name).toBe("Renamed");
  });
});

describe("deactivating the author while a turn of theirs is running", () => {
  it("interrupts the routine turn already running in their name", async () => {
    let active = true;
    const changes: Array<() => void> = [];
    const interrupted: string[] = [];
    const authority = createAutomationAuthority({
      people: { permissionsOf: () => (active ? new Set(["routines.create"] as const) : null) },
      level: () => "edit",
      watch: [(listener) => changes.push(listener)],
    });
    const routines = new RoutineManager({ file: join(folder, `running-${++files}.json`), authority, botState: () => "ready",
      createTask: () => ({ threadId: "t-running" }) as never, startTurn: async () => {},
      interruptTurn: async (_botId, threadId) => { interrupted.push(threadId); } });
    authority.register({ kind: "routine", list: () => routines.listRoutines(), pause: (id, reason) => routines.pauseForAuthority(id, reason),
      resume: (id) => routines.pauseForAuthority(id, undefined), cancelQueued: () => {} });
    const made = routines.create({ ...input, enabled: true }, undefined, { person: DIEGO });
    routines.runNow(made.id, undefined, { person: DIEGO });
    await routines.tick();
    expect(routines.listRuns()[0]).toMatchObject({ status: "running", threadId: "t-running" });

    active = false;
    for (const listener of changes) listener();

    expect(routines.listRoutines()[0]).toMatchObject({ enabled: false, pausedReason: "author-inactive" });
    expect(interrupted).toEqual(["t-running"]);
  });

  // A webhook's, app event's or channel's run is a routine run too, and pausing its item only drops what did not start.
  it("interrupts a webhook's running turn, and a run of a routine already off, when the permission goes", async () => {
    let allowed = true, thread = 0;
    const changes: Array<() => void> = [];
    const interrupted: string[] = [];
    const authority = createAutomationAuthority({
      people: { permissionsOf: () => new Set(allowed ? ["routines.create", "webhooks.create"] as const : []) },
      level: () => "edit",
      watch: [(listener) => changes.push(listener)],
    });
    const routines = new RoutineManager({ file: join(folder, `running-${++files}.json`), authority, botState: () => "ready",
      createTask: () => ({ threadId: `t-${++thread}` }) as never, startTurn: async () => {},
      interruptTurn: async (_botId, threadId) => { interrupted.push(threadId); } });
    const webhooks = new WebhookManager({ file: join(folder, `running-hooks-${files}.json`), authority, botState: () => "ready",
      enqueue: () => ({ id: "run" }) });
    const off = routines.create(input, undefined, { person: DIEGO });
    routines.runNow(off.id, undefined, { person: DIEGO });
    await routines.tick();
    const made = webhooks.create(hook, { person: DIEGO }).webhook;
    routines.enqueueWebhook({ webhookId: made.id, webhookName: made.name, botId: "other", deliveryId: "d1", receivedAt: 1, prompt: "Read.", runOn: "computer", createdBy: DIEGO });
    await routines.tick();
    expect(routines.listRuns().map((run) => run.status)).toEqual(["running", "running"]);

    allowed = false;
    for (const listener of changes) listener();

    expect(routines.listRuns().map((run) => run.status)).toEqual(["cancelled", "cancelled"]);
    expect(interrupted.sort()).toEqual(["t-1", "t-2"]);
  });
});

describe("what else loses its authority", () => {
  it("is asked at each check and told with the rest, and one that fails stops nothing", () => {
    const reports: unknown[] = [];
    const authority = createAutomationAuthority({ people: { permissionsOf: () => null }, report: (event) => reports.push(event) });
    let news = [{ kind: "agent-link" as const, id: "l1", name: "Ana → Billing", botId: "", author: DIEGO, reason: "author-inactive" as const }];
    authority.alsoWatch(() => { throw new Error("unreadable"); });
    authority.alsoWatch(() => news);
    authority.reconcile();
    news = [];
    authority.reconcile();
    expect(reports).toEqual([{ type: "paused", items: [expect.objectContaining({ kind: "agent-link", id: "l1" })] }]);
  });
});

describe("a check that a turn asked for through a messenger sets off", () => {
  it("sees what the author holds, not the little that turn may do", async () => {
    const { enterRequest, narrowedHere, narrowRequest } = await import("../request-context.ts");
    const authority = createAutomationAuthority({ people: { permissionsOf: () => new Set(["routines.create", "webhooks.create"] as const) }, level: (person) => (narrowedHere(person) ? "none" : "edit") });
    const routines = new RoutineManager({ file: join(folder, `narrow-${++files}.json`), authority, botState: () => "ready", createTask: () => null, startTurn: async () => {} });
    const { id } = routines.create({ ...input, enabled: true, schedule: { type: "once", at: Date.now() + 86_400_000 } }, undefined, { person: DIEGO });
    await Promise.resolve().then(() => {
      enterRequest("POST", "/api/internal/x");
      narrowRequest(DIEGO, () => {});
      authority.reconcile();
      expect(authority.check("routine", id)).toBeUndefined();
      expect(narrowedHere(DIEGO), "the turn itself stays narrowed").toBe(true);
    });
    expect(routines.routineById(id)).toMatchObject({ enabled: true });
    expect(routines.routineById(id)?.pausedReason).toBeUndefined();
  });
});
