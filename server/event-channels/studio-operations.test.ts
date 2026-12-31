import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { Mandate } from "../../shared/mandate.ts";
import { createEventChannelHost } from "../host/event-channel-host.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createStudioOperations, StudioRefusal } from "../studio/apply.ts";
import { createChanges } from "../studio/changes.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { fakeChannelHost } from "../testing/event-channel-host.ts";
import { testSession } from "../testing/session.ts";
import { eventChannelFamily } from "./studio-operations.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const cleanup: (() => unknown)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const undo of cleanup.splice(0).toReversed()) await undo(); });

const person = (name: string, ...permissions: Permission[]): RequestAuth => testSession({ email: `${name}@acme.test`, permissions });
const keyOf = (auth: RequestAuth): string => personKey((auth as Extract<RequestAuth, { kind: "session" }>).session);
const maker = person("maker", "webhooks.create"), second = person("second", "webhooks.create"), reader = person("reader", "webhooks.create"), stranger = person("stranger", "webhooks.create");
/** Manages the channels people talk through, and may make no entry channel. */
const messengers = person("messengers", "connectors.manage");
const LEVELS: Record<string, Record<string, "view" | "chat" | "edit">> = {
  [keyOf(maker)]: { a: "edit", b: "edit", c: "edit", seen: "chat" }, [keyOf(second)]: { a: "edit", b: "edit", c: "edit" }, [keyOf(reader)]: { a: "chat", b: "chat", c: "edit" }, [keyOf(messengers)]: { a: "edit", b: "edit", c: "edit" }, [keyOf(stranger)]: {},
};
const WRITES: Mandate = { classes: ["write"], native: "refused", outside: "refuse" };

function world({ slots = { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } } as Record<string, { bots: string[] }> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-event-studio-")), { db, close } = temporaryIdentity();
  cleanup.push(() => removeTempDir(dir), close);
  const bots: Record<string, { name: string }> = { a: { name: "Ana" }, b: { name: "Bia" }, c: { name: "Caio" }, seen: { name: "Seen" }, secret: { name: "HIDDEN" } }, lent = fakeChannelHost(Object.keys(bots));
  const host = createEventChannelHost({
    ...lent.deps, dataDir: dir, ingress: () => ({ available: true, baseUrl: "https://bots.example.com" }),
    visible: (auth) => ({ level: (id) => LEVELS[keyOf(auth)]![id] ?? "none", thread: () => true }), people: { permissionsOf: () => new Set<Permission>(["webhooks.create"]) }, level: (who, id) => LEVELS[who]?.[id] ?? "none",
    bot: (id) => (bots[id] ? { ...bots[id], ready: true, owner: null, open: false } : null),
  });
  cleanup.push(() => host.close());
  const { channels } = host, { id } = channels.create({ flow, slots, log: true, by: keyOf(maker) });
  channels.newSecret(id, "secret");
  const mandates = new Map<string, { mandate: Mandate; by: string }>(), failing = { give: false }, between = { looks: () => undefined as unknown }, changed = vi.fn<() => void>(), author = () => channels.get(id)!.author;
  const check = (_id: string, _mandate: Mandate, by: { person: string }) => { if (author() !== by.person) throw Object.assign(new Error("not yours"), { status: 403 }); };
  const service = createStudioOperations({
    families: [eventChannelFamily({
      channels, views: host.views, changes: host.changes, botName: (one) => bots[one]?.name ?? null, unitName: () => null, language: () => "en", changed,
      mandates: { get: (one) => { const given = mandates.get(one); return given && given.by === author() ? given.mandate : undefined; }, check, give(one, mandate, by) { if (failing.give) throw new Error("disk"); check(one, mandate, by); mandates.set(one, { mandate, by: by.person }); } },
    })],
    changes: createChanges(db), version: () => 1, personId: (key) => key, nodeName: () => null, asNow: (who) => { between.looks(); return who; },
  });
  const as = (auth: RequestAuth): StudioViewer => ({ person: keyOf(auth), auth, visible: { bot: (one: string) => LEVELS[keyOf(auth)]![one] !== undefined } as unknown as StudioViewer["visible"] });
  const yes = async (who: RequestAuth, operation: object) => service.apply(as(who), [operation], (await service.preview(as(who), [operation])).mark);
  const now = () => channels.get(id)!, at = () => ({ channel: id, revision: now().revision });
  const on = (state: "on" | "watching" = "on") => { channels.setState(id, state, undefined, keyOf(maker)); mandates.set(id, { mandate: WRITES, by: keyOf(maker) }); };
  const stored = () => JSON.stringify([channels.get(id), db.prepare("SELECT * FROM org_changes").all(), [...mandates]]);
  return { db, host, channels, id, bots, service, as, yes, now, at, on, stored, mandates, failing, between, changed, lent };
}
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code }; throw error; }
  throw new Error("it was not refused");
};
const LINK = { op: "link_event_channel", slot: "north-team", to: { bot: "c" }, mode: "replace" }, UNLINK = { op: "unlink_event_channel", slot: "north-team", from: { bot: "a" } }, TURN = { op: "turn_event_channel", to: "on", mandate: WRITES };

describe("who may", () => {
  it("is a person at the screen, and never a bot", async () => {
    const { service, as, at, stored } = world(), before = stored();
    for (const one of [LINK, UNLINK, TURN, { op: "fill_event_channel", slot: "north-team", was: null, to: null }]) expect(await refused(service.apply(as(maker), [{ ...at(), ...one }], undefined, { via: "bot", botId: "a" }))).toEqual({ status: 403, code: "wrong-path" });
    expect(stored()).toBe(before);
  });

  it("changes the channel: who does not see it is told there is none, and who only sees it is refused", async () => {
    const { service, as, at, stored } = world(), before = stored();
    for (const one of [LINK, UNLINK, TURN]) {
      const asked = [{ ...at(), ...one }];
      expect(await refused(service.preview(as(stranger), asked))).toEqual({ status: 404, code: "missing" });
      expect(await refused(service.preview(as(maker), [{ ...asked[0], channel: "ch_none" }]))).toEqual({ status: 404, code: "missing" });
      expect(await refused(service.preview(as(reader), asked))).toEqual({ status: 403, code: "denied" });
      expect(await refused(service.preview(as(messengers), asked)), "managing the other kind of channel gives nothing here").toEqual({ status: 403, code: "denied" });
    }
    expect(stored()).toBe(before);
  });

  it("edits the bot too: one they only see is refused, and one they do not see is not there", async () => {
    const { service, as, at } = world();
    expect(await refused(service.preview(as(maker), [{ ...at(), ...LINK, to: { bot: "seen" } }]))).toEqual({ status: 403, code: "denied" });
    expect(await refused(service.preview(as(maker), [{ ...at(), ...LINK, to: { bot: "secret" } }]))).toEqual({ status: 404, code: "missing" });
    expect(await refused(service.preview(as(maker), [{ ...at(), ...LINK, to: { bot: "gone" } }]))).toEqual({ status: 404, code: "missing" });
  });
});

describe("linking", () => {
  it("puts the bot in the slot, in place of who was there or beside them", async () => {
    const { yes, at, now, changed } = world();
    await yes(maker, { ...at(), ...LINK, mode: "share" });
    expect(now().slots["north-team"]).toEqual({ bots: ["a", "c"] });
    await yes(maker, { ...at(), ...LINK });
    expect(now().slots["north-team"]).toEqual({ bots: ["c"] });
    expect(changed).toHaveBeenCalledTimes(2);
    expect(await yes(maker, { ...at(), ...LINK, mode: "share" }), "it is there").toEqual({ change: null, undoable: false });
  });

  it("asks the yes the editor asks, in the same phrases, and does the same", async () => {
    const one = world(), other = world();
    one.on(); other.on();
    const edits = [{ slot: "north-team", to: { bots: ["c"] } }], { checkDraft } = await import("./draft.ts"), channel = other.now(), { lines, after } = checkDraft(channel, edits);
    const shown = await one.service.preview(one.as(maker), [{ ...one.at(), ...LINK }]);
    expect(shown.confirm).toBe(true);
    expect(shown.phrases).toEqual(expect.arrayContaining(other.host.changes.card(channel, { change: after! }, lines).asks));
    expect(await refused(one.service.apply(one.as(maker), [{ ...one.at(), ...LINK }]))).toEqual({ status: 409, code: "confirm" });
    await one.yes(maker, { ...one.at(), ...LINK });
    other.host.changes.save(channel, after!, keyOf(maker));
    expect([one.now().slots, one.now().revision, one.now().state, one.now().author]).toEqual([other.now().slots, other.now().revision, other.now().state, other.now().author]);
  });

  it("is refused before the yes when the channel in use would lack something, as the editor refuses it", async () => {
    const { service, as, at, on, lent, stored } = world();
    on();
    lent.seen.need = "missing";
    const before = stored(), asked = [{ ...at(), ...LINK }];
    expect(await refused(service.preview(as(maker), asked))).toEqual({ status: 409, code: "lacks" });
    expect(stored()).toBe(before);
  });

  it("is what the yes was to, also when something changed right before it was written", async () => {
    const { service, as, at, on, now, bots, between } = world();
    on();
    const asked = [{ ...at(), ...LINK }], { mark } = await service.preview(as(maker), asked);
    between.looks = () => { bots.c = { name: "Another" }; };
    expect(await refused(service.apply(as(maker), asked, mark))).toEqual({ status: 409, code: "changed" });
    expect(now().slots["north-team"]).toEqual({ bots: ["a"] });
  });

  it("knows no slot the flow does not have, and no older revision", async () => {
    const { service, as, at } = world();
    expect(await refused(service.preview(as(maker), [{ ...at(), ...LINK, slot: "nowhere" }]))).toEqual({ status: 404, code: "missing" });
    expect(await refused(service.preview(as(maker), [{ ...at(), ...LINK, revision: 9 }]))).toEqual({ status: 409, code: "stale" });
  });

  it("keeps nothing at a preview", async () => {
    const { service, as, at, on, stored, changed } = world();
    on();
    const before = stored();
    for (const one of [LINK, UNLINK, { ...TURN, to: "paused", mandate: undefined }]) await service.preview(as(maker), [{ ...at(), ...one }]);
    expect(stored()).toBe(before);
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("taking the line away", () => {
  it("leaves the others of the slot", async () => {
    const { yes, at, now } = world({ slots: { "north-team": { bots: ["a", "c"] }, "south-team": { bots: ["b"] } } });
    await yes(maker, { ...at(), ...UNLINK });
    expect(now().slots["north-team"]).toEqual({ bots: ["c"] });
  });

  it("of the last one says that the channel pauses, and pauses it", async () => {
    const { service, as, yes, at, now, on } = world();
    on();
    const seen = await service.preview(as(maker), [{ ...at(), ...UNLINK }]);
    expect([seen.confirm, seen.lines.join(" ")]).toEqual([true, expect.stringContaining("pauses")]);
    await yes(maker, { ...at(), ...UNLINK });
    expect([now().state, now().slots["north-team"]]).toEqual(["paused", undefined]);
  });

  it("is refused for a bot that is not there", async () => {
    const { service, as, at } = world();
    expect(await refused(service.preview(as(maker), [{ ...at(), ...UNLINK, from: { bot: "c" } }]))).toEqual({ status: 404, code: "missing" });
  });
});

describe("turning it on", () => {
  it("asks first what its bots may do alone, when nobody said it", async () => {
    const { service, as, yes, at, now, mandates, id } = world();
    expect(await refused(service.preview(as(maker), [{ ...at(), op: "turn_event_channel", to: "on" }]))).toEqual({ status: 409, code: "mandate" });
    await yes(maker, { ...at(), ...TURN });
    expect([now().state, mandates.get(id)]).toEqual(["on", { mandate: WRITES, by: keyOf(maker) }]);
    await yes(maker, { ...at(), op: "turn_event_channel", to: "paused" });
    await yes(maker, { ...at(), op: "turn_event_channel", to: "on" });
    expect(now().state, "it was said").toBe("on");
  });

  it("does not leave it on with what could not be written", async () => {
    const { yes, at, now, failing, mandates } = world();
    failing.give = true;
    for (const who of [maker, second]) {
      await expect(yes(who, { ...at(), ...TURN })).rejects.toThrow("disk");
      expect(now().state, "never on").not.toBe("on");
    }
    expect(mandates.size).toBe(0);
  });

  it("makes whoever turns it on answer for it, with what they said", async () => {
    const { service, as, yes, at, now, on, channels, id, mandates } = world();
    on();
    channels.setState(id, "paused");
    expect(await refused(service.preview(as(second), [{ ...at(), op: "turn_event_channel", to: "on" }])), "what the former said is not theirs").toEqual({ status: 409, code: "mandate" });
    await yes(second, { ...at(), ...TURN });
    expect([now().author, mandates.get(id)?.by]).toEqual([keyOf(second), keyOf(second)]);
  });

  it("keeps whom it may write to outside when it is turned on with a mandate that does not say, and takes it with nothing alone", async () => {
    const { yes, at, mandates, id } = world();
    const writeOutside = { to: "patients", reason: "they asked", source: { kind: "event" as const, field: "phone" }, perDay: 15 };
    const given = () => mandates.set(id, { mandate: { ...WRITES, writeOutside }, by: keyOf(maker) });
    given();
    await yes(maker, { ...at(), ...TURN });
    expect(mandates.get(id)!.mandate).toEqual({ ...WRITES, writeOutside });
    await yes(maker, { ...at(), ...TURN, to: "paused" });
    given();
    await yes(maker, { ...at(), ...TURN, mandate: null });
    expect(mandates.get(id)!.mandate.writeOutside).toBeUndefined();
  });

  it("only to watch wakes nobody, so it asks for no mandate", async () => {
    const { yes, at, now } = world();
    await yes(maker, { ...at(), op: "turn_event_channel", to: "watching" });
    expect(now().state).toBe("watching");
  });
});

describe("undoing", () => {
  it("gives the slot back, also after another part of the channel changed", async () => {
    const { service, as, yes, at, now } = world();
    const { change } = await yes(maker, { ...at(), ...LINK });
    await yes(maker, { ...at(), ...LINK, slot: "south-team", mode: "share" });
    await service.undo(as(maker), change!);
    expect(now().slots).toEqual({ "north-team": { bots: ["a"] }, "south-team": { bots: ["b", "c"] } });
  });

  it("does not put back a bot whoever undoes may not edit any more", async () => {
    const { service, as, yes, at, now } = world(), { change } = await yes(maker, { ...at(), ...LINK }), theirs = LEVELS[keyOf(maker)]!;
    theirs.a = "chat";
    try { expect(await refused(service.undo(as(maker), change!))).toEqual({ status: 403, code: "denied" }); } finally { theirs.a = "edit"; }
    expect(now().slots["north-team"]).toEqual({ bots: ["c"] });
  });

  it("goes over what it left there, and over nothing else", async () => {
    const { service, as, id, now } = world();
    expect(await refused(service.apply(as(maker), [{ op: "fill_event_channel", channel: id, slot: "north-team", was: { bots: ["c"] }, to: { bots: ["b"] } }]))).toEqual({ status: 409, code: "stale" });
    expect(now().slots["north-team"]).toEqual({ bots: ["a"] });
  });

  it("is refused once the slot changed", async () => {
    const { service, as, yes, at } = world(), { change } = await yes(maker, { ...at(), ...LINK });
    await yes(maker, { ...at(), ...LINK, to: { bot: "b" }, mode: "share" });
    expect(await refused(service.undo(as(maker), change!))).toEqual({ status: 409, code: "stale" });
  });

  it("of a pause for want of anyone gives the slot back, and says that it stays off", async () => {
    const { service, as, yes, at, now, on } = world();
    on();
    const { change } = await yes(maker, { ...at(), ...UNLINK });
    expect((await service.undo(as(maker), change!)).notice).toMatch(/paused/);
    expect([now().state, now().slots["north-team"]]).toEqual(["paused", { bots: ["a"] }]);
  });

  it("does not bring back a bot that is gone", async () => {
    const { service, as, yes, at, bots } = world(), { change } = await yes(maker, { ...at(), ...LINK });
    delete bots.a;
    expect(await refused(service.undo(as(maker), change!))).toEqual({ status: 409, code: "gone" });
  });

  it("of turning on turns it off", async () => {
    const { service, as, yes, at, now } = world(), { change } = await yes(maker, { ...at(), ...TURN });
    await service.undo(as(maker), change!);
    expect(now().state).toBe("paused");
  });

  it("is by ids: the history has no name and no secret", async () => {
    const { db, yes, at, channels, id } = world();
    await yes(maker, { ...at(), ...TURN });
    await yes(maker, { ...at(), ...LINK });
    const kept = JSON.stringify(db.prepare("SELECT * FROM org_changes").all());
    for (const text of ["Ana", "Caio", flow.name, channels.secret(id, "secret")!]) expect(kept).not.toContain(text);
  });
});
