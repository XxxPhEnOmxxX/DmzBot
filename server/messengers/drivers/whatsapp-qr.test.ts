import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { undeclared } from "../abilities.ts";
import type { ConnectionState } from "../driver.ts";
import { fixture, OTHER, OURS, WAIT } from "../testing/whatsapp-qr-fixture.ts";
import { WHATSAPP_OFFICIAL } from "./whatsapp-official-send.ts";
import { createWhatsAppQr } from "./whatsapp-qr.ts";

describe("the connection to WhatsApp, declared", () => {
  const driver = createWhatsAppQr(), channel = { id: "ch_1", kind: "whatsapp-qr", settings: {} };

  it("says what it can do, and asks for no more than a phone, to be typed or not", () => {
    expect(undeclared(driver.can)).toBeNull();
    expect(driver.can).toMatchObject({ starts: "free", replyWindowMs: null, groups: "existing", groupReads: "all", choices: 0, text: { max: 65_536, style: "messenger" }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: true, opensBy: "text-link" });
    expect(driver.can.service, "whoever asks one for no more is not written to by the other").toBe(WHATSAPP_OFFICIAL.service);
    expect(driver.can.media).toEqual({ in: { image: 16e6, audio: 16e6, voice: 16e6, document: 100e6 }, out: { image: 16e6, audio: 16e6, voice: 16e6, document: 100e6 } });
    const limit = (name: string, usual: number, least: number, looser: string) => ({ name, secret: false, optional: true, limit: { usual, least, looser } });
    expect(driver.setup).toEqual([{ name: "phone", secret: true, optional: true, forgotten: true }, limit("waitSeconds", 30, 0, "under"), limit("perHour", 4, 1, "over"), limit("newPerDay", 20, 0, "over"), limit("warmDays", 14, 1, "under")]);
    expect(driver.risky, "the service forbids it: whoever connects accepts that").toBe(true);
  });

  it("knows people by channel, so the same id in two of them is not the same person", () => {
    expect(driver.identitySpace(channel)).toBe("whatsapp-qr/ch_1");
    expect(driver.identitySpace({ ...channel, id: "ch_2" })).not.toBe(driver.identitySpace(channel));
  });

  it("opens a conversation by the number, once it knows it", () => {
    expect(driver.link(channel, "oi")).toBeNull();
    expect(driver.link({ ...channel, address: "5511900000001" }, "Olá, tudo & mais?")).toBe("https://wa.me/5511900000001?text=Ol%C3%A1%2C%20tudo%20%26%20mais%3F");
  });
});

describe("pairing by QR code", () => {
  it("shows a code until it is read, and is on without having been down", async () => {
    const f = await fixture();
    await f.connect();
    const step = await f.shown();
    expect(step).toMatchObject({ show: "qr", value: expect.stringContaining("https://wa.me/settings/linked_devices#") });
    expect(step.until - Date.now()).toBeGreaterThan(30_000);
    expect(f.state()).toEqual({ is: "pairing" });
    expect(f.rows(), "nothing is kept of an account nobody paired").toBe(0);
    f.fake.scan(step.value, OURS);
    await f.is({ is: "on" });
    expect(f.states.one).toEqual([{ is: "connecting" }, { is: "pairing" }, { is: "on" }]);
    expect(f.step()).toBeNull();
    expect(f.supervisor.addressOf("one")).toBe(OURS.phone);
    expect(f.fake.linked).toEqual([OURS]);
    expect(f.changed).not.toHaveBeenCalled();
  }, 60_000);

  it("tells the owner of the number what it is, wants no history and does not show as online", async () => {
    const f = await fixture();
    await f.connect();
    const step = await f.shown(), props = f.fake.device()!.props;
    expect(props.os).toBe("DmzBot");
    expect(props.requireFullSync).toBe(false);
    f.fake.scan(step.value, OURS);
    await f.is({ is: "on" });
    expect(f.fake.asked.filter(({ tag, attrs }) => tag === "presence" && attrs.type !== "unavailable")).toEqual([]);
  }, 60_000);

  it("changes the code when its time is over, and stops when there is no other, with nothing left behind", async () => {
    const f = await fixture({ refs: 2, qrMs: 1500 });
    await f.connect();
    const first = await f.shown();
    const second = await vi.waitFor(() => { const now = f.step(); expect(now && now.value !== first.value).toBe(true); return now!; }, WAIT);
    expect(second.until).toBeGreaterThan(first.until);
    await f.is({ is: "refused", why: "unpaired" });
    expect(f.step()).toBeNull();
    await vi.waitFor(() => { expect(f.rows()).toBe(0); }, WAIT);
    const logins = f.fake.logins.length;
    await new Promise((done) => { setTimeout(done, 1500); });
    expect(f.fake.logins.length, "it does not ask for more by itself").toBe(logins);
  }, 60_000);

  it("falls and shows another code when the network goes in the middle", async () => {
    const f = await fixture();
    await f.connect();
    const first = await f.shown();
    f.fake.drop();
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    const second = await f.shown();
    expect(second.value).not.toBe(first.value);
    f.fake.scan(second.value, OURS);
    await f.is({ is: "on" });
  }, 60_000);

  it("answers WhatsApp only once the session is on disk", async () => {
    const f = await fixture(), prepare = f.store.db.prepare.bind(f.store.db);
    await f.connect();
    const step = await f.shown(), full = vi.spyOn(f.store.db, "prepare").mockImplementation((sql) => {
      if (sql.startsWith("INSERT INTO sessions")) throw new Error("disk full");
      return prepare(sql);
    });
    f.fake.scan(step.value, OURS);
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    full.mockRestore();
    expect(f.fake.linked).toEqual([]);
    f.fake.scan((await f.shown()).value, OURS);
    await f.is({ is: "on" });
  }, 60_000);

  it("ends whole when not even its end can be kept", async () => {
    const f = await fixture(), stop = new AbortController(), session = f.vault.sessionOf("one");
    const opening = f.driver.open({
      channel: { id: "one", kind: "whatsapp-qr", settings: {} }, session, secrets: f.vault.secretsOf("one"), cursor: f.vault.cursorOf("one"),
      address: () => {}, accountName: () => {}, account: () => { throw new Error("disk full"); }, receive: async () => {}, notDelivered: () => {}, mayResend: () => true, signal: stop.signal,
      state: ({ is }) => { if (is === "refused") throw new Error("disk full"); }, pairing: (step) => { if (step) f.fake.scan(step.value, OURS); },
    });
    await expect(opening).rejects.toThrow("did not open");
  }, 60_000);
});

describe("pairing by a code typed on the phone", () => {
  it("shows the code, and forgets the phone once it is used", async () => {
    const f = await fixture();
    await f.connect("one", { phone: "+55 (11) 90000-0001" });
    const step = await f.shown();
    expect(step).toMatchObject({ show: "code", value: expect.stringMatching(/^[0-9A-Z]{8}$/) });
    expect(f.fake.codesAsked).toEqual([`${OURS.phone}@s.whatsapp.net`]);
    expect(f.vault.secretsOf("one").read("phone")).not.toBeNull();
    await f.fake.type(step.value, OURS);
    await f.is({ is: "on" });
    expect(f.vault.secretsOf("one").read("phone")).toBeNull();
    expect(f.states.one).toEqual([{ is: "connecting" }, { is: "pairing" }, { is: "on" }]);
  }, 60_000);

  it("asks for another when the network goes in the middle, for nothing is kept of a code nobody typed", async () => {
    const f = await fixture();
    await f.connect("one", { phone: OURS.phone });
    const first = await f.shown();
    expect(f.rows()).toBe(0);
    f.fake.drop();
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    const second = await f.shown();
    expect(second).toMatchObject({ show: "code" });
    expect(second.value).not.toBe(first.value);
    await f.fake.type(second.value, OURS);
    await f.is({ is: "on" });
  }, 60_000);

  // The screen says a blank phone shows the QR code: one typed for a pairing that did not finish does not answer for it.
  it("left unfinished and connected again with the phone blank, shows the QR code", async () => {
    const f = await fixture();
    await f.connect("one", { phone: OURS.phone });
    expect(await f.shown()).toMatchObject({ show: "code" });
    await f.connect("one");
    expect(await f.shown()).toMatchObject({ show: "qr" });
    expect(f.vault.secretsOf("one").read("phone")).toBeNull();
    expect(f.fake.codesAsked).toHaveLength(1);
  }, 60_000);

  it("refused for asking too much, asks no more and shows the QR code", async () => {
    const f = await fixture({ refs: 3, qrMs: 1500 });
    f.fake.refuseCodes();
    await f.connect("one", { phone: OURS.phone });
    expect(await f.shown()).toMatchObject({ show: "qr" });
    expect(f.vault.secretsOf("one").read("phone"), "gone as soon as it is refused").toBeNull();
    await f.is({ is: "refused", why: "unpaired" });
    expect(f.fake.codesAsked).toHaveLength(1);
    expect(f.vault.secretsOf("one").read("phone")).toBeNull();
  }, 60_000);

  it("not typed in time, forgets the phone and leaves nothing", async () => {
    const f = await fixture({ refs: 2, qrMs: 1500 });
    await f.connect("one", { phone: OURS.phone });
    expect(await f.shown()).toMatchObject({ show: "code" });
    await f.is({ is: "refused", why: "unpaired" });
    await vi.waitFor(() => { expect(f.rows()).toBe(0); }, WAIT);
    expect(f.vault.secretsOf("one").read("phone")).toBeNull();
    expect(f.fake.codesAsked).toHaveLength(1);
  }, 60_000);
});

describe("what WhatsApp says when it closes", () => {
  const ending = (code: string, conflict?: string) => ({ tag: "stream:error", attrs: { code }, content: conflict ? [{ tag: "conflict", attrs: { type: conflict } }] : [] });

  it.each<[string, { tag: string; attrs: Record<string, string>; content: { tag: string; attrs: Record<string, string> }[] }, ConnectionState, boolean]>([
    ["401", ending("401"), { is: "refused", why: "signed-out" }, false],
    ["411", ending("411"), { is: "refused", why: "signed-out" }, false],
    ["403", ending("403"), { is: "refused", why: "banned" }, false],
    ["440", ending("440", "replaced"), { is: "refused", why: "in-use" }, true],
  ])("%s stops it until someone asks", async (_code, node, state, kept) => {
    const f = await fixture();
    await f.pair();
    await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
    f.fake.send(node);
    await f.is(state);
    const logins = f.fake.logins.length;
    await new Promise((done) => { setTimeout(done, 1500); });
    expect(f.fake.logins.length).toBe(logins);
    await vi.waitFor(() => { expect(f.rows() > 0).toBe(kept); }, WAIT);
  }, 60_000);

  it.each(["408", "428", "500", "503"])("%s is a fall, and it comes back with the same session", async (code) => {
    const f = await fixture();
    await f.pair();
    await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
    f.fake.send(ending(code));
    await vi.waitFor(() => { expect(f.states.one!.slice(3)).toEqual([{ is: "down" }, { is: "connecting" }, { is: "on" }]); }, WAIT);
    expect(f.fake.linked).toHaveLength(1);
  }, 60_000);

  it("515 opens it again from inside, and a second one right after is a fall", async () => {
    const f = await fixture();
    await f.pair();
    // A server that starts again has not been asked to restart yet.
    await f.supervisor.connect("one", {}, "admin");
    await f.is({ is: "on" });
    await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
    const before = f.states.one!.length, logins = f.fake.logins.length;
    f.fake.send(ending("515"));
    await vi.waitFor(() => { expect(f.fake.logins.length).toBe(logins + 1); expect(f.fake.connected()).toBe(true); }, WAIT);
    expect(f.states.one!.slice(before)).toEqual([]);
    f.fake.send(ending("515"));
    await vi.waitFor(() => { expect(f.states.one!.slice(before)).toContainEqual({ is: "down" }); }, WAIT);
  }, 60_000);

  it("a login turned away counts the same", async () => {
    const f = await fixture();
    await f.pair();
    f.fake.refuseLogins(403);
    await f.connect();
    await f.is({ is: "refused", why: "banned" });
  }, 60_000);

  it("a thread that dies is a fall of that channel alone", async () => {
    const f = await fixture({ wrong: "throws" });
    await f.connect();
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
  }, 60_000);
});

describe("the number of a channel", () => {
  it("already on in another channel is refused there, before the phone is told yes, and the first goes on", async () => {
    const f = await fixture();
    await f.pair("one");
    await f.connect("two");
    f.fake.scan((await f.shown("two")).value, OURS);
    await f.is({ is: "refused", why: "in-use" }, "two");
    expect(f.state("one")).toEqual({ is: "on" });
    expect(f.fake.linked).toEqual([OURS]);
    expect(f.rows("two"), "it keeps no session of it").toBe(0);
    // Closed, the number is free for the other.
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    await f.pair("two");
  }, 90_000);

  it("changes when someone who may asks for it, and says so", async () => {
    const f = await fixture();
    await f.pair();
    f.fake.send({ tag: "stream:error", attrs: { code: "401" } });
    await f.is({ is: "refused", why: "signed-out" });
    await f.pair("one", OTHER);
    expect(f.changed).toHaveBeenCalledExactlyOnceWith("one", "admin");
    expect(f.supervisor.addressOf("one")).toBe(OTHER.phone);
  }, 90_000);

  it("banned, gives place to another by a new QR code", async () => {
    const f = await fixture();
    await f.pair();
    f.fake.refuseLogins(403);
    await f.connect();
    await f.is({ is: "refused", why: "banned" });
    await vi.waitFor(() => { expect(f.rows()).toBe(0); }, WAIT);
    expect(f.wiped).toHaveBeenCalledExactlyOnceWith("one");
    f.fake.refuseLogins(null);
    await f.connect();
    expect(await f.shown()).toMatchObject({ show: "qr" });
    f.fake.scan((await f.shown()).value, OTHER);
    await f.is({ is: "on" });
    expect(f.supervisor.addressOf("one")).toBe(OTHER.phone);
    expect(f.changed).toHaveBeenCalledExactlyOnceWith("one", "admin");
  }, 90_000);

  it("the same again is no change", async () => {
    const f = await fixture();
    await f.pair();
    f.fake.send({ tag: "stream:error", attrs: { code: "401" } });
    await f.is({ is: "refused", why: "signed-out" });
    await f.pair();
    expect(f.changed).not.toHaveBeenCalled();
  }, 90_000);
});

describe("closed", () => {
  it("in the middle of opening, ends its thread and shows no code", async () => {
    const f = await fixture();
    void f.connect();
    await vi.waitFor(() => { expect(f.state()).toEqual({ is: "connecting" }); }, WAIT);
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    expect(f.state()).toEqual({ is: "off" });
    await new Promise((done) => { setTimeout(done, 1000); });
    expect(f.step()).toBeNull();
    expect(f.fake.connected()).toBe(false);
  }, 60_000);

  it("while a code is on the screen, takes it away", async () => {
    const f = await fixture();
    await f.connect();
    const { value } = await f.shown();
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    expect(f.step()).toBeNull();
    f.fake.scan(value, OURS);
    await new Promise((done) => { setTimeout(done, 500); });
    expect(f.fake.linked).toEqual([]);
  }, 60_000);
});

describe("what was opened before the session ended", () => {
  it.each([["401", "signed-out"], ["403", "banned"]] as const)("is handed over before the session goes, by %s", async (code, why) => {
    const f = await fixture(), ana = f.fake.person("5511900000002", "90000000000002");
    await f.pair();
    await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
    // The core is slow: what was opened is still in the journal when the session ends.
    f.slow(1000);
    const ids = [await ana.write("um"), await ana.write("dois")];
    await vi.waitFor(() => { expect(f.fake.confirmations).toHaveLength(2); }, WAIT);
    f.fake.send({ tag: "stream:error", attrs: { code } });
    await f.is({ is: "refused", why });
    expect(f.received.map(({ message }) => message.id)).toEqual(ids);
    expect(f.received[0]!.message).toMatchObject({ conversation: { id: "90000000000001/90000000000002" }, text: "um" });
  }, 60_000);
});

describe("the secrets of pairing", () => {
  it("are in no log and in clear in no file", async () => {
    const out: string[] = [], hear = (...what: unknown[]) => { out.push(what.map(String).join(" ")); };
    for (const level of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, level).mockImplementation(hear);
    const f = await fixture();
    await f.connect("one", { phone: OURS.phone });
    const step = await f.shown();
    await f.fake.type(step.value, OURS);
    await f.is({ is: "on" });
    f.fake.send({ tag: "stream:error", attrs: { code: "401" } });
    await f.is({ is: "refused", why: "signed-out" });
    await f.connect();
    const { value } = await f.shown(), all = [...out, ...readdirSync(f.dir).map((file) => readFileSync(join(f.dir, file), "latin1"))].join("\n");
    for (const secret of [step.value, OURS.phone, OURS.lid, value, ...value.split("#")[1]!.split(",").slice(1, 4)]) expect(all).not.toContain(secret);
  }, 90_000);
});
