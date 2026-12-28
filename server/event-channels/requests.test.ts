import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { channelCatalog } from "./catalog.ts";
import { channelGuide } from "./guide.ts";
import { REQUEST_KEEP_MS } from "./request-rows.ts";
import { type Asker, type ChannelRequests, createChannelRequests, type RequestOutcome, type Unready } from "./requests.ts";
import { CHANNELS_DB_FILE, type EventChannels, openEventChannels } from "./store.ts";

const load = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const ask: Asker = { person: "ana", bot: "helper", thread: "t1", outside: false };
const slots = { sales: { bots: ["a"] }, press: { bots: ["b"] } };
let dir = "", store: EventChannels, requests: ChannelRequests, unready: Unready[] = [], clock = 0;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dmz-channel-requests-"));
  unready = [];
  clock = Date.UTC(2026, 11, 23);
  open();
});
function open(): void {
  store = openEventChannels(dir, { now: () => clock });
  requests = createChannelRequests(store, { readiness: () => unready, now: () => clock });
}
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

const draft = () => store.create({ flow: load("contact-form"), slots, log: true, by: "ana" }).id;
const asked = (outcome: RequestOutcome) => { if (outcome.is !== "asks") throw new Error(JSON.stringify(outcome)); return outcome.request; };
const at = (id: string) => store.get(id)!.revision;
function on(): string {
  const id = draft();
  requests.answer(asked(requests.turnOn(ask, id, at(id), "on")).id, "ana", true);
  expect(store.get(id)!.state).toBe("on");
  return id;
}
const change = (id: string, ...edits: unknown[]) => requests.change(ask, { channel: id, revision: at(id), edits });
const louder = { set: "call", options: { perMinute: 6 } }, quieter = { set: "call", options: { perMinute: 4 } };

describe("what a bot changes in a channel", () => {
  it("creates one from edits, and says everything that is wrong at once", () => {
    const { nodes, links } = load("contact-form");
    const edits = [{ channel: { name: "Form" } }, ...nodes.map((add) => ({ add })), ...links.map((link) => ({ link })), { slot: "sales", to: { bots: ["a"] } }];
    const made = requests.change(ask, { edits });
    expect(made).toMatchObject({ is: "done", revision: 1 });
    expect(store.get((made as { channel: string }).channel)).toMatchObject({ state: "draft", author: "ana", flow: { name: "Form" }, slots: { sales: { bots: ["a"] } } });
    expect(requests.change(ask, { edits: [{ add: { id: "x", type: "nothing" } }, { link: ["x", "y"] }] })).toMatchObject({ is: "refused", why: "invalid", problems: expect.arrayContaining([expect.objectContaining({ node: "x" })]) });
    expect(store.list()).toHaveLength(1);
  });

  it("changes a node, keeps the rest, and refuses a revision that is no longer the current one", () => {
    const id = draft();
    expect(change(id, { set: "call", options: { perMinute: 7, distribute: null } })).toMatchObject({ is: "done", revision: 2 });
    const call = store.get(id)!.flow.nodes.find((node) => node.id === "call")!;
    expect(call).toMatchObject({ perMinute: 7, instructions: "Draft an answer." });
    expect(call).not.toHaveProperty("distribute");
    expect(requests.change(ask, { channel: id, revision: 1, edits: [quieter] })).toMatchObject({ is: "refused", why: "stale" });
  });

  it("writes nothing when one of the edits is wrong", () => {
    const id = draft();
    expect(change(id, quieter, { set: "nowhere", options: { ms: 1 } })).toMatchObject({ is: "refused", why: "invalid", problems: [{ node: "nowhere" }] });
    expect(at(id)).toBe(1);
  });

  it("waits for its author's yes on the web when a messenger's words wrote it, until the card that shows all of it or their confirmation", () => {
    const far: Asker = { ...ask, unconfirmed: true }, { nodes, links } = load("contact-form");
    const waits = (id: string) => store.get(id)!.unconfirmed === true;
    const made = requests.change(far, { edits: [...nodes.map((add) => ({ add })), ...links.map((link) => ({ link })), { slot: "sales", to: { bots: ["a"] } }, { slot: "press", to: { bots: ["b"] } }] });
    const id = (made as { channel: string }).channel;
    expect(waits(id)).toBe(true);
    change(id, quieter);
    expect(waits(id), "a change asked on the web confirms nothing else").toBe(true);
    requests.answer(asked(requests.turnOn(far, id, at(id), "watch")).id, "ana", true);
    expect([store.get(id)!.state, waits(id)], "the card to watch confirms nothing").toEqual(["watching", true]);
    requests.answer(asked(requests.turnOn(far, id, at(id), "on")).id, "ana", true);
    expect([store.get(id)!.state, waits(id)]).toEqual(["on", false]);

    requests.answer(asked(requests.change(far, { channel: id, revision: at(id), edits: [louder] })).id, "ana", true);
    expect(waits(id), "that card shows only what changes").toBe(true);
    store.close();
    open();
    expect(waits(id), "after a restart").toBe(true);
    const { flow, slots: kept, log } = store.get(id)!;
    store.revise(id, at(id), { flow, slots: kept, log, by: "bea", unconfirmed: false });
    expect(waits(id), "another person saved it as it was").toBe(true);
    expect(() => store.confirm(id, at(id), "bea")).toThrow(/author/);
    expect(() => store.confirm(id, at(id) - 1, "ana")).toThrow(/changed/);
    store.confirm(id, at(id), "ana");
    expect(waits(id)).toBe(false);

  });

  it("is confirmed by another person who saves it changed, and answers for it from then on", () => {
    const id = store.create({ flow: load("contact-form"), slots, log: true, by: "ana", unconfirmed: true }).id, { flow, log } = store.get(id)!;
    store.revise(id, at(id), { flow: { ...flow, name: "Read by Bea" }, slots, log, by: "bea", unconfirmed: false });
    expect(store.get(id)).toMatchObject({ author: "bea" });
    expect(store.get(id)).not.toHaveProperty("unconfirmed");
  });

  it("keeps every channel of a file from before the mark, and none of them waits", () => {
    const id = draft();
    store.close();
    const old = new DatabaseSync(join(dir, CHANNELS_DB_FILE));
    old.exec("ALTER TABLE channels DROP COLUMN unconfirmed; ALTER TABLE requests DROP COLUMN unconfirmed");
    old.close();
    open();
    expect(store.get(id)).toMatchObject({ id, author: "ana" });
    expect(store.get(id)).not.toHaveProperty("unconfirmed");
    expect(asked(requests.turnOn({ ...ask, unconfirmed: true }, id, at(id), "on"))).toMatchObject({ unconfirmed: true });
  });

  it("is refused in a turn an outside event started, pausing included", () => {
    const id = on(), outside = { ...ask, outside: true };
    for (const outcome of [
      requests.change(outside, { channel: id, revision: at(id), edits: [quieter] }), requests.turnOn(outside, id, at(id), "watch"),
      requests.pause(outside, id), requests.remove(outside, id, "channel"),
    ]) expect(outcome).toEqual({ is: "refused", why: "outside" });
    expect(store.get(id)!.state).toBe("on");
  });
});

describe("what a person confirms", () => {
  it("is turning it on, with every personal or text field its notice carries", () => {
    const id = draft(), request = asked(requests.turnOn(ask, id, 1, "on"));
    expect(request.lines).toEqual([{ case: "connect" }, { case: "personal", node: "call", option: "fields", name: "words" }]);
    expect(store.get(id)).toMatchObject({ state: "draft", connected: false });
    expect(requests.answer(request.id, "bia", true)).toMatchObject({ is: "done" });
    expect(store.get(id)).toMatchObject({ state: "on", connected: true });
  });

  it.each([
    ["destination", { slot: "sales", to: { bots: ["c"] } }],
    ["personal", { set: "call", options: { fields: ["topic", "words", "phone"] } }],
    ["loosen", louder],
  ])("is a change of the case %s on a channel that is on, and on a paused one", (which, edit) => {
    const id = on();
    for (const pause of [false, true]) {
      if (pause) requests.pause(ask, id);
      const before = at(id), request = asked(change(id, edit));
      expect(request.lines.map((line) => line.case)).toContain(which);
      expect(at(id)).toBe(before);
      requests.answer(request.id, "ana", false);
    }
    const request = asked(change(id, edit));
    expect(requests.answer(request.id, "ana", true)).toMatchObject({ is: "done" });
    expect(store.revisions(id)[0]).toMatchObject({ by: "ana", card: request.id });
  });

  it("is deleting it, or its history", () => {
    const id = on();
    expect(asked(requests.remove(ask, id, "history")).lines).toEqual([{ case: "delete", name: "history" }]);
    requests.answer(asked(requests.remove(ask, id, "channel")).id, "ana", true);
    expect(store.get(id)).toBeNull();
    const never = draft();
    expect(requests.remove(ask, never, "channel")).toMatchObject({ is: "done" });
  });

  it("is not a change that tightens, nor a pause, nor going back on from one", () => {
    const id = on();
    expect(change(id, quieter)).toMatchObject({ is: "done" });
    expect(requests.pause(ask, id)).toMatchObject({ is: "done" });
    expect(requests.turnOn(ask, id, at(id), "on")).toMatchObject({ is: "done" });
    expect(store.get(id)!.state).toBe("on");
  });

  it("is asked again to go from only watching to on, also through a pause", () => {
    const id = draft();
    requests.answer(asked(requests.turnOn(ask, id, 1, "watch")).id, "ana", true);
    expect(store.get(id)!.state).toBe("watching");
    expect(requests.turnOn(ask, id, 1, "on")).toMatchObject({ is: "asks" });
    requests.pause(ask, id);
    expect(requests.turnOn(ask, id, 1, "on")).toMatchObject({ is: "asks" });
  });

  it("is not an edit while it only collects a sample, and turning it on shows everything", () => {
    const id = draft();
    expect(asked(requests.turnOn(ask, id, 1, "collect")).lines).toEqual([{ case: "connect" }]);
    requests.answer(requests.pending(id)[0]!.id, "ana", true);
    expect(store.get(id)).toMatchObject({ state: "draft", connected: true });
    expect(change(id, louder)).toMatchObject({ is: "done" });
    expect(store.get(id)).toMatchObject({ state: "draft", connected: true });
    expect(asked(requests.turnOn(ask, id, at(id), "on")).lines.map((line) => line.case)).toEqual(["connect", "personal"]);
    expect(asked(requests.remove(ask, id, "channel")).lines).toHaveLength(1);
  });

  it("is an edit once it has only watched, also through a pause", () => {
    const id = draft();
    requests.answer(asked(requests.turnOn(ask, id, 1, "watch")).id, "ana", true);
    expect(change(id, louder)).toMatchObject({ is: "asks" });
    requests.pause(ask, id);
    expect(change(id, louder)).toMatchObject({ is: "asks" });
  });

  it("collects without asking whether it could be turned on, and never from a channel that asks its system", () => {
    const id = draft(), poll = store.create({ flow: load("poll-orders"), slots: {}, log: true, by: "ana" }).id;
    unready = [{ code: "no-bot" }];
    expect(requests.turnOn(ask, id, 1, "collect")).toMatchObject({ is: "asks" });
    expect(requests.turnOn(ask, poll, 1, "collect")).toEqual({ is: "refused", why: "state" });
  });

  it("outlives a restart, holds set-up only and ends after a week", () => {
    const id = on(), request = asked(change(id, louder));
    store.close();
    open();
    expect(requests.pending(id)).toEqual([request]);
    expect(Object.keys(request).sort()).toEqual(["asks", "at", "by", "channel", "id", "lines", "revision"]);
    clock += REQUEST_KEEP_MS;
    expect(requests.pending(id)).toEqual([]);
    expect(requests.answer(request.id, "ana", true)).toEqual({ is: "refused", why: "gone" });
    store.sweep();
    clock -= REQUEST_KEEP_MS;
    expect(requests.pending(id)).toEqual([]);
  });

  it("takes the place of what the same conversation asked before, and not of another's", () => {
    const id = on(), first = asked(change(id, louder)), second = asked(change(id, { set: "call", options: { perMinute: 8 } }));
    const other = asked(requests.change({ ...ask, thread: "t2" }, { channel: id, revision: at(id), edits: [louder] }));
    expect(requests.pending(id).map((one) => one.id)).toEqual([second.id, other.id]);
    expect(requests.answer(first.id, "ana", true)).toEqual({ is: "refused", why: "gone" });
  });

  it("expires when the channel changes first, and is answered once", () => {
    const id = on(), request = asked(change(id, louder));
    change(id, quieter);
    expect(requests.pending(id)).toEqual([]);
    expect(requests.answer(request.id, "ana", true)).toEqual({ is: "refused", why: "gone" });
    const again = asked(change(id, louder));
    requests.answer(again.id, "ana", false);
    expect(requests.answer(again.id, "ana", true)).toEqual({ is: "refused", why: "gone" });
    expect(store.get(id)!.flow.nodes.find((node) => node.id === "call")!.perMinute).toBe(4);
  });

  it("is not asked for a channel that cannot be turned on yet, and is checked again when answered", () => {
    const id = draft();
    unready = [{ code: "no-bot", slot: "sales" }];
    expect(requests.turnOn(ask, id, 1, "on")).toEqual({ is: "refused", why: "unready", unready });
    unready = [];
    const request = asked(requests.turnOn(ask, id, 1, "on"));
    unready = [{ code: "no-bot", slot: "sales" }];
    expect(requests.answer(request.id, "ana", true)).toMatchObject({ is: "refused", why: "unready" });
    expect(store.get(id)).toMatchObject({ state: "draft", connected: false });
  });

  it("never holds a secret", () => {
    const id = draft(), request = asked(requests.turnOn(ask, id, 1, "on"));
    const outcome = requests.answer(request.id, "ana", true), secret = store.secret(id, "secret")!;
    expect(secret.length).toBeGreaterThan(20);
    expect(JSON.stringify([request, outcome, requests.pending(id)])).not.toContain(secret);
  });
});

describe("the guide", () => {
  it("has a line for every entry of the catalog, and the detail of the one asked for", () => {
    const all = channelGuide(), entries = Object.values(channelCatalog().lists).flat();
    for (const { name, guide } of entries) { expect(all).toContain(guide.line); expect(channelGuide(name)).toContain(guide.detail); }
    expect(Buffer.byteLength(all)).toBeLessThanOrEqual(4_000);
  });

  it("tells the bot to ask for the wait and the idle time", () => {
    expect(channelGuide()).toMatch(/ask the person[^.]*wait[^.]*idle/i);
  });

  it("tells of a step's name, and asks for a time in the unit the flow keeps", () => {
    expect(channelGuide()).toMatch(/Any node may take a "name"/);
    expect(channelGuide("wait")).toContain("ms: number");
    expect(channelGuide() + channelGuide("wait")).not.toContain("duration");
  });
});
