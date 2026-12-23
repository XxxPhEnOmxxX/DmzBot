import { mkdtempSync, rmSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { fakeChannelHost } from "../testing/event-channel-host.ts";
import { channelParties, createEventChannelHost, type EventChannelHostDeps } from "./event-channel-host.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const cleanups: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12), toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] }); });
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); vi.useRealTimers(); });

function world(more: Partial<EventChannelHostDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-host-")), lent = fakeChannelHost(["a", "b"]);
  const host = createEventChannelHost({
    ...lent.deps, dataDir: dir, ingress: () => ({ available: true, baseUrl: "https://bots.example.com" }),
    visible: () => ({ bot: () => true, level: () => "edit" }), people: { permissionsOf: () => new Set(["webhooks.create"]) }, level: () => "edit", bot: () => ({ name: "Bot", ready: true, owner: null, open: false }), team: () => null, ...more,
  });
  cleanups.push(() => { host.close(); rmSync(dir, { recursive: true, force: true }); });
  const { id } = host.channels.create({ flow, slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true, by: "p_author" });
  host.channels.newSecret(id, "secret");
  host.channels.setState(id, "on");
  const send = (eventId: string, order: object = {}) => host.intake.take(id, { header: () => undefined, headers: [], body: { event: "OrderChanged", eventId, sentAt: "2026-12-23T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z", ...order } } });
  return { host, lent, id, send };
}

describe("the entry channels of a server", () => {
  it("make a run of what arrives, and stop it when a later event ends its subject", async () => {
    const { host, lent, id, send } = world();
    host.start();
    send("e1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lent.seen.runs).toMatchObject([{ webhookId: id, botId: "a", createdBy: "p_author", status: "queued" }]);
    send("e2", { status: "closed", updatedAt: "2026-12-23T12:01:00Z" });
    await vi.advanceTimersByTimeAsync(0);
    expect(lent.seen.runs[0]!.status).toBe("cancelled");
  });

  it("know whose a subject's conversation is, until it is deleted", async () => {
    const { host, lent, id, send } = world();
    host.start();
    send("e1");
    await vi.advanceTimersByTimeAsync(5_000);
    const { batchRef, subjectRef } = lent.seen.runs[0]!, thread = host.wake.threadOf({ id: "run-1", botId: "a", webhookId: id, batchRef: batchRef!, subjectRef: subjectRef! })!;
    expect(host.authorOf(thread)).toBe("p_author");
    lent.deps.deleteTasks("a", [thread]);
    expect(host.authorOf(thread)).toBeNull();
  });

  it("wake nobody once closed", async () => {
    const { host, lent, send } = world();
    host.start();
    send("e1");
    host.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lent.seen.runs).toEqual([]);
  });

  it("take a hidden bot for one that does not work", () => {
    const parties = channelParties({ bot: (id) => ({ name: id, hidden: id === "h" }), bots: [] }, () => new Map());
    expect([parties.bot("a")!.ready, parties.bot("h")!.ready]).toEqual([true, false]);
  });

  it("know a team by the key that stays when its department is renamed", () => {
    const departments = new Map([["Vendas", "team:1"]]), bots = [{ id: "a", section: "Vendas" }, { id: "b", section: "Suporte" }];
    const parties = channelParties({ bot: () => null, bots }, () => departments);
    expect([parties.team("team:1")?.name, parties.team("Vendas"), parties.members({ team: "team:1" })]).toEqual(["Vendas", null, ["a"]]);
    departments.delete("Vendas");
    departments.set("Comercial", "team:1");
    bots[0]!.section = "Comercial";
    expect([parties.team("team:1")?.name, parties.members({ team: "team:1" })]).toEqual(["Comercial", ["a"]]);
  });

  it("give no subject to a bot of a group that lacks what the flow needs", async () => {
    const { host, lent, id, send } = world({ need: (bot) => (bot === "a" ? "missing" : "allowed") });
    host.channels.revise(id, 1, { flow, slots: { "north-team": { bots: ["a", "b"] }, "south-team": { bots: ["b"] } }, log: true, by: "p_author" });
    host.start();
    send("e1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(lent.seen.runs.map(({ botId }) => botId)).toEqual(["b"]);
  });
});
