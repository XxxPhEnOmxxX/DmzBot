import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { undeclared } from "../abilities.ts";
import { mediaSink, MediaTooLargeError } from "../driver.ts";
import type { ConnectionState, DriverContext, Incoming, MessengerConnection } from "../driver.ts";
import { driverOf } from "../registry.ts";
import { memorySession } from "../testing/contract.ts";
import { callOf, createFakeWhatsAppOfficial, signed, type FakeWhatsAppOfficial } from "../testing/fake-whatsapp-official.ts";
import { createWhatsAppOfficial } from "./whatsapp-official.ts";

const TOKEN = `EAA${randomBytes(20).toString("hex")}`, KEY = randomBytes(16).toString("hex"), PIN = "212834", VERIFY = randomBytes(16).toString("hex");
const NUMBER = "106540352242922", ACCOUNT = "102290129340398";
const HERE = "https://here.invalid/hooks/mg_", ADDRESS = `${HERE}ch_1`;
const HOUR = 60 * 60_000;

let fake: FakeWhatsAppOfficial, driver: ReturnType<typeof createWhatsAppOfficial>, said: string[];
const open: MessengerConnection[] = [];
beforeEach(() => {
  fake = createFakeWhatsAppOfficial({ token: TOKEN, appSecret: KEY });
  fake.account(ACCOUNT);
  fake.number(NUMBER, { account: ACCOUNT });
  driver = createWhatsAppOfficial({ fetch: fake.fetch });
  // The door of this server, as far as the service sees it.
  fake.serve(async (url, call) => {
    const proof = url.startsWith(HERE) ? driver.calls!.proves(call, { secret: () => Buffer.from(KEY), token: VERIFY }) : null;
    return proof?.is === "echo" ? { status: 200, text: proof.text } : { status: 401, text: "" };
  });
  said = [];
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { said.push(args.map(String).join(" ")); });
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((one) => one.close()));
  vi.useRealTimers();
  fake.check();
  for (const secret of [TOKEN, KEY, PIN, VERIFY]) expect(said.join("\n")).not.toContain(secret);
  vi.restoreAllMocks();
});

/** A channel with its own storage, which outlives each connection. */
function channel(id = "ch_1", { number = NUMBER, account = ACCOUNT, typed = { token: TOKEN, appSecret: KEY } }: { number?: string; account?: string; typed?: Record<string, string> } = {}) {
  const secrets = new Map(Object.entries(typed).map(([name, value]) => [name, Buffer.from(value)]));
  const kept = { address: null as string | null, states: [] as ConnectionState[], accounts: [] as string[], names: [] as string[], received: [] as Incoming[], lost: [] as string[][] };
  let receive: DriverContext["receive"] = async () => {};
  let mine = true;
  const ref = () => ({ id, kind: "whatsapp-official", settings: { phoneNumberId: number, accountId: account }, ...(kept.address === null ? {} : { address: kept.address }) });
  const read = (name: string) => secrets.get(name) ?? null;
  const callAt = (url: string): NonNullable<DriverContext["call"]> => ({ url, token: VERIFY, ours: (at) => (at.startsWith(HERE) ? (at === `${HERE}${id}` ? "this" : "other") : at === `https://old.invalid/${id}` ? "this" : null) });
  const leaving = () => ({ channel: ref(), secrets: { read, write: () => {}, clear: () => {} }, call: callAt(`${HERE}${id}`), signal: new AbortController().signal });
  const connect = async (stop = new AbortController(), url = `${HERE}${id}`) => {
    const context: DriverContext = {
      channel: ref(), signal: stop.signal, address: (value) => { kept.address = value; }, accountName: (value) => { kept.names.push(value); }, state: (next) => { kept.states.push(next); }, pairing: () => {}, mayResend: () => true, notDelivered: (id, why) => { kept.lost.push([id, why]); },
      account(one) { if (!mine) throw new Error("another account"); kept.accounts.push(one); return { read: () => null, write: () => {} }; },
      secrets: { read, write: (name, value) => { secrets.set(name, Buffer.from(value)); }, clear: () => secrets.clear() },
      session: memorySession(), cursor: { read: () => null, write: () => {} }, receive: async (message) => { await receive(message); kept.received.push(message); },
      call: callAt(url),
    };
    const connection = await driver.open(context);
    open.push(connection);
    return connection;
  };
  return { kept, ref, connect, leaving, secrets, ofAnother() { mine = false; }, whenReceived(next: DriverContext["receive"]) { receive = next; } };
}
const asked = () => fake.calls.map(({ method, path }) => `${method} ${path}`);

describe("what it is", () => {
  it("is not offered to anyone before it is proved with the real service (P15 of 2026-12-27-98)", () => {
    expect(driverOf("whatsapp-official")).toBeNull();
  });

  it("declares what the service gives", () => {
    expect(undeclared(driver.can)).toBeNull();
    expect(driver).toMatchObject({
      kind: "whatsapp-official",
      setup: [{ name: "phoneNumberId", secret: false }, { name: "accountId", secret: false }, { name: "token", secret: true }, { name: "appSecret", secret: true }, { name: "pin", secret: true, optional: true }],
    });
    expect(driver.can).toEqual({
      starts: "template", replyWindowMs: 24 * HOUR, groups: "none", groupReads: "all", tellsNewcomers: false, choices: 10, choiceChars: 72, text: { max: 4096, style: "messenger" },
      media: { in: { image: 100e6, document: 100e6, audio: 100e6, voice: 100e6 }, out: { image: 5e6, document: 100e6, audio: 16e6, voice: 16e6 } }, soundAlone: true,
      signals: { read: true, typing: true }, extras: ["reactions"], needsPublicAddress: true, sameIdOnRetry: false, opensBy: "text-link", service: "whatsapp",
    });
  });

  it("keeps the people of two accounts apart, and one person of two numbers of an account together", () => {
    const other = channel("ch_2", { number: "9" }), elsewhere = channel("ch_3", { account: "8" });
    expect(driver.identitySpace(channel().ref())).toBe(driver.identitySpace(other.ref()));
    expect(driver.identitySpace(channel().ref())).not.toBe(driver.identitySpace(elsewhere.ref()));
  });

  it("has a link to its own number once it knows it", async () => {
    const one = channel();
    expect(driver.link(one.ref(), "abc")).toBeNull();
    await one.connect();
    expect(driver.link(one.ref(), "a b&c")).toBe("https://wa.me/551155550100?text=a+b%26c");
    expect(driver.link({ ...one.ref(), address: "evil.test/x?" }, "abc")).toBeNull();
  });
});

describe("a call of the service", () => {
  const keys = (key = KEY) => ({ secret: (name: string) => Buffer.from(name === "appSecret" ? key : "not this one"), token: VERIFY });
  const body = Buffer.from('{"object":"whatsapp_business_account","entry":[]}'), good = signed(KEY, body);

  it("is known by the signature of its bytes", () => {
    expect(driver.calls!.mayRead(callOf("POST", { signature: good }))).toBe(true);
    expect(driver.calls!.proves(callOf("POST", { signature: good, body }), keys())).toEqual({ is: "proven" });
    expect(driver.calls!.proves(callOf("POST", { signature: good, body: Buffer.from(`${body} `) }), keys())).toBeNull();
    expect(driver.calls!.proves(callOf("POST", { signature: good, body }), keys("another"))).toBeNull();
  });

  it("is not read with a signature that is not one: in capitals, short, long, of another kind or not there", () => {
    for (const signature of [good.toUpperCase(), `sha256=${good.slice(7).toUpperCase()}`, good.slice(0, -1), `${good}0`, good.replace("sha256", "sha1"), good.slice(7), "", undefined]) {
      const call = callOf("POST", { ...(signature === undefined ? {} : { signature }), body });
      expect(driver.calls!.mayRead(call), signature).toBe(false);
      expect(driver.calls!.proves(call, keys()), signature).toBeNull();
    }
  });

  it("checks the address with the right code, the right mode and something fit to be said back", () => {
    const query = { "hub.mode": "subscribe", "hub.challenge": "1158201444", "hub.verify_token": VERIFY };
    const ask = (more: Record<string, string>) => driver.calls!.proves(callOf("GET", { query: { ...query, ...more } }), keys());
    expect(ask({})).toEqual({ is: "echo", text: "1158201444" });
    expect(ask({ "hub.challenge": "a".repeat(128) })).toEqual({ is: "echo", text: "a".repeat(128) });
    const wrongs: Record<string, string>[] = [{ "hub.verify_token": "x" }, { "hub.verify_token": "" }, { "hub.mode": "unsubscribe" }, { "hub.challenge": "<b>" }, { "hub.challenge": "" }, { "hub.challenge": "a".repeat(129) }, { "hub.challenge": "1\n" }];
    for (const wrong of wrongs) expect(ask(wrong), JSON.stringify(wrong)).toBeNull();
  });
});

describe("opening", () => {
  it("has the calls of the number come here, tells the number and is on", async () => {
    const one = channel();
    await one.connect();
    expect(fake.numberOf(NUMBER).address).toBe(ADDRESS);
    expect(fake.accountOf(ACCOUNT).subscribed).toBe(true);
    expect(one.kept).toEqual({ address: "551155550100", states: [{ is: "connecting" }, { is: "on" }], accounts: [NUMBER], names: ["Acme"], received: [], lost: [] });
  });

  it("changes nothing when it is opened again", async () => {
    const one = channel();
    await (await one.connect()).close();
    const before = fake.changes().length;
    await one.connect();
    expect(fake.changes().slice(before).filter(({ path }) => path === NUMBER)).toEqual([]);
    expect(one.kept.states.at(-1)).toEqual({ is: "on" });
  });

  it("finds its number in an account of many", async () => {
    for (let at = 0; at < 60; at += 1) fake.number(`${at + 1}`, { account: ACCOUNT });
    fake.number("77", { account: ACCOUNT });
    await channel("ch_1", { number: "77" }).connect();
    expect(fake.numberOf("77").address).toBe(ADDRESS);
  });

  it("refuses a credential the service does not take, and what could not be one, and changes nothing", async () => {
    const wrong = [
      channel("ch_1", { typed: { token: "EAAwrong", appSecret: KEY } }), channel("ch_1", { typed: { token: TOKEN } }), channel("ch_1", { typed: { token: "a\r\nb", appSecret: KEY } }),
      channel("ch_1", { number: "4" }), channel("ch_1", { number: "4/../5" }), channel("ch_1", { account: "" }),
    ];
    for (const one of wrong) {
      await expect(one.connect()).rejects.toThrow();
      expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "credentials" });
    }
    expect(fake.changes()).toEqual([]);
  });

  it("refuses a number that is of another account", async () => {
    fake.account("5");
    fake.number("6", { account: "5" });
    const one = channel("ch_1", { number: "6" });
    await expect(one.connect()).rejects.toThrow();
    expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "credentials" });
    expect(fake.changes()).toEqual([]);
  });

  it("registers a number that is not, with the PIN, and that PIN is never used again", async () => {
    fake.becomes(NUMBER, "DISCONNECTED");
    const one = channel("ch_1", { typed: { token: TOKEN, appSecret: KEY, pin: PIN } });
    const connection = await one.connect();
    expect(fake.numberOf(NUMBER).status).toBe("CONNECTED");
    expect(one.secrets.get("pin")?.toString() ?? "").toBe("");
    await connection.close();
    fake.becomes(NUMBER, "DISCONNECTED");
    await expect(one.connect()).rejects.toThrow();
    expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "signed-out" });
    expect(asked().filter((what) => what.endsWith("/register"))).toHaveLength(1);
  });

  it("uses up a PIN even when it was wrong, or was not needed, and asks for another", async () => {
    fake.becomes(NUMBER, "PENDING");
    const one = channel("ch_1", { typed: { token: TOKEN, appSecret: KEY, pin: "000000" } });
    for (const code of [133005, 131031]) {
      one.secrets.set("pin", Buffer.from("000000"));
      fake.refuses(`POST ${NUMBER}/register`, { code });
      await expect(one.connect()).rejects.toThrow();
      expect(one.kept.states.at(-1), `${code}`).toEqual({ is: "refused", why: "signed-out" });
      expect(one.secrets.get("pin")).toHaveLength(0);
    }
    fake.becomes(NUMBER, "CONNECTED");
    one.secrets.set("pin", Buffer.from(PIN));
    await one.connect();
    expect(one.secrets.get("pin")).toHaveLength(0);
    expect(asked().filter((what) => what.endsWith("/register"))).toHaveLength(2);
  });

  it("without a PIN asks for the number to be registered, and tries nothing", async () => {
    fake.becomes(NUMBER, "DISCONNECTED");
    const one = channel();
    await expect(one.connect()).rejects.toThrow();
    expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "signed-out" });
    expect(fake.changes()).toEqual([]);
  });

  it("goes in where nobody else is: no address, or one of ours in the app or in the account", async () => {
    for (const [app, account] of [[null, null], [ADDRESS, null], [`${HERE}ch_9`, `${HERE}ch_9`]] as const) {
      fake.app(app);
      fake.account(ACCOUNT, { address: account, subscribed: account !== null });
      fake.number(NUMBER, { account: ACCOUNT });
      const one = channel();
      await one.connect();
      expect(fake.numberOf(NUMBER).address).toBe(ADDRESS);
      expect(fake.accountOf(ACCOUNT).address, "another channel's address of the account stays").toBe(account);
      await open.pop()!.close();
    }
  });

  it("takes nobody's place: another system anywhere, or another channel on the number itself, and it changes nothing", async () => {
    const theirs = "https://there.invalid/hook";
    for (const [number, account, app] of [[theirs, null, null], [null, theirs, null], [null, null, theirs], [`${HERE}ch_2`, null, null], [ADDRESS, null, theirs]] as const) {
      fake.app(app);
      fake.account(ACCOUNT, { address: account, subscribed: true });
      fake.number(NUMBER, { account: ACCOUNT, address: number, status: "DISCONNECTED" });
      const one = channel("ch_1", { typed: { token: TOKEN, appSecret: KEY, pin: PIN } });
      await expect(one.connect()).rejects.toThrow();
      expect(one.kept.states.at(-1), `${number} ${account} ${app}`).toEqual({ is: "refused", why: "in-use" });
      expect(fake.numberOf(NUMBER).address).toBe(number);
    }
    expect(fake.changes()).toEqual([]);
    expect(said.join("\n")).not.toContain("there.invalid");
  });

  it("points the number here when the address of this server is another now", async () => {
    fake.account(ACCOUNT, { subscribed: true });
    fake.number(NUMBER, { account: ACCOUNT, address: "https://old.invalid/ch_1" });
    await channel().connect();
    expect(fake.numberOf(NUMBER).address).toBe(ADDRESS);
  });

  it("lets go when the channel was of another number and nobody asked for this one, before it changes anything", async () => {
    const one = channel();
    one.ofAnother();
    await expect(one.connect()).rejects.toThrow();
    expect(fake.changes()).toEqual([]);
  });

  it("is limited where the service lets the number only answer, and banned where it lets it nothing", async () => {
    fake.becomes(NUMBER, "RESTRICTED");
    const one = channel();
    await one.connect();
    expect(one.kept.states.at(-1)).toEqual({ is: "on", limited: { until: null } });
    await open.pop()!.close();
    fake.refuses(`GET ${NUMBER}`, { code: 368 }, { code: 131031 });
    for (let time = 0; time < 2; time += 1) {
      await expect(one.connect()).rejects.toThrow();
      expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "banned" });
    }
    fake.becomes(NUMBER, "BANNED");
    await expect(one.connect()).rejects.toThrow();
    expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "banned" });
  });

  it("fails without a refusal, and without the token in it, when the network or the service does", async () => {
    for (const failure of ["no-name", "refused", "cut", "not-json", "redirect"] as const) {
      fake.fail(failure);
      const one = channel(), error = await one.connect().then(() => null, (wrong: unknown) => wrong as Error);
      expect(error, failure).toBeInstanceOf(Error);
      for (let at: unknown = error; at instanceof Error; at = at.cause) for (const secret of [TOKEN, KEY]) expect(`${at.message}\n${at.stack}`).not.toContain(secret);
      expect(one.kept.states, failure).toEqual([{ is: "connecting" }]);
    }
    fake.refuses(`GET ${NUMBER}`, { status: 500, code: 2 });
    await expect(channel().connect()).rejects.toThrow();
    fake.serve(null);
    const unheard = channel();
    await expect(unheard.connect()).rejects.toThrow();
    expect(unheard.kept.states).toEqual([{ is: "connecting" }]);
  });

  it("stops when it is told to, and points nothing here afterwards", async () => {
    const stop = new AbortController();
    fake.fail("silent");
    const opening = channel().connect(stop);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    stop.abort();
    await expect(opening).rejects.toThrow();
    expect(fake.changes()).toEqual([]);
  });
});

describe("once it is on", () => {
  const later = async (ms = HOUR) => { await vi.advanceTimersByTimeAsync(ms); };
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }); });

  it("reads every hour how the number is: a limit begins, and ends", async () => {
    const one = channel();
    await one.connect();
    fake.becomes(NUMBER, "RATE_LIMITED");
    await later(HOUR - 1);
    expect(one.kept.states.at(-1)).toEqual({ is: "on" });
    await later(1);
    expect(one.kept.states.at(-1)).toEqual({ is: "on", limited: { until: null } });
    await later();
    fake.becomes(NUMBER, "CONNECTED");
    await later();
    expect(one.kept.states.slice(-2)).toEqual([{ is: "on", limited: { until: null } }, { is: "on" }]);
  });

  it("says what someone has to mend: the token taken back, the number out, another system in its place", async () => {
    const mend: [() => void, string][] = [
      [() => fake.becomes(NUMBER, "DISCONNECTED"), "signed-out"], [() => fake.becomes(NUMBER, "BANNED"), "banned"],
      [() => { fake.numberOf(NUMBER).address = "https://there.invalid/hook"; }, "in-use"], [() => fake.revoke(), "credentials"],
    ];
    for (const [change, why] of mend) {
      fake.number(NUMBER, { account: ACCOUNT });
      const one = channel(), connection = await one.connect();
      change();
      await later();
      expect(one.kept.states.at(-1)).toEqual({ is: "refused", why });
      const count = fake.calls.length;
      await later(2 * HOUR);
      expect(fake.calls, "and it asks nothing more").toHaveLength(count);
      await connection.close();
    }
  });

  it("says the name the service verified again each time it looks at the number, and none when there is none", async () => {
    fake.number(NUMBER, { account: ACCOUNT });
    const one = channel();
    await one.connect();
    fake.numberOf(NUMBER).verifiedName = "Acme Goods";
    await later();
    fake.numberOf(NUMBER).verifiedName = null;
    await later();
    expect(one.kept.names.filter((name, at) => name !== one.kept.names[at - 1])).toEqual(["Acme", "Acme Goods", ""]);
  });

  it("puts its address back when the number has none, or an old one of this channel", async () => {
    const one = channel();
    await one.connect();
    for (const gone of [null, "https://old.invalid/ch_1"]) {
      fake.numberOf(NUMBER).address = gone;
      await later();
      expect(fake.numberOf(NUMBER).address, `${gone}`).toBe(ADDRESS);
      expect(one.kept.states.at(-1)).toEqual({ is: "on" });
    }
  });

  it("puts nothing back where another is by then: on the number, or behind it once its own is gone", async () => {
    const theirs = "https://there.invalid/hook";
    for (const [number, account, app] of [[theirs, null, null], [`${HERE}ch_2`, null, null], [null, theirs, null], [null, null, theirs]] as const) {
      fake.app(null);
      fake.account(ACCOUNT);
      fake.number(NUMBER, { account: ACCOUNT });
      const one = channel(), connection = await one.connect(), before = fake.changes().length;
      fake.numberOf(NUMBER).address = number;
      fake.accountOf(ACCOUNT).address = account;
      fake.app(app);
      await later();
      expect(one.kept.states.at(-1), `${number} ${account} ${app}`).toEqual({ is: "refused", why: "in-use" });
      expect(fake.changes()).toHaveLength(before);
      expect(fake.numberOf(NUMBER).address).toBe(number);
      await connection.close();
    }
  });

  it("puts nothing back once the channel is off, not even when it was turned off in the middle of the reading", async () => {
    const one = channel(), connection = await one.connect();
    await connection.close();
    expect(await driver.signOut(one.leaving())).toBe(true);
    await later(2 * HOUR);
    expect(fake.numberOf(NUMBER).address).toBeNull();

    const other = await one.connect(), before = fake.changes().length;
    fake.numberOf(NUMBER).address = null;
    fake.fail("silent");
    const count = fake.calls.length;
    await later();
    expect(fake.calls, "it is being read").toHaveLength(count + 1);
    await other.close();
    await later(2 * HOUR);
    expect(fake.changes()).toHaveLength(before);
    expect(fake.numberOf(NUMBER).address).toBeNull();
  });

  it("falls when it cannot ask, and stays when the service only asks for less", async () => {
    const one = channel();
    await one.connect();
    fake.refuses(`GET ${NUMBER}`, { code: 80007 });
    await later();
    expect(one.kept.states.at(-1)).toEqual({ is: "on" });
    fake.fail("no-name");
    await later();
    expect(one.kept.states.at(-1)).toEqual({ is: "down" });
  });

  it("asks nothing more once it is closed, and leaves its address, for the server may only be starting again", async () => {
    await (await channel().connect()).close();
    const count = fake.calls.length;
    await later(3 * HOUR);
    expect(fake.calls).toHaveLength(count);
    expect(fake.numberOf(NUMBER).address).toBe(ADDRESS);
  });
});

describe("a channel that is gone", () => {
  it("takes back only the address it put on the number, with no connection open", async () => {
    const one = channel();
    await (await one.connect()).close();
    expect(await driver.signOut(one.leaving())).toBe(true);
    expect(fake.numberOf(NUMBER).address).toBeNull();
    const before = fake.changes().length;
    for (const address of [null, "https://there.invalid/hook", `${HERE}ch_2`]) {
      fake.numberOf(NUMBER).address = address;
      expect(await driver.signOut(one.leaving())).toBe(true);
      expect(fake.numberOf(NUMBER).address).toBe(address);
    }
    expect(fake.changes()).toHaveLength(before);
  });

  it("says so when the address may still be there, and never rejects", async () => {
    const one = channel();
    await (await one.connect()).close();
    fake.fail("cut");
    expect(await driver.signOut(one.leaving())).toBe(false);
    fake.refuses(`POST ${NUMBER}`, { code: 2 });
    expect(await driver.signOut(one.leaving())).toBe(false);
    one.secrets.clear();
    expect(await driver.signOut(one.leaving())).toBe(false);
    expect(fake.numberOf(NUMBER).address).toBe(ADDRESS);
  });
});

describe("what a call brings", () => {
  const wrote = (id: string, more: object = {}) => ({ from_user_id: "BR.111", id, timestamp: String(Math.floor(Date.now() / 1000) - 5), type: "text", text: { body: id }, ...more });
  const call = (...messages: object[]) => fake.call({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: NUMBER }, messages } }] }] }).body;
  const ids = (one: ReturnType<typeof channel>) => one.kept.received.map(({ id }) => id);

  it("is stored one by one, and is over only once all of it is", async () => {
    const one = channel(), connection = await one.connect();
    let release!: () => void, over = false;
    const held = new Promise<void>((resolve) => { release = resolve; });
    one.whenReceived(async ({ id }) => { if (id === "b") await held; });
    const bringing = connection.called!(call(wrote("a"), wrote("b"), wrote("c"))).then(() => { over = true; });
    await vi.waitFor(() => expect(ids(one)).toEqual(["a"]));
    expect(over).toBe(false);
    release();
    await bringing;
    expect(ids(one)).toEqual(["a", "b", "c"]);
  });

  it("fails when something in it was not stored, and made again brings the rest", async () => {
    const one = channel(), connection = await one.connect();
    let broken = true;
    one.whenReceived(async ({ id }) => { if (id === "b" && broken) throw new Error("the disk is full"); });
    await expect(connection.called!(call(wrote("a"), wrote("b"), wrote("c")))).rejects.toThrow();
    broken = false;
    await connection.called!(call(wrote("a"), wrote("b"), wrote("c")));
    expect(ids(one)).toEqual(["a", "a", "b", "c"]);
  });

  it("does not pass ahead of the call before it", async () => {
    const one = channel(), connection = await one.connect();
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    one.whenReceived(async ({ id }) => { if (id === "a") { await held; throw new Error("not stored"); } });
    const first = connection.called!(call(wrote("a"))), second = connection.called!(call(wrote("b")));
    const failed = expect(first).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(ids(one)).toEqual([]);
    release();
    await Promise.all([failed, second]);
    expect(ids(one), "and one that failed does not hold up the next").toEqual(["b"]);
  });

  it("is over at once when nothing in it is for here, and the log has only its kind", async () => {
    const one = channel(), connection = await one.connect();
    await connection.called!(Buffer.from("not json"));
    await connection.called!(call(wrote("a", { from_user_id: undefined, text: { body: "a secret" } })));
    expect(one.kept.received).toEqual([]);
    expect(said).toHaveLength(2);
    expect(said.join("\n")).toContain("ch_1");
    expect(said.join("\n")).not.toMatch(/secret|not json/);
  });

  it("is not taken by a connection that is closed, so the service makes it again; and closing waits for what is being stored", async () => {
    const one = channel(), connection = await one.connect();
    let release!: () => void, closed = false;
    const held = new Promise<void>((resolve) => { release = resolve; });
    one.whenReceived(() => held);
    const bringing = connection.called!(call(wrote("a"), wrote("b"))), failed = expect(bringing).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const closing = connection.close().then(() => { closed = true; });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(closed).toBe(false);
    release();
    await Promise.all([closing, failed]);
    expect(ids(one)).toEqual(["a"]);
    await expect(connection.called!(call(wrote("c")))).rejects.toThrow();
  });
});

describe("a file", () => {
  const taking = async (one: MessengerConnection, ref: string, max = 1e9) => {
    let bytes = 0;
    await one.media(ref, mediaSink(max, async (part) => { bytes += part.length; }));
    return bytes;
  };

  it("comes whole, from the address it has now, asked for as of this number", async () => {
    fake.offer("77", 200_000);
    const one = await channel().connect();
    expect(await taking(one, "77")).toBe(200_000);
    expect(fake.calls.at(-1)).toMatchObject({ method: "GET", path: "77", query: { phone_number_id: NUMBER } });
  });

  it("is asked for once more when its address is good for no longer by then, and only once", async () => {
    fake.offer("77", 10);
    const one = await channel().connect(), asked = () => fake.calls.filter(({ path }) => path === "77").length;
    fake.expire("77", 1);
    expect(await taking(one, "77")).toBe(10);
    expect(asked()).toBe(2);
    fake.expire("77", 9);
    await expect(taking(one, "77")).rejects.toMatchObject({ status: 404 });
    expect(asked()).toBe(4);
  });

  it("stops at once where it is too large", async () => {
    fake.offer("77", 50_000_000);
    const one = await channel().connect();
    await expect(taking(one, "77", 100_000)).rejects.toBeInstanceOf(MediaTooLargeError);
    expect(fake.handedOver("77")).toBeLessThan(400_000);
  });

  it("is fetched from nowhere but where the service keeps its files: the token would go along", async () => {
    fake.offer("77", 10);
    const one = await channel().connect();
    for (const address of ["https://there.invalid/x", "http://lookaside.fbsbx.com/x", "https://lookaside.fbsbx.com.there.invalid/x", "https://a@there.invalid/x", "https://lookaside.fbsbx.com:8443/x", "nothing"]) {
      fake.moves("77", address);
      const error = await taking(one, "77").then(() => null, (wrong: unknown) => wrong as Error & { status?: number });
      expect(error?.status, address).toBeGreaterThanOrEqual(400);
      expect(String(error?.stack)).not.toContain("there.invalid");
    }
    expect(fake.fetched).toEqual([]);
  });

  it("says when asking again would change nothing, and when it may", async () => {
    fake.offer("77", 10);
    const one = await channel().connect(), wrong = (ref: string) => taking(one, ref).then(() => null, (error: unknown) => error as Error & { status?: number });
    for (const ref of ["78", "../77", ""]) expect((await wrong(ref))?.status, ref).toBeGreaterThanOrEqual(400);
    fake.fail("cut");
    expect(await wrong("77")).toMatchObject({ code: "in-doubt" });
    fake.refuses("GET 77", { code: 4 });
    for (const failed of [await (fake.fail("no-name"), wrong("77")), await wrong("77")]) {
      expect(failed).toBeInstanceOf(Error);
      expect(failed).not.toHaveProperty("status");
      expect(`${failed?.message}${failed?.stack}`).not.toContain(TOKEN);
    }
  });

  it("asked for with a token taken back, tells whoever has to mend it", async () => {
    fake.offer("77", 10);
    const one = channel(), connection = await one.connect();
    fake.revoke();
    await expect(taking(connection, "77")).rejects.toThrow();
    expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "credentials" });
  });
});

describe("what is sent", () => {
  const user = "BR.111", hi = (id: string) => ({ conversation: user, id, reply: true, text: "hi" });
  const became = (id: string, more: object) => fake.call(fake.valueOf({ statuses: [{ id: "wamid.1", timestamp: String(Math.floor(Date.now() / 1000)), biz_opaque_callback_data: id, ...more }] }, NUMBER)).body;
  const failed = (id: string, code: number) => became(id, { status: "failed", errors: [{ code }] });

  it("is known by a call when its answer was lost, though what came with the call could not be stored", async () => {
    const one = channel(), connection = await one.connect();
    fake.wrote(user);
    fake.answerNext("lost-after");
    const going = connection.send(hi("m1"));
    await vi.waitFor(() => expect(fake.taken).toHaveLength(1));
    one.whenReceived(async () => { throw new Error("the disk is full"); });
    const body = JSON.parse(became("m1", { status: "sent" }).toString()) as { entry: { changes: { value: object }[] }[] };
    Object.assign(body.entry[0]!.changes[0]!.value, { messages: [{ id: "w1", from_user_id: user, timestamp: "1", type: "text", text: { body: "x" } }, { id: "w2", from_user_id: user, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "x" } }] });
    await expect(connection.called!(Buffer.from(JSON.stringify(body)))).rejects.toThrow();
    expect(await going).toEqual({ is: "sent", id: "wamid.1" });
  });

  it("and not delivered is said by its own id, and what that says of the account shows", async () => {
    const one = channel(), connection = await one.connect();
    await connection.called!(failed("m1", 131049));
    expect(one.kept.lost).toEqual([["m1", "held-back"]]);
    expect(one.kept.states.at(-1)).toEqual({ is: "on" });
    await connection.called!(failed("m2", 131042));
    expect(one.kept.lost.at(-1)).toEqual(["m2", "payment"]);
    expect(one.kept.states.at(-1)).toEqual({ is: "on", limited: { until: null, why: "payment" } });
    await connection.called!(failed("m3", 190));
    expect(one.kept.states.at(-1)).toEqual({ is: "refused", why: "credentials" });
    expect(await connection.send(hi("m4"))).toMatchObject({ is: "later" });
  });

  it("is waited for when the channel closes, so nobody is written to twice", async () => {
    const connection = await channel().connect(), release = fake.hold();
    fake.wrote(user);
    const going = connection.send(hi("m1"));
    await vi.waitFor(() => expect(fake.taken).toHaveLength(1));
    const closing = connection.close();
    release();
    expect(await going).toMatchObject({ is: "sent" });
    await closing;
  });

  it("shows that it is being written to who wrote last", async () => {
    const connection = await channel().connect();
    await connection.called!(fake.call(fake.valueOf({ messages: [{ id: "w1", from_user_id: user, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "x" } }] }, NUMBER)).body);
    await connection.show(user, "typing");
    expect(fake.signals).toMatchObject([{ message_id: "w1", typing_indicator: { type: "text" } }]);
  });
});

describe("a phone nobody showed is at the service", () => {
  const AT = "+5511975550101", DIGITS = AT.slice(1), USER_ID = "BR.555";
  const hello = { name: "hello", language: "pt_BR", values: [] as string[] };
  const first = (id = "m1", conversation = AT) => ({ conversation, id, reply: false, template: hello });
  const now = () => String(Math.floor(Date.now() / 1000));
  const told = (id: string, more: object) => fake.call(fake.valueOf({ statuses: [{ id: "wamid.out1", timestamp: now(), biz_opaque_callback_data: id, recipient_id: DIGITS, ...more }] }, NUMBER)).body;
  const answer = (from: string) => fake.call(fake.valueOf({ messages: [{ id: "w1", from_user_id: USER_ID, from, timestamp: now(), type: "text", text: { body: "hi" } }] }, NUMBER)).body;
  const ready = async () => {
    fake.template({ name: "hello", language: "pt_BR", category: "UTILITY", status: "APPROVED", parameter_format: "NAMED", components: [{ type: "BODY", text: "Hello" }] });
    const one = channel(), connection = await one.connect();
    return { one, connection };
  };
  const renamed = { is: "renamed", conversation: { id: AT, kind: "direct" }, from: { id: AT }, to: expect.objectContaining({ id: USER_ID }) };

  it("is the address the connection gives for it, and is written to by the phone alone", async () => {
    const { connection } = await ready();
    expect(connection.byPhone!(AT)).toEqual({ id: AT, conversation: AT });
    expect(await connection.send(first())).toMatchObject({ is: "sent" });
    expect(fake.taken[0]!.body).toMatchObject({ to: DIGITS, type: "template" });
    expect(fake.taken[0]!.body).not.toHaveProperty("recipient");
  });

  it("is said to have an id once, by the first notice that brings it", async () => {
    const { one, connection } = await ready();
    await connection.send(first());
    await connection.called!(told("m1", { status: "sent", recipient_user_id: USER_ID }));
    await connection.called!(told("m1", { status: "delivered", recipient_user_id: USER_ID }));
    expect(one.kept.received).toEqual([expect.objectContaining(renamed)]);
  });

  it("is said to have it before what they answer, even with another prefix of the same number", async () => {
    const { one, connection } = await ready();
    await connection.send(first());
    await connection.called!(answer("551175550101"));
    await connection.called!(told("m1", { status: "delivered", recipient_user_id: USER_ID }));
    expect(one.kept.received.map((message) => message.is)).toEqual(["renamed", "message"]);
    expect(one.kept.received[0]).toMatchObject(renamed);
  });

  it("is said again when keeping it failed", async () => {
    const { one, connection } = await ready();
    await connection.send(first());
    one.whenReceived(async () => { throw new Error("the disk is full"); });
    await expect(connection.called!(told("m1", { status: "sent", recipient_user_id: USER_ID }))).rejects.toThrow();
    one.whenReceived(async () => {});
    await connection.called!(told("m1", { status: "sent", recipient_user_id: USER_ID }));
    expect(one.kept.received).toEqual([expect.objectContaining(renamed)]);
  });

  it("that the service has nobody at fails with nothing about who it is, and no phone is written to the log", async () => {
    const { one, connection } = await ready();
    await connection.send(first());
    await connection.called!(told("m1", { status: "failed", errors: [{ code: 131026 }] }));
    expect([one.kept.lost, one.kept.received]).toEqual([[["m1", "gone"]], []]);
    expect(said.join("\n")).not.toContain(DIGITS);
  });

  it("is not who a notice about someone else speaks of", async () => {
    const { one, connection } = await ready();
    await connection.called!(told("other", { status: "sent", recipient_user_id: USER_ID }));
    await connection.called!(answer(DIGITS));
    expect(one.kept.received.map((message) => message.is)).toEqual(["message"]);
  });
});
