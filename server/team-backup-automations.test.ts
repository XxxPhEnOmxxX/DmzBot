import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { AppTriggerBroker } from "./app-trigger-broker.ts";
import { AppTriggerManager } from "./app-triggers.ts";
import { createAutomationAuthority } from "./host/automation-authority.ts";
import { exportAutomations, restoreAutomations } from "./team-backup-automations.ts";
import { WebhookManager } from "./webhooks.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-backup-ways-in-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const ADMIN = `p_${"a".repeat(22)}`, DIEGO = `p_${"d".repeat(22)}`;
let files = 0;

/** A server: who edits which bot, and a connected-apps service that says what it was asked to watch. */
function server(editors = [ADMIN], accounts = [{ id: "account-secret-id", status: "ACTIVE", alias: "work" }]) {
  const n = ++files, watched: unknown[] = [];
  const authority = createAutomationAuthority({
    people: { permissionsOf: (key) => (key === ADMIN || key === DIEGO ? new Set(["webhooks.create", "routines.create"] as const) : null) },
    level: (person) => (editors.includes(person) ? "edit" : "chat"),
  });
  const broker: AppTriggerBroker = {
    triggerTypes: async () => ({}),
    triggerType: async (slug) => slug === "SLACK_MESSAGE" ? { slug, toolkit: "slack", name: "Message", description: "", config: {}, payload: {} } : null,
    create: async (input) => { watched.push(input); return { triggerId: "remote-secret-id" }; },
    setEnabled: async () => {}, remove: async () => {}, testEvent: async () => {},
    inventory: async () => ({ triggers: [], unbound: [], limits: { plan: "desktop", eventsPerDay: 100 }, usage: { eventsToday: 0 } }),
    poll: async () => ({ events: [], cursor: 0 }),
  };
  const webhooks = new WebhookManager({ file: join(folder, `${n}-w.json`), authority, botState: () => "ready", enqueue: () => ({ id: "run" }) });
  const apps = new AppTriggerManager({
    file: join(folder, `${n}-a.json`), authority, broker, service: () => ({ available: true as const }),
    connectedApps: async () => ({ slack: { connected: true, accounts } }), botState: () => "ready" as const,
    runs: { enqueue: () => ({ id: "run" }), merge: () => null, receipt: () => null, pending: () => 0, cancelQueued: () => {} },
  });
  return { authority, webhooks, apps, watched };
}

async function exported() {
  const from = server([ADMIN, DIEGO]);
  const hook = from.webhooks.create({ name: "Leads", prompt: "Read the lead.", botId: "bot", payloadFilter: { kind: "lead" }, eventTypes: ["new"] }, { person: DIEGO });
  await from.apps.create({ botId: "bot", name: "Mentions", prompt: "Answer.", app: "slack", event: "SLACK_MESSAGE", filter: { text: "help" }, config: {} }, { person: DIEGO });
  const file = exportAutomations(from.webhooks.list(), from.apps.list(), new Set(["bot"]), new Set());
  return { from, hook, file: JSON.parse(JSON.stringify(file)) as typeof file };
}

describe("webhooks and app events in a team backup", () => {
  it("carries what they do and whose they are, and nothing that opens them", async () => {
    const { from, hook, file } = await exported();
    expect(file.webhooks).toEqual([expect.objectContaining({ name: "Leads", prompt: "Read the lead.", botId: "bot", createdBy: DIEGO, eventTypes: ["new"] })]);
    expect(file.appEvents).toEqual([expect.objectContaining({ name: "Mentions", app: "slack", event: "SLACK_MESSAGE", accountLabel: "work", createdBy: DIEGO })]);
    const text = JSON.stringify(file);
    for (const field of ["secret", "secretHash", "sealedSecret", "endpointId", "accountId", "remote", "preferredThreadId", "resultsThreadId", "sourceThreadId", "deliveryCount", "received", "mandate"]) {
      expect(text).not.toContain(`"${field}"`);
    }
    const stored = from.webhooks.list()[0]!;
    for (const value of [hook.secret, stored.endpointId, "account-secret-id", "remote-secret-id"]) expect(text).not.toContain(value);
  });

  it("says only how many stayed out with their bot", async () => {
    const { from } = await exported();
    expect(exportAutomations(from.webhooks.list(), from.apps.list(), new Set(), new Set())).toEqual({ elsewhere: 2 });
  });

  it("gives them back off, to their author, with a new address and nothing watching", async () => {
    const { from, file } = await exported();
    const to = server();
    const result = await restoreAutomations(to, file, new Map([["bot", "new-bot"]]), new Map(), { person: ADMIN });
    expect(result).toMatchObject({ restored: 2, refused: 0 });
    for (const item of [...to.webhooks.list(), ...to.apps.list()]) {
      expect(item).toMatchObject({ botId: "new-bot", createdBy: DIEGO, enabled: false, pausedReason: "awaiting-author" });
    }
    expect(to.webhooks.list()[0]!.endpointId).not.toBe(from.webhooks.list()[0]!.endpointId);
    expect(to.watched).toEqual([]);
    expect(result.held.map((one) => [one.kind, one.items.length])).toEqual([["webhook", 1], ["app", 1]]);
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("gives back waiting for its author one whose words nobody confirmed", async () => {
    const from = server([ADMIN, DIEGO]), to = server();
    from.webhooks.create({ name: "Leads", prompt: "Read the lead.", botId: "bot" }, { person: DIEGO, viaBot: true, unconfirmed: true });
    from.webhooks.create({ name: "Mine", prompt: "Read mine.", botId: "bot" }, { person: ADMIN, viaBot: true, unconfirmed: true });
    await from.apps.create({ botId: "bot", name: "Mentions", prompt: "Answer.", app: "slack", event: "SLACK_MESSAGE", config: {} }, { person: DIEGO, viaBot: true, unconfirmed: true });
    const file = exportAutomations(from.webhooks.list(), from.apps.list(), new Set(["bot"]), new Set());
    await restoreAutomations(to, JSON.parse(JSON.stringify(file)), new Map([["bot", "new-bot"]]), new Map(), { person: ADMIN });
    expect([...to.webhooks.list(), ...to.apps.list()].map(({ unconfirmed }) => unconfirmed)).toEqual([true, true, true]);
  });

  it("leaves off, to whoever restores, one whose author is nobody, and takes no marker from the file", async () => {
    const { file } = await exported();
    const to = server();
    file.webhooks![0] = { ...file.webhooks![0]!, createdBy: "someone@example.com", enabled: true, restored: true, pausedReason: undefined, id: "chosen", secretHash: "x" } as never;
    file.appEvents = [{ ...file.appEvents![0]!, createdBy: undefined, enabled: true, restored: true } as never];
    await restoreAutomations(to, file, new Map([["bot", "new-bot"]]), new Map(), { person: ADMIN });
    for (const item of [...to.webhooks.list(), ...to.apps.list()]) expect(item).toMatchObject({ createdBy: ADMIN, enabled: false });
    expect(to.webhooks.list()[0]!.id).not.toBe("chosen");
    expect(to.watched).toEqual([]);
  });

  it("refuses one by one what creating it would refuse, and keeps the rest", async () => {
    const { file } = await exported();
    const to = server(), [hook] = file.webhooks!, [event] = file.appEvents!;
    file.webhooks = [{ ...hook!, name: "" }, { ...hook!, botId: "unknown" }, { ...hook!, maxPendingRuns: 1_000_000 }, hook!];
    file.appEvents = [{ ...event!, event: "NOT_AN_EVENT" }, { ...event!, app: "nowhere" }, { ...event!, prompt: "x".repeat(100_000) }, event!];
    const result = await restoreAutomations(to, file, new Map([["bot", "new-bot"]]), new Map(), { person: ADMIN });
    expect(result).toMatchObject({ restored: 2, refused: 6 });
    expect([to.webhooks.list().length, to.apps.list().length]).toEqual([1, 1]);
  });

  it("starts watching a restored app event only when its author, who edits the bot, turns it on", async () => {
    const { file } = await exported();
    const to = server([ADMIN, DIEGO], [{ id: "here", status: "ACTIVE", alias: "work" }]);
    await restoreAutomations(to, file, new Map([["bot", "new-bot"]]), new Map(), { person: ADMIN });
    const { id } = to.apps.list()[0]!;
    await expect(to.apps.update(id, { enabled: true }, {}, { person: ADMIN })).rejects.toThrow(/author/);
    await to.apps.update(id, { name: "Renamed" }, {}, { person: DIEGO });
    expect(to.watched).toEqual([]);
    await to.apps.update(id, { enabled: true }, {}, { person: DIEGO });
    expect(to.watched).toEqual([expect.objectContaining({ connectedAccountId: "here" })]);
    expect(to.apps.get(id)).toMatchObject({ enabled: true, accountId: "here" });
  });

  it("keeps it off, saying to connect the app, while there is no account", async () => {
    const { file } = await exported();
    const to = server([ADMIN, DIEGO], []);
    await restoreAutomations(to, file, new Map([["bot", "new-bot"]]), new Map(), { person: ADMIN });
    const { id } = to.apps.list()[0]!;
    await expect(to.apps.update(id, { enabled: true }, {}, { person: DIEGO })).rejects.toThrow(/not connected/);
    expect(to.apps.get(id)).toMatchObject({ enabled: false, pausedReason: "awaiting-author" });
    expect(to.watched).toEqual([]);
  });
});
