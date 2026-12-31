import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Mandate } from "../../shared/mandate.ts";
import { MESSENGER_PERMISSIONS, ORDER_ONLY, type StartRule } from "../../shared/messengers.ts";
import { withTransaction } from "../identity/db.ts";
import { createMessengers } from "../identity/messengers.ts";
import { createOrg } from "../identity/org.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import "../server-line-packs.ts";
import { createStudioOperations, StudioRefusal } from "../studio/apply.ts";
import { createChanges } from "../studio/changes.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { openMessengers } from "./db.ts";
import { heldBy, messengerFamily } from "./operations.ts";
import { markOf, type OfferedTemplate } from "./templates.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const MANDATE: Mandate = { classes: ["write"], native: "refused", outside: "refuse" };
const COMPANY = { at: "company" } as const;

function fixture({ language }: { language?: string } = {}) {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const [admin, lia] = [["admin@acme.test", "admin"], ["lia@acme.test", "member"]].map(([email, profile]) => activePerson(db, email!, profile!).id) as [string, string];
  const ids = new Map([admin, lia].map((id) => [personKeyOf(id), id]));
  const bots: Record<string, { name: string; owner: string | null; own: boolean }> = {
    quotes: { name: "Quotes", owner: admin, own: false }, deliveries: { name: "Deliveries", owner: null, own: false }, "of-lia": { name: "Lia's", owner: lia, own: true },
  };
  const address = { gone: false }, hidden = new Set<string>(), owners = new Map<string, number>(), offered: { now: OfferedTemplate[] | null } = { now: [] };
  const org = createOrg(db), messengers = createMessengers(db, org.read), changes = createChanges(db);
  messengers.judgeWith({
    bot: (id) => bots[id] ?? null, ownBotOf: (person) => Object.keys(bots).find((id) => bots[id]!.own && bots[id]!.owner === person) ?? null,
    gaps: (kind) => kind === "simulated" ? {} : kind === "mute" ? { media: "no-media" } : null,
  });
  const disconnect = vi.fn(async (_id: string): Promise<{ stays: boolean; address?: true }> => ({ stays: false })), changed = vi.fn(), waiting = { links: new Set<string>(), all: false }, letLink = vi.fn(), letAll = vi.fn();
  const phones = { at: "ok" as "ok" | "off" | "no", had: new Set<string>(), add: vi.fn((_by: string, _channel: string, _name: string, phone: string) => { phones.had.add(phone); }) };
  const starting = { held: (link: string) => (waiting.links.has(link) ? "same-text" as const : null), heldAfterRestore: () => waiting.all, letLink, letAll };
  const service = createStudioOperations({
    families: [messengerFamily({
      messengers, disconnect, changed, starting, phones: { reach: () => phones.at, known: (_channel: string, phone: string) => phones.had.has(phone), add: phones.add }, transaction: (work) => withTransaction(db, work), personId: (key) => ids.get(key)!,
      unreachable: (kind) => kind === "simulated" && address.gone, held: () => owners, offered: () => offered.now, names: { bot: (id) => bots[id]?.name ?? null, unit: () => "Sales team" }, language: () => language,
    })],
    asNow: (who) => who, nodeName: () => null, changes, version: () => 1, personId: (key) => ids.get(key)!,
  });
  const caller = (id: string): StudioViewer => ({
    person: personKeyOf(id), auth: { kind: "session", session: { id: "s", userId: id } } as unknown as RequestAuth,
    visible: { bot: (one: string) => !hidden.has(one) } as unknown as StudioViewer["visible"],
  });
  const boss = caller(admin), member = caller(lia);
  /** Previews and applies with the yes of what was shown. */
  const yes = async (who: StudioViewer, operation: object) => service.apply(who, [operation], (await service.preview(who, [operation])).mark);
  const shared = (kind = "simulated") => messengers.add(admin, { kind, name: "Front desk", place: COMPANY, default: { bot: "quotes" } });
  const personal = () => messengers.add(lia, { kind: "simulated", name: "Mine", place: { at: "bot", id: "of-lia" } });
  const stored = () => ["messenger_channels", "messenger_links", "org_changes", "audit", "settings"].map((table) => JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all()));
  const only = () => messengers.channels()[0]!;
  const secondBoss = () => { const { id } = activePerson(db, "second@acme.test", "admin"); ids.set(personKeyOf(id), id); return caller(id); };
  return { db, admin, lia, boss, member, secondBoss, messengers, service, yes, shared, personal, stored, org: { db, org }, ids, caller, only, address, hidden, owners, offered, disconnect, changed, waiting, letLink, letAll, phones };
}
const refused = async (work: Promise<unknown>) => {
  try { await work; } catch (error) { if (error instanceof StudioRefusal) return { status: error.status, code: error.code, preview: error.preview }; throw error; }
  throw new Error("it was not refused");
};

describe("the path", () => {
  it("is the screen alone: a bot is refused every operation, whoever it works for", async () => {
    const { service, shared, boss, member, stored, messengers } = fixture(), channel = shared(), link = messengers.linksOf(channel.id)[0]!.id;
    const at = { channel: channel.id, revision: 1 }, before = stored();
    const operations = [
      { op: "add_channel", kind: "simulated", name: "x", place: COMPANY, bot: { bot: "quotes" } }, { op: "change_channel", ...at, name: "y" }, { op: "remove_channel", ...at },
      { op: "link_bot", ...at, to: { bot: "deliveries" } }, { op: "change_link", ...at, link, permissions: [] }, { op: "unlink_bot", ...at, link },
      { op: "set_channel_policy", policy: "forbid", was: "allow" }, { op: "resume_link_starts", ...at, link }, { op: "release_starts" }, { op: "set_channel_templates", ...at, templates: [] }, { op: "add_contact", channel: channel.id, name: "Rui", phone: "+5511955550101" },
    ];
    // An automation's turn is of the person it answers for, so it comes as one of these two.
    for (const who of [boss, member]) for (const operation of operations) {
      expect(await refused(service.preview(who, [operation], "bot")), operation.op).toMatchObject({ status: 403, code: "wrong-path" });
      expect(await refused(service.apply(who, [operation], undefined, { via: "bot", botId: "quotes" })), operation.op).toMatchObject({ status: 403, code: "wrong-path" });
    }
    expect(stored()).toEqual(before);
  });
});

describe("a preview", () => {
  it("keeps nothing and tells nobody", async () => {
    const { service, shared, boss, stored, changed, disconnect } = fixture(), channel = shared(), before = stored();
    await service.preview(boss, [{ op: "add_channel", kind: "simulated", name: "Another", place: COMPANY, bot: { bot: "quotes" } }]);
    await service.preview(boss, [{ op: "remove_channel", channel: channel.id, revision: 1 }]);
    await service.preview(boss, [{ op: "set_channel_policy", policy: "forbid", was: "allow" }]);
    expect(stored()).toEqual(before);
    expect(changed).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("speaks the person's language", async () => {
    const { service, shared, boss } = fixture({ language: "pt-br" }), channel = shared();
    const { lines } = await service.preview(boss, [{ op: "remove_channel", channel: channel.id, revision: 1 }]);
    expect(lines.join(" ")).toContain("canal");
  });
});

describe("adding and changing a channel", () => {
  it("refuses a kind the service of which could not call this server, and keeps nothing", async () => {
    const { service, boss, address, stored } = fixture(), before = stored();
    address.gone = true;
    expect(await refused(service.preview(boss, [{ op: "add_channel", kind: "simulated", name: "Front desk", place: COMPANY, bot: { bot: "quotes" } }]))).toMatchObject({ status: 409, code: "address" });
    expect(await refused(service.apply(boss, [{ op: "add_channel", kind: "simulated", name: "Front desk", place: COMPANY, bot: { bot: "quotes" } }]))).toMatchObject({ status: 409, code: "address" });
    expect(stored()).toEqual(before);
  });

  it("asks no yes, and undoing takes the channel away while nobody touched it", async () => {
    const { service, boss, messengers, only, changed, disconnect } = fixture();
    const done = await service.apply(boss, [{ op: "add_channel", kind: "simulated", name: "Front desk", place: COMPANY, bot: { bot: "quotes" } }]);
    expect(done).toEqual({ change: expect.any(String), undoable: true });
    expect(only()).toMatchObject({ name: "Front desk", on: false });
    expect(changed).toHaveBeenCalledTimes(1);
    const { id } = only();
    await service.undo(boss, done.change!);
    expect(messengers.channels()).toEqual([]);
    expect(disconnect.mock.calls).toEqual([[id]]);
  });

  it("goes back to the name, the place and the default of before", async () => {
    const { service, boss, admin, shared, messengers, only } = fixture(), { id } = shared();
    const second = messengers.link(admin, id, 1, { bot: "deliveries" }), before = messengers.channel(id)!, first = messengers.linksOf(id)[0]!.id;
    const done = await service.apply(boss, [{ op: "change_channel", channel: id, revision: 2, name: "Counter", default: second.id }]);
    expect(only()).toMatchObject({ name: "Counter", revision: 3 });
    expect(messengers.linksOf(id).find((link) => link.default)!.id).toBe(second.id);
    await service.undo(boss, done.change!);
    expect(only()).toMatchObject({ name: before.name, place: before.place });
    expect(messengers.linksOf(id).find((link) => link.default)!.id).toBe(first);
  });

  it("is refused over a channel that changed since, also when it is undone", async () => {
    const { service, boss, admin, shared, messengers } = fixture(), { id } = shared();
    const done = await service.apply(boss, [{ op: "change_channel", channel: id, revision: 1, name: "Counter" }]);
    expect(await refused(service.apply(boss, [{ op: "change_channel", channel: id, revision: 1, name: "Late" }]))).toMatchObject({ status: 409, code: "stale" });
    messengers.change(admin, id, 2, { name: "Third" });
    expect(await refused(service.undo(boss, done.change!))).toMatchObject({ status: 409, code: "stale" });
    expect(messengers.channel(id)!.name).toBe("Third");
  });

  it("records nothing when it was already so", async () => {
    const { service, boss, shared } = fixture(), { id, name } = shared();
    expect(await service.apply(boss, [{ op: "change_channel", channel: id, revision: 1, name }])).toEqual({ change: null, undoable: false });
  });

  it("goes one at a time, and nothing unknown is taken", async () => {
    const { service, boss, shared } = fixture(), { id } = shared(), rename = { op: "change_channel", channel: id, revision: 1, name: "A" };
    expect(await refused(service.apply(boss, [rename, rename]))).toMatchObject({ code: "mixed" });
    // Turning it on asks for a credential, and has a route of its own.
    for (const more of [{ on: true }, { settings: { token: "t" } }, { kind: "mute" }]) expect(await refused(service.apply(boss, [{ ...rename, ...more }]))).toMatchObject({ code: "invalid" });
  });
});

describe("removing a channel", () => {
  it("waits for a yes, closes the connection, and has no way back", async () => {
    const { service, boss, shared, messengers, yes, disconnect } = fixture(), { id } = shared(), operation = { op: "remove_channel", channel: id, revision: 1 };
    const { preview } = await refused(service.apply(boss, [operation]));
    expect(preview).toMatchObject({ confirm: true, undoable: false });
    expect(preview!.lines.join(" ")).toContain("Front desk");
    expect(messengers.channels()).toHaveLength(1);
    const done = await yes(boss, operation);
    expect(done).toEqual({ change: expect.any(String), undoable: false });
    expect(messengers.channels()).toEqual([]);
    expect(disconnect.mock.calls).toEqual([[id]]);
    expect(await refused(service.undo(boss, done.change!))).toMatchObject({ code: "not-undoable" });
  });

  it("says what is left to do when its device may still be in the account", async () => {
    const { boss, shared, yes, disconnect } = fixture(), { id } = shared();
    disconnect.mockResolvedValueOnce({ stays: true });
    const done = await yes(boss, { op: "remove_channel", channel: id, revision: 1 });
    expect(done).toEqual({ change: expect.any(String), undoable: false, notice: expect.stringMatching(/Front desk.*connected devices/) });
  });

  it("says to take the address off in the service's dashboard when the service calls this server", async () => {
    const { boss, shared, yes, disconnect } = fixture(), { id } = shared();
    disconnect.mockResolvedValueOnce({ stays: true, address: true });
    const done = await yes(boss, { op: "remove_channel", channel: id, revision: 1 });
    expect(done).toEqual({ change: expect.any(String), undoable: false, notice: expect.stringMatching(/Front desk.*address.*service's dashboard/) });
  });
});

describe("a link", () => {
  it("is born with no yes when it only answers whom the server knows", async () => {
    const { service, boss, shared, messengers } = fixture(), { id } = shared();
    const done = await service.apply(boss, [{ op: "link_bot", channel: id, revision: 1, to: { bot: "deliveries" } }]);
    expect(messengers.linksOf(id)[1]).toMatchObject({ to: { bot: "deliveries" }, permissions: ["reply-direct"], strangers: false, default: false });
    await service.undo(boss, done.change!);
    expect(messengers.linksOf(id)).toHaveLength(1);
  });

  it("asks a yes to take strangers, over the mandate it shows", async () => {
    const { service, boss, admin, shared, messengers, yes } = fixture(), { id } = shared(), link = messengers.linksOf(id)[0]!.id;
    const operation = { op: "change_link", channel: id, revision: 1, link, strangers: true, mandate: MANDATE };
    const { code, preview } = await refused(service.apply(boss, [operation]));
    expect(code).toBe("confirm");
    expect(preview!.shown.join(" ")).toContain("save and change");
    expect(preview!.shown.join(" ")).not.toContain("delete");
    const waiting = await refused(service.apply(boss, [{ ...operation, mandate: { ...MANDATE, outside: "wait" } }]));
    expect(waiting.preview!.shown.join(" "), "nobody is there to answer, so nothing is said to wait").toMatch(/refused/i);
    expect(waiting.preview!.shown.join(" ")).not.toMatch(/approval/i);
    const done = await yes(boss, operation);
    expect(messengers.linksOf(id)[0]).toMatchObject({ strangers: true, mandate: MANDATE, mandateBy: admin });
    // The mandate of who already takes strangers is a yes again.
    expect((await service.preview(boss, [{ op: "change_link", channel: id, revision: 2, link, mandate: { ...MANDATE, classes: ["write", "delete"] } }])).confirm).toBe(true);
    await service.undo(boss, done.change!);
    expect(messengers.linksOf(id)[0]).toMatchObject({ strangers: false, mandate: null, mandateBy: null });
  });

  it("asks a yes to widen what the bot may do, and none to narrow it", async () => {
    const { service, boss, shared, messengers, yes } = fixture(), { id } = shared(), link = messengers.linksOf(id)[0]!.id;
    const wider = { op: "change_link", channel: id, revision: 1, link, permissions: ["reply-direct", "media"] };
    expect(await refused(service.apply(boss, [wider]))).toMatchObject({ code: "confirm" });
    await yes(boss, wider);
    const done = await service.apply(boss, [{ op: "change_link", channel: id, revision: 2, link, permissions: [] }]);
    expect(messengers.linksOf(id)[0]!.permissions).toEqual([]);
    await service.undo(boss, done.change!);
    expect(messengers.linksOf(id)[0]!.permissions).toEqual(["reply-direct", "media"]);
    expect(await refused(service.apply(boss, [{ op: "link_bot", channel: id, revision: 4, to: { own: true }, permissions: ["reply-direct", "groups"] }]))).toMatchObject({ code: "confirm" });
  });

  describe("who may have the bot start a conversation", () => {
    const STARTS = ["reply-direct", "start-user", "write-contact"], WIDE: StartRule = { ways: ["order", "automation", "own"], orders: "users", perDay: 30 };
    const first = (box: ReturnType<typeof fixture>) => box.messengers.linksOf(box.only().id)[0]!;
    const change = (box: ReturnType<typeof fixture>, more: object) => ({ op: "change_link", channel: box.only().id, revision: box.only().revision, link: first(box).id, ...more });

    it("is shown with the permission: an order alone, and the risk to the number, before the yes", async () => {
      const box = fixture();
      box.shared();
      const { preview } = await refused(box.service.apply(box.boss, [change(box, { permissions: STARTS })]));
      expect(preview!.lines.join(" ")).toContain("when someone who uses it orders it");
      expect(preview!.lines.join(" ")).not.toMatch(/automation|by itself/);
      expect(preview!.lines.join(" ")).toContain("20");
      expect(preview!.shown.join(" ")).toMatch(/report.*every bot/);
      await box.yes(box.boss, change(box, { permissions: STARTS }));
      expect(first(box).start).toBeNull();
    });

    it("waits for a yes over the risk to widen, and for none to narrow", async () => {
      const box = fixture();
      box.shared();
      await box.yes(box.boss, change(box, { permissions: STARTS }));
      for (const start of [{ ...ORDER_ONLY, ways: ["order", "own"] }, { ...ORDER_ONLY, perDay: 21 }]) {
        const { code, preview } = await refused(box.service.apply(box.boss, [change(box, { start })]));
        expect([code, preview!.shown.length]).toEqual(["confirm", 1]);
      }
      const wide = await box.yes(box.boss, change(box, { start: WIDE }));
      expect(first(box).start).toEqual(WIDE);
      await box.service.undo(box.boss, wide.change!);
      expect(first(box).start, "as nobody had said").toBeNull();
      await box.yes(box.boss, change(box, { start: WIDE }));
      const narrow = await box.service.apply(box.boss, [change(box, { start: { ...WIDE, ways: [], orders: "keepers" } })]);
      expect(first(box).start).toEqual({ ...WIDE, ways: [], orders: "keepers" });
      await box.service.undo(box.boss, narrow.change!);
      expect(first(box).start).toEqual(WIDE);
    });

    it("shows the risk again when people from outside come to be written to, and says nothing of starts once none is left", async () => {
      const box = fixture();
      box.shared();
      await box.yes(box.boss, change(box, { permissions: ["reply-direct", "start-user"] }));
      expect((await box.service.preview(box.boss, [change(box, { permissions: STARTS })])).shown).toHaveLength(1);
      const less = await box.service.preview(box.boss, [change(box, { permissions: ["reply-direct"] })]);
      expect([less.lines.length, less.shown, less.confirm]).toEqual([1, [], false]);
    });

    it("comes back with the permission, and with the link, when what took them is undone", async () => {
      const box = fixture(), { id } = box.shared();
      await box.yes(box.boss, change(box, { permissions: STARTS, start: WIDE }));
      const less = await box.service.apply(box.boss, [change(box, { permissions: ["reply-direct"] })]);
      expect(first(box).start).toBeNull();
      await box.service.undo(box.boss, less.change!);
      expect(first(box)).toMatchObject({ permissions: STARTS, start: WIDE });
      const heir = box.messengers.link(box.admin, id, box.only().revision, { bot: "deliveries" }).id;
      const gone = await box.yes(box.boss, { op: "unlink_bot", channel: id, revision: box.only().revision, link: first(box).id, heir });
      await box.service.undo(box.boss, gone.change!);
      expect(box.messengers.linksOf(id).find(({ to }) => "bot" in to && to.bot === "quotes")).toMatchObject({ permissions: STARTS, start: WIDE });
    });

    it("goes with a new link too, and only over the yes", async () => {
      const box = fixture(), { id } = box.shared(), operation = { op: "link_bot", channel: id, revision: 1, to: { bot: "deliveries" }, permissions: STARTS, start: WIDE };
      expect(await refused(box.service.apply(box.boss, [operation]))).toMatchObject({ code: "confirm" });
      await box.yes(box.boss, operation);
      expect(box.messengers.linksOf(id)[1]).toMatchObject({ permissions: STARTS, start: WIDE });
      expect(await refused(box.service.preview(box.boss, [change(box, { start: WIDE })]))).toMatchObject({ status: 400, code: "start" });
    });

    it("says in each language who may, and that nobody may", async () => {
      const box = fixture({ language: "pt-BR" });
      box.shared();
      await box.yes(box.boss, change(box, { permissions: STARTS }));
      const said = async (start: object) => (await box.service.preview(box.boss, [change(box, { start })])).lines.join(" ");
      expect(await said({ ...WIDE, orders: "keepers" })).toMatch(/edita ou opera.*automação.*próprio bot.*30/);
      expect(await said({ ...WIDE, ways: [] })).toContain("não inicia");
    });
  });

  it("is refused what the kind of channel cannot do", async () => {
    const { service, boss, shared, messengers } = fixture(), { id } = shared("mute"), link = messengers.linksOf(id)[0]!.id;
    expect(await refused(service.preview(boss, [{ op: "change_link", channel: id, revision: 1, link, permissions: ["media"] }]))).toMatchObject({ status: 400, code: "permission" });
  });

  it("tells who does not set the policy nothing of what it is", async () => {
    const { service, member } = fixture();
    for (const was of ["allow", "forbid"]) expect(await refused(service.preview(member, [{ op: "set_channel_policy", policy: "allow", was }])), was).toMatchObject({ status: 403, code: "denied" });
  });

  it("opens the channel to strangers by somebody else's undo only after they are shown the mandate", async () => {
    const { service, boss, secondBoss, admin, shared, messengers } = fixture(), { id } = shared(), link = messengers.linksOf(id)[0]!.id;
    messengers.changeLink(admin, id, 1, link, { strangers: true, mandate: MANDATE });
    const { change } = await service.apply(boss, [{ op: "change_link", channel: id, revision: 2, link, strangers: false }]);
    expect(await refused(service.undo(secondBoss(), change!))).toMatchObject({ status: 409, code: "confirm", preview: { shown: [expect.stringMatching(/\w/)] } });
    expect(messengers.linksOf(id)[0]).toMatchObject({ strangers: false });
    await service.undo(boss, change!);
    expect(messengers.linksOf(id)[0]).toMatchObject({ strangers: true, mandate: MANDATE });
  });

  it("comes back whole when unlinking is undone: permissions, strangers, mandate and default", async () => {
    const { service, boss, admin, shared, messengers, yes } = fixture(), { id } = shared(), first = messengers.linksOf(id)[0]!.id;
    messengers.changeLink(admin, id, 1, first, { permissions: ["reply-direct", "media"], strangers: true, mandate: MANDATE, idleHours: "never" });
    const heir = messengers.link(admin, id, 2, { bot: "deliveries" }).id;
    const done = await yes(boss, { op: "unlink_bot", channel: id, revision: 3, link: first, heir });
    expect(messengers.linksOf(id)).toMatchObject([{ id: heir, default: true }]);
    await service.undo(boss, done.change!);
    expect(messengers.linksOf(id).find(({ to }) => "bot" in to && to.bot === "quotes")).toMatchObject({ permissions: ["reply-direct", "media"], strangers: true, mandate: MANDATE, mandateBy: admin, default: true, idleHours: "never" });
  });

  it("changes when its quiet conversations end with no yes, in words, and is undone", async () => {
    const { service, boss, shared, messengers } = fixture(), { id } = shared(), link = messengers.linksOf(id)[0]!.id;
    const change = (revision: number, idleHours: unknown) => ({ op: "change_link", channel: id, revision, link, idleHours });
    for (const [idleHours, words] of [[24, "24 hours"], ["never", "never"], [null, "168 hours"]] as const) {
      const { lines, confirm } = await service.preview(boss, [change(1, idleHours === null ? 1 : idleHours)]);
      expect([confirm, lines.length]).toEqual([false, 1]);
      if (idleHours !== null) expect(lines[0]).toContain(words);
    }
    const done = await service.apply(boss, [change(1, 24)]);
    expect((await service.preview(boss, [change(2, null)])).lines[0]).toContain("168 hours");
    expect(messengers.linksOf(id)[0]).toMatchObject({ idleHours: 24 });
    await service.undo(boss, done.change!);
    expect(messengers.linksOf(id)[0]).toMatchObject({ idleHours: null });
    await expect(service.preview(boss, [change(3, 0)])).rejects.toMatchObject({ status: 400 });
  });

  it("is made with its time, which its record keeps, and undoing takes it away", async () => {
    const { service, boss, shared, messengers, db } = fixture(), { id } = shared();
    const done = await service.apply(boss, [{ op: "link_bot", channel: id, revision: 1, to: { bot: "deliveries" }, idleHours: 24 }]);
    expect(messengers.linkFor(id, "deliveries")).toMatchObject({ idleHours: 24 });
    expect(JSON.parse(String(db.prepare("SELECT operations FROM org_changes WHERE id = ?").get(done.change)!.operations))).toMatchObject([{ op: "link_bot", idleHours: 24 }]);
    await service.undo(boss, done.change!);
    expect(messengers.linkFor(id, "deliveries")).toBeNull();
  });

  it("asks a yes to go when its bot has conversations there", async () => {
    const { service, boss, admin, shared, messengers, owners } = fixture(), { id } = shared();
    const link = messengers.link(admin, id, 1, { bot: "deliveries" }).id, own = messengers.link(admin, id, 2, { own: true }).id;
    const ask = async (one: string) => service.preview(boss, [{ op: "unlink_bot", channel: id, revision: 3, link: one }]);
    owners.set("quotes", 4);
    expect((await ask(link)).confirm).toBe(false);
    expect((await ask(own)).confirm).toBe(false);
    owners.set("deliveries", 2).set("of-lia", 3);
    expect(await ask(link)).toMatchObject({ confirm: true, lines: expect.arrayContaining([expect.stringContaining("2")]) });
    expect(await ask(own)).toMatchObject({ confirm: true, lines: expect.arrayContaining([expect.stringContaining("3")]) });
  });
});

describe("the rule of people's own channels", () => {
  it("asks a yes when it turns channels off, which stay off when it is undone", async () => {
    const { service, boss, lia, messengers, personal, yes, disconnect } = fixture(), { id } = personal();
    const forbid = { op: "set_channel_policy", policy: "forbid", was: "allow" };
    expect((await service.preview(boss, [forbid])).confirm).toBe(false);
    messengers.change(lia, id, 1, { on: true });
    const { preview } = await refused(service.apply(boss, [forbid]));
    expect(preview!.lines.join(" ")).not.toContain("Mine");
    const done = await yes(boss, forbid);
    expect(disconnect.mock.calls).toEqual([[id]]);
    expect(messengers.channel(id)!.on).toBe(false);
    await service.undo(boss, done.change!);
    expect(messengers.policy()).toBe("allow");
    expect(messengers.channel(id)!.on).toBe(false);
  });

  it("is refused over a rule that changed since", async () => {
    const { service, boss } = fixture();
    expect(await refused(service.preview(boss, [{ op: "set_channel_policy", policy: "allow", was: "forbid" }]))).toMatchObject({ status: 409, code: "stale" });
  });
});

describe("who may", () => {
  it("is who manages the channels, and the owner on one of their own", async () => {
    const { service, boss, member, shared, personal, messengers } = fixture(), { id } = shared(), mine = personal();
    const rename = (channel: string) => [{ op: "change_channel", channel, revision: 1, name: "New" }];
    expect(await refused(service.preview(member, rename(id)))).toMatchObject({ status: 404 });
    expect(await refused(service.preview(boss, rename(mine.id)))).toMatchObject({ status: 404 });
    expect(await refused(service.preview(member, [{ op: "add_channel", kind: "simulated", name: "x", place: COMPANY, bot: { bot: "quotes" } }]))).toMatchObject({ status: 403 });
    expect(await refused(service.preview(member, [{ op: "set_channel_policy", policy: "forbid", was: "allow" }]))).toMatchObject({ status: 403 });
    await service.apply(member, rename(mine.id));
    expect(messengers.channel(mine.id)!.name).toBe("New");
    await service.apply(member, [{ op: "add_channel", kind: "simulated", name: "Second", place: { at: "bot", id: "of-lia" } }]);
    expect(messengers.channels()).toHaveLength(3);
    expect(messengers.linksOf(messengers.channels()[2]!.id)[0]!.permissions).toEqual(MESSENGER_PERMISSIONS.filter((one) => one !== "manage-group"));
  });

  it("answers a bot the person does not see like one that is not there", async () => {
    const { service, boss, admin, shared, hidden, messengers } = fixture(), { id } = shared(), link = messengers.link(admin, id, 1, { bot: "deliveries" }).id;
    hidden.add("deliveries");
    const absent = await refused(service.preview(boss, [{ op: "link_bot", channel: id, revision: 2, to: { bot: "nobody" } }]));
    expect(await refused(service.preview(boss, [{ op: "link_bot", channel: id, revision: 2, to: { bot: "deliveries" } }]))).toEqual(absent);
    expect(await refused(service.preview(boss, [{ op: "add_channel", kind: "simulated", name: "x", place: COMPANY, bot: { bot: "deliveries" } }]))).toEqual(absent);
    expect(await refused(service.preview(boss, [{ op: "unlink_bot", channel: id, revision: 2, link }]))).toMatchObject({ status: 404 });
    const { lines } = await service.preview(boss, [{ op: "unlink_bot", channel: id, revision: 2, link: messengers.linksOf(id)[0]!.id, heir: link }]).catch(() => ({ lines: [] as string[] }));
    expect(lines.join(" ")).not.toContain("Deliveries");
  });
});

describe("who has the conversations of a channel", () => {
  it("is counted by bot, on that channel alone", () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-held-")), store = openMessengers(dir);
    closes.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
    const add = store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, owner, last_at) VALUES (?, ?, ?, 'direct', ?, ?, 1)");
    for (const [at, [channel, owner]] of ([["a", "quotes"], ["a", "quotes"], ["a", null], ["b", "deliveries"]] as const).entries()) {
      add.run(String(at), channel, store.refOf("one", String(at)), store.seal("conversation", String(at), "x"), owner);
    }
    expect([...heldBy(store)("a")]).toEqual([["quotes", 2]]);
  });
});

describe("what bots start, while it waits for someone", () => {
  it("goes on for a link by who manages the channel, once they saw why it stopped", async () => {
    const { service, shared, boss, member, messengers, waiting, letLink, admin, stored } = fixture(), channel = shared(), link = messengers.linksOf(channel.id)[0]!;
    const resume = { op: "resume_link_starts", channel: channel.id, revision: channel.revision, link: link.id }, before = stored();
    expect((await service.preview(boss, [resume])).lines, "nothing stopped it").toEqual([]);
    await service.apply(boss, [resume]);
    waiting.links.add(link.id);
    expect((await refused(service.apply(member, [resume]))).status).toBe(404);
    expect(await refused(service.apply(boss, [{ ...resume, revision: 9 }]))).toMatchObject({ code: "stale" });
    const { code, preview } = await refused(service.apply(boss, [resume]));
    expect([code, preview!.lines, preview!.shown]).toEqual(["confirm", [expect.stringContaining("Quotes")], [expect.stringContaining("report")]]);
    expect([letLink.mock.calls, stored()]).toEqual([[], before]);
    await service.apply(boss, [resume], preview!.mark);
    expect(letLink.mock.calls).toEqual([[admin, link]]);
  });

  it("does not go on by the responsible of its group, who only sees it", async () => {
    const { service, db, admin, lia, member, messengers, waiting, letLink } = fixture(), org = createOrg(db), sales = org.createUnit("cli", { name: "Sales" });
    org.setPerson("cli", sales.id, lia, "responsible");
    const channel = messengers.add(admin, { kind: "simulated", name: "Front desk", place: { at: "unit", id: sales.id }, default: { bot: "quotes" } }), link = messengers.linksOf(channel.id)[0]!;
    waiting.links.add(link.id);
    expect(await refused(service.apply(member, [{ op: "resume_link_starts", channel: channel.id, revision: channel.revision, link: link.id }]))).toMatchObject({ status: 403, code: "denied" });
    expect(letLink).not.toHaveBeenCalled();
  });

  it("goes on after a backup by who administers the channels alone", async () => {
    const { service, boss, member, yes, waiting, letAll, admin } = fixture(), release = { op: "release_starts" };
    expect((await service.preview(boss, [release])).lines).toEqual([]);
    waiting.all = true;
    expect(await refused(service.apply(member, [release]))).toMatchObject({ code: "denied" });
    expect(await refused(service.apply(boss, [release]))).toMatchObject({ code: "confirm" });
    expect(letAll).not.toHaveBeenCalled();
    await yes(boss, release);
    expect(letAll.mock.calls).toEqual([[admin]]);
  });
});

describe("the templates the bots of a channel may use", () => {
  const listed = (name: string, more: Partial<OfferedTemplate> = {}): OfferedTemplate => ({ name, language: "pt_BR", category: "utility", text: `The text of ${name}.`, fields: [], usable: true, state: "APPROVED", ...more });
  const chosen = (name: string, more: object = {}) => ({ name, language: "pt_BR", mark: markOf(`The text of ${name}.`), category: "utility", reminder: false, ...more });
  const set = (channel: { id: string; revision: number }, templates: object[]) => ({ op: "set_channel_templates", channel: channel.id, revision: channel.revision, templates });
  const open = () => {
    const f = fixture(), channel = f.shared();
    f.offered.now = [listed("order"), listed("waits"), listed("paused", { usable: "state", state: "PAUSED" }), listed("button", { usable: "unsupported" }), listed("field", { fields: ["number"] })];
    const on = () => f.messengers.templatesOf(channel.id).map(({ name, reminder }) => [name, reminder]);
    return { ...f, channel, on };
  };

  it("are none until who manages the channel turns some on, which asks for a yes and is written down, and undone", async () => {
    const { yes, channel, on, boss, admin, db, service, only } = open();
    expect(on()).toEqual([]);
    const asked = set(channel, [chosen("order"), chosen("waits", { reminder: true })]), preview = await service.preview(boss, [asked]);
    expect(preview.confirm).toBe(true);
    expect(preview.lines).toEqual([
      expect.stringMatching(/may now send the template “order”.*only to people who already wrote/),
      expect.stringMatching(/may now send the template “waits”.*only to people who already wrote/),
      expect.stringMatching(/the template waits says that something waits/),
    ]);
    const applied = await yes(boss, asked);
    expect(on()).toEqual([["order", false], ["waits", true]]);
    expect(db.prepare("SELECT actor FROM audit WHERE event = 'agents.messenger-templates-set'").all()).toEqual([{ actor: admin }]);
    expect(only().revision).toBe(channel.revision + 1);
    await service.undo(boss, applied.change!);
    expect(on()).toEqual([]);
  });

  it("are turned on only by who manages the channel", async () => {
    const { service, channel, member, on } = open();
    expect(await refused(service.preview(member, [set(channel, [chosen("order")])]))).toMatchObject({ status: 404 });
    expect(on()).toEqual([]);
  });

  it("are not even checked for who only sees the channel", async () => {
    const { org, admin, messengers, service, ids, caller, offered } = fixture(), gina = activePerson(org.db, "gina@acme.test", "member").id, desk = org.org.createUnit(admin, { name: "Desk" }).id;
    ids.set(personKeyOf(gina), gina);
    org.org.setPerson(admin, desk, gina, "responsible");
    const channel = messengers.add(admin, { kind: "simulated", name: "Desk", place: { at: "unit", id: desk }, default: { bot: "quotes" } });
    offered.now = null;
    expect(await refused(service.preview(caller(gina), [set(channel, [chosen("order")])]))).toMatchObject({ status: 403, code: "denied" });
  });

  it.each([
    ["is paused", chosen("paused")], ["has a button or media", chosen("button")], ["is not listed", chosen("nothing")], ["reads otherwise than was seen", chosen("order", { mark: markOf("another") })],
    ["is of another category than was seen", chosen("order", { category: "marketing" })], ["is the reminder and has a field", chosen("field", { reminder: true })],
  ])("refuses one that %s", async (_what, one) => {
    const { service, channel, boss, on } = open();
    expect((await refused(service.preview(boss, [set(channel, [one])]))).code).toMatch(/template/);
    expect(on()).toEqual([]);
  });

  it("refuses two reminders, the same one twice, and what was not listed yet", async () => {
    const { service, channel, boss, offered } = open();
    expect((await refused(service.preview(boss, [set(channel, [chosen("order", { reminder: true }), chosen("waits", { reminder: true })])]))).code).toMatch(/template/);
    expect((await refused(service.preview(boss, [set(channel, [chosen("order"), chosen("order")])]))).code).toMatch(/template/);
    offered.now = null;
    expect((await refused(service.preview(boss, [set(channel, [chosen("order")])]))).code).toMatch(/stale/);
  });

  it("says which one changes, what the change lets the bots do, and nothing of the ones that stay", async () => {
    const { yes, channel, boss, offered, service, only } = open(), stop = "Reply STOP to stop.";
    offered.now = [...offered.now!, listed("greeting", { text: stop })];
    const greeting = chosen("greeting", { mark: markOf(stop) }), waits = chosen("waits", { reminder: true });
    await yes(boss, set(channel, [waits]));
    expect((await service.preview(boss, [set(only(), [waits, greeting])])).lines).toEqual([expect.stringMatching(/may now send the template “greeting”, also to people who never wrote\./)]);
    await yes(boss, set(only(), [waits, greeting]));
    expect((await service.preview(boss, [set(only(), [waits])])).lines).toEqual([expect.stringMatching(/may no longer send the template “greeting”\./)]);
    expect((await service.preview(boss, [set(only(), [chosen("waits"), greeting])])).lines).toEqual([expect.stringMatching(/no template says that something waits/)]);
  });

  it("keeps what was on without asking the list again, and turns it off without it", async () => {
    const { yes, channel, boss, offered, on, only } = open();
    await yes(boss, set(channel, [chosen("order"), chosen("waits")]));
    offered.now = null;
    await yes(boss, set(only(), [chosen("order")]));
    expect(on()).toEqual([["order", false]]);
  });
});

describe("a contact registered by phone", () => {
  const add = (channel: string, more: object = {}) => ({ op: "add_contact", channel, name: "Rui", phone: "+55 (11) 95555-0101", ...more });

  it("is registered by who administers the channel, on their yes, with the phone as digits", async () => {
    const { boss, shared, yes, service, phones } = fixture(), { id } = shared();
    expect(await service.preview(boss, [add(id)])).toMatchObject({ confirm: true, lines: [expect.stringMatching(/Rui.*Front desk.*approved template/)] });
    expect(phones.add, "seeing it first writes nothing").not.toHaveBeenCalled();
    await yes(boss, add(id));
    expect(phones.add).toHaveBeenCalledExactlyOnceWith(expect.any(String), id, "Rui", "+5511955550101");
    const again = await service.preview(boss, [add(id)]);
    expect(again).toMatchObject({ confirm: false, lines: [expect.stringContaining("already")] });
  });

  // Security: it lets bots write to a phone nobody showed is at the service.
  it("is refused to who does not administer the channel", async () => {
    const { shared, member, service, phones } = fixture(), { id } = shared();
    await expect(service.preview(member, [add(id)])).rejects.toMatchObject({ code: expect.stringMatching(/denied|missing/) });
    expect(phones.add).not.toHaveBeenCalled();
  });

  it("is refused to the responsible of the channel's group, who only sees it", async () => {
    const { service, db, admin, lia, member, messengers, phones } = fixture(), org = createOrg(db), sales = org.createUnit("cli", { name: "Sales" });
    org.setPerson("cli", sales.id, lia, "responsible");
    const { id } = messengers.add(admin, { kind: "simulated", name: "Front desk", place: { at: "unit", id: sales.id }, default: { bot: "quotes" } });
    await expect(service.preview(member, [add(id)])).rejects.toMatchObject({ code: "denied" });
    expect(phones.add).not.toHaveBeenCalled();
  });

  it("is refused without a full phone or a name, while the channel is out, and where it registers nobody", async () => {
    const { boss, shared, service, phones } = fixture(), { id } = shared();
    for (const [more, code] of [[{ phone: "11955550101" }, "phone"], [{ phone: "+12" }, "phone"], [{ name: "  " }, "contactName"], [{ name: "x".repeat(81) }, "contactName"]] as const) {
      await expect(service.preview(boss, [add(id, more)])).rejects.toMatchObject({ code });
    }
    phones.at = "off";
    await expect(service.preview(boss, [add(id)])).rejects.toMatchObject({ code: "off" });
    phones.at = "no";
    await expect(service.preview(boss, [add(id)])).rejects.toMatchObject({ code: "byPhone" });
  });
});
