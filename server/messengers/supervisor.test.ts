import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAccounts } from "./accounts.ts";
import { openMessengers } from "./db.ts";
import type { ConnectionState, DriverContext, Incoming, MessengerAbilities, MessengerConnection, MessengerDriver, SetupField } from "./driver.ts";
import { createSimulated } from "./drivers/simulated.ts";
import { createVault, FieldError } from "./secrets.ts";
import { ConnectError, createSupervisor, type Supervisor } from "./supervisor.ts";
import { PROFILES } from "./testing/profiles.ts";

const SECOND = 1_000, MINUTE = 60 * SECOND;
const ends: (() => Promise<void> | void)[] = [];
beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const gate = () => { let open!: () => void; const promise = new Promise<void>((done) => { open = done; }); return { promise, open }; };

function fixture({ setup = [], can, ...more }: { setup?: SetupField[]; can?: MessengerAbilities; signOut?: MessengerDriver["signOut"]; open?: (context: DriverContext, usual: () => Promise<MessengerConnection>) => Promise<MessengerConnection> } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-supervisor-")), store = openMessengers(dir), service = createSimulated(can ? { can } : {});
  const channels = new Map(["one", "two"].map((id) => [id, { id, kind: "simulated", settings: {}, on: true }]));
  const opens: { channel: string; at: number }[] = [], contexts: DriverContext[] = [], live = new Map<string, number>();
  let most = 0;
  const driver: MessengerDriver = {
    ...service, setup, ...(more.signOut ? { signOut: more.signOut } : {}),
    async open(context) {
      const { id } = context.channel;
      opens.push({ channel: id, at: Date.now() });
      contexts.push(context);
      live.set(id, (live.get(id) ?? 0) + 1);
      most = Math.max(most, live.get(id)!);
      const left = () => { live.set(id, live.get(id)! - 1); };
      try {
        const connection = await (more.open?.(context, () => service.open(context)) ?? service.open(context));
        let closed = false;
        return { ...connection, async close() { await connection.close(); if (!closed) left(); closed = true; } };
      } catch (error) { left(); throw error; }
    },
  };
  const got: { channel: string; message: Incoming; missed: boolean }[] = [], states: string[] = [], told: string[] = [], over: string[] = [], moved: string[] = [], wiped: string[] = [], connected: string[] = [];
  const io = { call: null as DriverContext["call"] | null, undelivered: (_channel: string, _id: string, _why: string): void => {}, wiped: (channel: string): void => { wiped.push(channel); }, mayResend: (_channel: string, _id: string): boolean => true, receive: async (channel: string, message: Incoming, { missed }: { missed: boolean }) => { got.push({ channel, message, missed }); } };
  const make = (): Supervisor => {
    const made = createSupervisor({
      store, driverOf: (kind) => (kind === "simulated" ? driver : null),
      channels: { channel: (id) => channels.get(id) ?? null, channels: () => [...channels.values()], mayManage: (person) => person === "admin" },
      receive: (channel, message, how) => io.receive(channel, message, how), connected: (channel, by) => { connected.push(`${channel} ${by}`); }, mayResend: (channel, id) => io.mayResend(channel, id), notDelivered: (channel, id, why) => { io.undelivered(channel, id, why); }, callAt: (id) => io.call && { ...io.call, url: `${io.call.url}${id}` },
      changed: (channel, state) => { states.push(`${channel} ${state.is}`); },
      out: (channel, why) => { told.push(`${channel} ${why}`); }, over: (channel) => { over.push(channel); },
      accountChanged: (channel, by) => { moved.push(`${channel} ${by}`); }, bannedSessionEnded: (channel) => { io.wiped(channel); },
    });
    ends.push(() => made.stop());
    return made;
  };
  ends.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const say = (text: string, conversation = "c1", channel = "one") => service.service(channel).write({ is: "message", text, conversation: { id: conversation, kind: "direct" }, from: { id: `of-${conversation}` } });
  const texts = (channel = "one") => got.filter((one) => one.channel === channel).map(({ message }) => (message.is === "message" ? message.text : message.is));
  return { store, channels, service, opens, contexts, got, states, told, over, moved, wiped, connected, io, make, say, texts, most: () => most, live: (channel: string) => live.get(channel) ?? 0 };
}
const refusal = (work: () => unknown) => { try { work(); } catch (error) { if (error instanceof ConnectError || error instanceof FieldError) return error.code; throw error; } return "done"; };

describe("the connections of the channels", () => {
  it("open with the server, only where the channel is wanted on", async () => {
    const f = fixture();
    f.channels.get("two")!.on = false;
    const supervisor = f.make();
    supervisor.start();
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(supervisor.stateOf("two")).toEqual({ is: "off" });
    expect(supervisor.stateOf("nobody")).toEqual({ is: "off" });
    expect(f.opens.map(({ channel }) => channel)).toEqual(["one"]);
    expect(f.states).toEqual(["one connecting", "one on"]);
    expect(supervisor.connectionOf("one")).not.toBeNull();
    expect(supervisor.connectionOf("two")).toBeNull();
  });

  it("take the bot out of a group, and say it was not when the channel is not on or its service cannot", async () => {
    const asked: string[] = [], f = fixture({ open: async ({ channel: { id } }, usual) => ({ ...await usual(), leave: id === "one" ? async (group: string) => { asked.push(group); return group === "g1"; } : undefined }) });
    const supervisor = f.make();
    expect(await supervisor.leave("one", "g1")).toBe(false);
    supervisor.start();
    await pass();
    expect([await supervisor.leave("one", "g1"), await supervisor.leave("one", "g2"), await supervisor.leave("two", "g1"), await supervisor.leave("nobody", "g1")]).toEqual([true, false, false, false]);
    expect(asked).toEqual(["g1", "g2"]);
  });

  it("are one for each channel, even when two people ask at once, or while it opens", async () => {
    const held = gate(), f = fixture({ open: async (_context, usual) => { await held.promise; return usual(); } }), supervisor = f.make();
    supervisor.start();
    void supervisor.connect("one", {}, "admin");
    void supervisor.connect("one", {}, "admin");
    await pass();
    held.open();
    await pass(5 * SECOND);
    expect(f.most()).toBe(1);
    expect(f.live("one")).toBe(1);
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
  });

  it("are refused to a channel that is not wanted on, not there, or of a kind nobody has", async () => {
    const f = fixture(), supervisor = f.make();
    f.channels.get("two")!.on = false;
    f.channels.set("three", { id: "three", kind: "pigeon", settings: {}, on: true });
    expect(refusal(() => supervisor.connect("two", {}, "admin"))).toBe("off");
    expect(refusal(() => supervisor.connect("nobody", {}, "admin"))).toBe("missing");
    expect(refusal(() => supervisor.connect("three", {}, "admin"))).toBe("kind");
    supervisor.start();
    await pass();
    expect(supervisor.stateOf("three")).toEqual({ is: "down" });
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
  });

  it("say who connected a channel once it is on, and not before, nor when nobody asked", async () => {
    const held = gate(), f = fixture({ open: async (context, usual) => { if (context.channel.id === "two") await held.promise; return usual(); } }), supervisor = f.make();
    supervisor.start();
    await pass();
    expect(f.connected, "the server opening it is nobody asking").toEqual([]);
    void supervisor.connect("two", {}, "lia");
    await pass();
    expect(f.connected, "still opening").toEqual([]);
    held.open();
    await pass();
    expect(f.connected).toEqual(["two lia"]);
    f.service.service("two").fall();
    await pass(20 * MINUTE);
    expect([supervisor.stateOf("two"), f.connected], "opened again by itself").toEqual([{ is: "on" }, ["two lia"]]);
  });

  it("say nobody connected a channel that did not open", async () => {
    const f = fixture({ open: async () => { throw new Error("no"); } }), supervisor = f.make();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect([supervisor.stateOf("one"), f.connected]).toEqual([{ is: "down" }, []]);
  });

  it("close when asked, and stay closed", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.channels.get("one")!.on = false;
    await supervisor.disconnect("one");
    expect(supervisor.stateOf("one")).toEqual({ is: "off" });
    await pass(20 * MINUTE);
    expect([f.live("one"), f.live("two"), f.opens.length]).toEqual([0, 1, 2]);
    expect(f.told).toEqual([]);
  });

  it("do not come back to a channel turned off while it was waiting to try again", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.service.service("one").fall();
    f.channels.get("one")!.on = false;
    await pass(20 * MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "off" });
    expect(f.opens.filter(({ channel }) => channel === "one")).toHaveLength(1);
    expect(f.told).toEqual([]);
  });
});

describe("the name a service verified for the account", () => {
  it("is held as said, one line of a bounded length, gone with the server, and never stored or logged", async () => {
    const said = vi.spyOn(console, "warn").mockImplementation(() => {}), log = vi.spyOn(console, "log").mockImplementation(() => {});
    const f = fixture(), supervisor = f.make();
    f.service.service("one").nameAs("Front Desk");
    void supervisor.connect("one", {}, "admin");
    void supervisor.connect("two", {}, "admin");
    await pass();
    expect(supervisor.accountNameOf("two")).toBeNull();
    expect(supervisor.accountNameOf("one")).toBe("Front Desk");
    f.contexts[0]!.accountName("  Acme\n\u202eGoods\u0007 ");
    expect(supervisor.accountNameOf("one")).toBe("Acme Goods");
    f.contexts[0]!.accountName("x".repeat(500));
    expect(supervisor.accountNameOf("one")).toBe("x".repeat(100));
    f.contexts[0]!.accountName(" ");
    expect(supervisor.accountNameOf("one")).toBeNull();
    f.contexts[0]!.accountName("Acme Goods");
    for (const table of f.store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) expect(JSON.stringify(f.store.db.prepare(`SELECT * FROM ${table.name}`).all())).not.toContain("Acme Goods");
    await supervisor.stop();
    f.service.service("one").nameAs("");
    const again = f.make();
    again.start();
    await pass();
    expect(again.accountNameOf("one")).toBeNull();
    expect(JSON.stringify([...said.mock.calls, ...log.mock.calls])).not.toContain("Acme");
    await again.stop();
  });

  it("is forgotten when the channel opens again, until the new connection says it", async () => {
    const f = fixture(), supervisor = f.make();
    void supervisor.connect("one", {}, "admin");
    await pass();
    f.contexts[0]!.accountName("Acme Goods");
    f.service.service("one").fall();
    await pass(MINUTE);
    expect(f.opens).toHaveLength(2);
    expect(supervisor.accountNameOf("one")).toBeNull();
  });

  it("goes when the channel is turned off or removed", async () => {
    const f = fixture(), supervisor = f.make();
    f.service.service("one").nameAs("Front Desk");
    f.service.service("two").nameAs("Back Office");
    void supervisor.connect("one", {}, "admin");
    void supervisor.connect("two", {}, "admin");
    await pass();
    f.channels.get("one")!.on = false;
    await supervisor.disconnect("one");
    expect(supervisor.accountNameOf("one")).toBeNull();
    f.channels.delete("two");
    await supervisor.disconnect("two");
    expect(supervisor.accountNameOf("two")).toBeNull();
  });

  it("goes with the credential it was read with, also when the new one opens nothing yet", async () => {
    const f = fixture({ setup: [{ name: "token", secret: true }], can: { ...createSimulated().can, needsPublicAddress: true } }), supervisor = f.make();
    f.io.call = { url: "https://bots.example.com/hooks/mg_", token: "code", ours: () => "this" };
    void supervisor.connect("one", { token: "first" }, "admin");
    await pass();
    f.contexts[0]!.accountName("Acme Goods");
    f.io.call = null;
    await supervisor.connect("one", { token: "second" }, "admin");
    expect(supervisor.accountNameOf("one")).toBeNull();
  });
});

describe("a connection that falls", () => {
  it("is opened again, waiting longer each time and never more than five minutes", async () => {
    let broken = true;
    const f = fixture({ open: async (context, usual) => { if (broken && context.channel.id === "one") throw new Error("no way there"); return usual(); } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const supervisor = f.make();
    supervisor.start();
    await pass(30 * MINUTE);
    const at = f.opens.filter(({ channel }) => channel === "one").map((one) => one.at), waits = at.slice(1).map((one, index) => (one - at[index]!) / SECOND);
    expect(waits.slice(0, 11)).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 300, 300]);
    expect(f.most()).toBe(1);
    broken = false;
    await pass(5 * MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
  });

  it("starts from the short wait again only after it held for a while", async () => {
    const f = fixture(), supervisor = f.make(), service = f.service.service("one");
    supervisor.start();
    await pass();
    const again = async () => { const before = f.opens.length, from = Date.now(); while (f.opens.length === before) await pass(SECOND); return (Date.now() - from) / SECOND; };
    const waits: number[] = [];
    for (let turn = 0; turn < 3; turn++) { service.fall(); await pass(); waits.push(await again()); await pass(); }
    await pass(MINUTE);
    service.fall();
    await pass();
    waits.push(await again());
    expect(waits).toEqual([1, 2, 4, 1]);
  });

  it("is told once after ten minutes out, and the notice ends when it is back", async () => {
    let broken = false;
    const f = fixture({ open: async (_context, usual) => { if (broken) throw new Error("no"); return usual(); } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const supervisor = f.make();
    supervisor.start();
    await pass();
    f.over.length = 0;
    broken = true;
    f.service.service("one").fall();
    await pass(10 * MINUTE - 1);
    expect(f.told).toEqual([]);
    await pass(1);
    expect(f.told).toEqual(["one down"]);
    await pass(60 * MINUTE);
    expect(f.told).toEqual(["one down"]);
    expect(f.over).toEqual([]);
    broken = false;
    await pass(5 * MINUTE);
    expect(f.over).toEqual(["one"]);
  });

  it("says nothing of a short fall", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.service.service("one").fall();
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "down" });
    expect(supervisor.connectionOf("one")).toBeNull();
    await pass(30 * MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(f.told).toEqual([]);
  });

  it("leaves the other channels as they were", async () => {
    const held = gate(), f = fixture({ open: async (context, usual) => { if (context.channel.id === "one") await held.promise; return usual(); } }), supervisor = f.make();
    supervisor.start();
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "connecting" });
    f.say("hi", "c1", "two");
    await pass();
    expect(f.texts("two")).toEqual(["hi"]);
    f.service.service("one").refuse("banned");
    held.open();
    await pass(MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "refused", why: "banned" });
    expect(supervisor.stateOf("two")).toEqual({ is: "on" });
    expect(f.opens.filter(({ channel }) => channel === "two")).toHaveLength(1);
  });

  it("never puts what went wrong in the log, which may quote the credential", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = fixture({ open: async () => { throw new Error("GET https://service.test/bot777:AAbbCC failed"); } });
    f.make().start();
    await pass(MINUTE);
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls.map((call) => call.map(String)))).not.toContain("AAbbCC");
  });
});

describe("a service that refuses the account", () => {
  it("is told at once and not tried again, not even when the server starts again", async () => {
    const f = fixture(), supervisor = f.make(), service = f.service.service("one");
    supervisor.start();
    await pass();
    service.refuse("banned");
    await pass(60 * MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "refused", why: "banned" });
    expect(f.told).toEqual(["one banned"]);
    expect(f.opens.filter(({ channel }) => channel === "one")).toHaveLength(1);
    expect(f.live("one")).toBe(0);
    await supervisor.stop();
    const again = f.make();
    again.start();
    await pass(60 * MINUTE);
    expect(again.stateOf("one")).toEqual({ is: "refused", why: "banned" });
    expect(f.opens.filter(({ channel }) => channel === "one")).toHaveLength(1);
    // The server may have stopped before it was told: whoever hears it keeps what was (host/messenger-trigger-outage.ts).
    expect(f.told).toEqual(["one banned", "one banned"]);
  });

  it("because another system reads its messages stays out through a restart, with that as the reason", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.service.service("one").refuse("in-use");
    await pass(MINUTE);
    expect(f.told).toEqual(["one in-use"]);
    await supervisor.stop();
    const again = f.make(), opened = f.opens.length;
    again.start();
    await pass(60 * MINUTE);
    expect(again.stateOf("one")).toEqual({ is: "refused", why: "in-use" });
    expect(f.opens.slice(opened).map(({ channel }) => channel)).toEqual(["two"]);
  });

  it("is tried again when someone connects the channel, and the notice ends once it is on", async () => {
    const f = fixture(), supervisor = f.make(), service = f.service.service("one");
    supervisor.start();
    await pass();
    service.refuse("credentials");
    await pass();
    service.accept();
    f.over.length = 0;
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(f.over).toEqual(["one"]);
    await supervisor.stop();
    const again = f.make();
    again.start();
    await pass();
    expect(again.stateOf("one"), "the refusal is behind it").toEqual({ is: "on" });
  });

  it("takes the session it ended, and keeps what was typed", async () => {
    const f = fixture({ setup: [{ name: "token", secret: true }] }), supervisor = f.make();
    await supervisor.connect("one", { token: "t" }, "admin");
    await pass();
    f.contexts[0]!.secrets.write("session", Buffer.from("s"));
    f.service.service("one").refuse("signed-out");
    await pass();
    expect(f.store.db.prepare("SELECT name FROM secrets").all().map(({ name }) => name)).toEqual(["token"]);
  });
});

describe("a service that bans the account", () => {
  const TOKEN: SetupField[] = [{ name: "token", secret: true }];
  const parts = (f: ReturnType<typeof fixture>) => f.store.db.prepare("SELECT channel FROM sessions").all().map(({ channel }) => channel);
  async function banned(io: (f: ReturnType<typeof fixture>) => void = () => {}) {
    const f = fixture({ setup: TOKEN }), supervisor = f.make();
    io(f);
    for (const id of ["one", "two"]) await supervisor.connect(id, { token: "t" }, "admin");
    await pass();
    for (const context of f.contexts) context.session.commit({ write: [{ name: "creds/me", value: Buffer.from("s") }] });
    f.service.service("one").refuse("banned");
    await pass();
    return { f, supervisor };
  }

  it("takes the session with it, says so once, and keeps what was typed and the other channels", async () => {
    const { f, supervisor } = await banned();
    expect(supervisor.stateOf("one")).toEqual({ is: "refused", why: "banned" });
    expect(parts(f)).toEqual(["two"]);
    expect(f.wiped).toEqual(["one"]);
    expect(f.store.db.prepare("SELECT channel, name FROM secrets ORDER BY channel").all().map((row) => ({ ...row }))).toEqual([{ channel: "one", name: "token" }, { channel: "two", name: "token" }]);
    await supervisor.stop();
    f.make().start();
    await pass();
    expect(f.wiped).toEqual(["one"]);
  });

  it("says nothing of a session where there was none", async () => {
    const f = fixture({ setup: TOKEN }), supervisor = f.make();
    await supervisor.connect("one", { token: "t" }, "admin");
    await pass();
    f.service.service("one").refuse("banned");
    await pass();
    expect(f.wiped).toEqual([]);
  });

  it("is not said of a session that ended some other way", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.contexts[0]!.session.commit({ write: [{ name: "creds/me", value: Buffer.from("s") }] });
    f.service.service("one").refuse("signed-out");
    await pass();
    expect([parts(f), f.wiped]).toEqual([[], []]);
  });

  it("cut short before the session went, ends it when the server starts again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let stopped = true;
    const { f, supervisor } = await banned((one) => { one.io.wiped = (channel) => { if (stopped) throw new Error("the server died"); one.wiped.push(channel); }; });
    expect(parts(f), "neither gone nor said").toHaveLength(2);
    expect(f.wiped).toEqual([]);
    await supervisor.stop();
    stopped = false;
    const again = f.make();
    again.start();
    await pass();
    expect(again.stateOf("one")).toEqual({ is: "refused", why: "banned" });
    expect(parts(f)).toEqual(["two"]);
    expect(f.wiped).toEqual(["one"]);
  });
});

describe("an account nobody paired in time", () => {
  const step = () => ({ show: "qr", value: "take-this-account", until: Date.now() + MINUTE }) as const;

  it("waits for someone to ask again, through a restart, with no notice and nothing left of the attempt", async () => {
    const f = fixture({ setup: [{ name: "phone", secret: true, optional: true }] }), supervisor = f.make(), service = f.service.service("one");
    service.askToPair(step());
    await supervisor.connect("one", { phone: "p" }, "admin");
    await pass();
    f.contexts[0]!.session.commit({ write: [{ name: "creds/me", value: Buffer.from("half") }] });
    service.refuse("unpaired");
    await pass(60 * MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "refused", why: "unpaired" });
    expect(f.told).toEqual([]);
    expect(f.opens).toHaveLength(1);
    expect(f.store.db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    await supervisor.stop();
    const again = f.make();
    f.channels.delete("two");
    again.start();
    await pass(60 * MINUTE);
    expect(again.stateOf("one")).toEqual({ is: "refused", why: "unpaired" });
    expect([f.opens.length, f.told]).toEqual([1, []]);
    service.accept();
    await again.connect("one", {}, "admin");
    await pass();
    expect(again.stateOf("one")).toEqual({ is: "on" });
  });

  it("is not out while someone pairs it, and is told ten minutes after it was on and fell", async () => {
    const f = fixture(), supervisor = f.make(), service = f.service.service("one");
    service.askToPair(step());
    await supervisor.connect("one", {}, "admin");
    await pass(11 * MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "pairing" });
    expect(f.told).toEqual([]);
    service.accept();
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    service.askToPair(step());
    service.fall();
    await pass(10 * MINUTE - 1);
    expect(f.told).toEqual([]);
    await pass(1);
    expect(f.told, "nobody asked for this pairing").toEqual(["one down"]);
  });

  it("counts the ten minutes from when the pairing gave way to something else", async () => {
    let context!: DriverContext;
    const f = fixture({ open: async (given) => { context = given; return new Promise<never>((_, fail) => { given.signal.addEventListener("abort", () => fail(new Error("stopped"))); }); } }), supervisor = f.make();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await supervisor.connect("one", {}, "admin");
    await pass(5 * MINUTE);
    context.state({ is: "pairing" });
    await pass(20 * MINUTE);
    context.state({ is: "connecting" });
    await pass(10 * MINUTE - 1);
    expect(f.told).toEqual([]);
    await pass(1);
    expect(f.told).toEqual(["one down"]);
  });
});

describe("a message the service took and did not deliver", () => {
  it("is told by its channel and its id, until that connection is closed, and what goes wrong there stays here", async () => {
    const f = fixture(), lost: string[] = [], supervisor = f.make();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    f.io.undelivered = (channel, id, why) => { lost.push(`${channel} ${id} ${why}`); if (id === "bad") throw new Error("the disk is full"); };
    supervisor.start();
    await pass();
    const { notDelivered } = f.contexts[0]!;
    notDelivered("m-0", "held-back");
    expect(() => notDelivered("bad", "gone")).not.toThrow();
    expect(lost).toEqual(["one m-0 held-back", "one bad gone"]);
    f.channels.get("one")!.on = false;
    await supervisor.disconnect("one");
    notDelivered("m-1", "gone");
    expect(lost).toHaveLength(2);
  });
});

describe("an account that owes the service", () => {
  it("is told apart from one it limited, also when one follows the other", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    const { state } = f.contexts[0]!;
    state({ is: "on", limited: { until: null } });
    state({ is: "on", limited: { until: null, why: "payment" } });
    state({ is: "on", limited: { until: null, why: "payment" } });
    expect(supervisor.stateOf("one")).toEqual({ is: "on", limited: { until: null, why: "payment" } });
    expect(f.told).toEqual(["one limited", "one unpaid"]);
    state({ is: "on", limited: { until: null } });
    expect(f.told.at(-1)).toBe("one limited");
    const had = f.over.length;
    state({ is: "on" });
    expect(f.over.length).toBe(had + 1);
  });
});

describe("an account the service limited", () => {
  const full = async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.over.length = 0;
    return { ...f, supervisor, one: f.service.service("one") };
  };

  it("stays on and says until when, told once and over when the limit is", async () => {
    const f = await full(), until = Date.now() + 60 * MINUTE;
    f.one.limit({ until });
    f.one.limit({ until });
    await pass(20 * MINUTE);
    expect(f.supervisor.stateOf("one")).toEqual({ is: "on", limited: { until } });
    expect(f.supervisor.connectionOf("one"), "it goes on answering").not.toBeNull();
    expect([f.told, f.over, f.opens.length]).toEqual([["one limited"], [], 2]);
    f.one.limit({ until: null });
    await pass();
    expect(f.supervisor.stateOf("one"), "a new end is shown, and not told again").toEqual({ is: "on", limited: { until: null } });
    expect(f.told).toEqual(["one limited"]);
    f.one.limit(null);
    await pass();
    expect(f.supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(f.over).toEqual(["one"]);
  });

  it("is not told again after a short fall, and is after a notice that took its place", async () => {
    const f = await full();
    f.one.limit({ until: null });
    f.one.fall();
    await pass(MINUTE);
    expect(f.supervisor.stateOf("one")).toEqual({ is: "on", limited: { until: null } });
    expect([f.told, f.over]).toEqual([["one limited"], []]);
    f.one.askToPair({ show: "qr", value: "v", until: Date.now() + MINUTE });
    f.one.fall();
    await pass(11 * MINUTE);
    f.one.accept();
    await pass();
    expect(f.told).toEqual(["one limited", "one down", "one limited"]);
  });
});

describe("the session kept for a connection", () => {
  it("is out of its reach once it is closed", async () => {
    const f = fixture(), supervisor = f.make();
    await supervisor.connect("one", {}, "admin");
    await pass();
    f.contexts[0]!.session.commit({ write: [{ name: "key/1", value: Buffer.from("new") }] });
    await supervisor.connect("one", {}, "admin");
    await pass();
    const old = f.contexts[0]!.session, current = f.contexts[1]!.session;
    expect(() => old.commit({ write: [{ name: "key/1", value: Buffer.from("old") }] })).toThrow(/closed/);
    expect(() => old.read(["key/1"])).toThrow(/closed/);
    expect(() => old.names("key")).toThrow(/closed/);
    expect(current.read(["key/1"]).get("key/1")?.toString(), "connecting again with nothing typed keeps it").toBe("new");
  });

  it("asks whether a message goes again of its own channel, and no is the answer once it is closed or that cannot be told", async () => {
    const f = fixture(), supervisor = f.make(), asked: string[] = [];
    f.io.mayResend = (channel, id) => { asked.push(`${channel} ${id}`); return id === "a-0"; };
    await supervisor.connect("one", {}, "admin");
    await pass();
    const { mayResend } = f.contexts[0]!;
    expect(["a-0", "b-0"].map(mayResend)).toEqual([true, false]);
    expect(asked).toEqual(["one a-0", "one b-0"]);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    f.io.mayResend = () => { throw new Error("the database is closed"); };
    expect(mayResend("a-0")).toBe(false);
    expect(warned.mock.calls.flat().join()).not.toContain("a-0");
    f.io.mayResend = () => true;
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect(mayResend("a-0")).toBe(false);
    expect(f.contexts[1]!.mayResend("a-0")).toBe(true);
  });

  it("loses what is past its time even while the channel is quiet", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.contexts[0]!.session.commit({ write: [{ name: "sent/1", value: Buffer.from("x"), until: Date.now() + 5 * MINUTE }] });
    const left = () => f.store.db.prepare("SELECT count(*) AS n FROM sessions").get();
    await pass(4 * MINUTE);
    expect(left()).toEqual({ n: 1 });
    await pass(60 * MINUTE);
    expect(left()).toEqual({ n: 0 });
  });
});

describe("the credential", () => {
  const setup: SetupField[] = [{ name: "token", secret: true }, { name: "account", secret: false }];
  const token = (context: DriverContext) => context.secrets.read("token")?.toString();

  it("goes to the connection, and a new one takes the place of the old with all that came from it", async () => {
    const f = fixture({ setup }), supervisor = f.make();
    await supervisor.connect("one", { token: "old", account: "12" }, "admin");
    await pass();
    expect(token(f.contexts[0]!)).toBe("old");
    f.contexts[0]!.secrets.write("session", Buffer.from("s"));
    f.contexts[0]!.cursor.write("7");
    await supervisor.connect("one", { token: "new" }, "admin");
    await pass();
    expect(token(f.contexts[1]!)).toBe("new");
    expect([f.contexts[1]!.secrets.read("session"), f.contexts[1]!.cursor.read()]).toEqual([null, null]);
    expect(f.most()).toBe(1);
  });

  it("is asked for when there is none, and the one there stays when what was typed is refused", async () => {
    const f = fixture({ setup }), supervisor = f.make();
    expect(refusal(() => supervisor.connect("one", {}, "admin"))).toBe("missing");
    await supervisor.connect("one", { token: "t" }, "admin");
    await pass();
    expect(refusal(() => supervisor.connect("one", { token: "u", colour: "red" }, "admin"))).toBe("unknown");
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect(token(f.contexts.at(-1)!)).toBe("t");
  });

  it("comes with the address the connection learnt: kept through a restart, never in the clear, and gone with the credential", async () => {
    const f = fixture({ setup: [{ name: "token", secret: true }] }), supervisor = f.make();
    supervisor.start();
    await supervisor.connect("one", { token: "t" }, "admin");
    await pass();
    expect(supervisor.addressOf("one")).toBeNull();
    f.contexts.at(-1)!.address("https://chat.test/acme_bot");
    expect([supervisor.addressOf("one"), supervisor.addressOf("two")]).toEqual(["https://chat.test/acme_bot", null]);
    expect(Buffer.from(f.store.db.prepare("SELECT sealed FROM addresses").get()!.sealed as Uint8Array).includes("acme_bot")).toBe(false);
    await supervisor.stop();
    const again = f.make();
    again.start();
    await pass();
    expect(again.addressOf("one")).toBe("https://chat.test/acme_bot");
    const old = f.contexts.findLast(({ channel }) => channel.id === "one")!;
    expect(old.channel.address).toBe("https://chat.test/acme_bot");
    await again.connect("one", { token: "another" }, "admin");
    await pass();
    expect(again.addressOf("one")).toBeNull();
    expect(() => old.address("https://chat.test/acme_bot")).toThrow(/closed/);
    expect(again.addressOf("one")).toBeNull();
  });

  it("is out of reach of a connection already closed", async () => {
    const f = fixture({ setup }), supervisor = f.make();
    await supervisor.connect("one", { token: "old" }, "admin");
    await pass();
    await supervisor.connect("one", { token: "new" }, "admin");
    await pass();
    const old = f.contexts[0]!;
    expect(() => old.secrets.write("token", Buffer.from("old"))).toThrow();
    expect(() => old.secrets.clear()).toThrow();
    expect(() => old.secrets.read("token")).toThrow();
    expect(() => old.cursor.write("1")).toThrow();
    await expect(old.receive({} as Incoming)).rejects.toThrow();
    old.state({ is: "refused", why: "banned" });
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(token(f.contexts[1]!)).toBe("new");
  });

  it("goes with the channel: when it is removed, or if it was while the server was down", async () => {
    const f = fixture({ setup }), supervisor = f.make();
    await supervisor.connect("one", { token: "a" }, "admin");
    await supervisor.connect("two", { token: "b" }, "admin");
    await pass();
    const kept = () => f.store.db.prepare("SELECT channel FROM secrets").all().map(({ channel }) => channel);
    f.channels.get("two")!.on = false;
    await supervisor.disconnect("two");
    expect(kept(), "only turned off").toEqual(["one", "two"]);
    f.channels.delete("one");
    await supervisor.disconnect("one");
    expect(kept()).toEqual(["two"]);
    await supervisor.stop();
    f.channels.delete("two");
    f.make().start();
    expect(kept()).toEqual([]);
  });
});

describe("a device of the account", () => {
  const paired = async (signOut: NonNullable<MessengerDriver["signOut"]>, can?: MessengerAbilities) => {
    const f = fixture({ signOut, can }), supervisor = f.make();
    if (can?.needsPublicAddress) f.io.call = { url: "https://bots.example.com/hooks/", token: "made-up", ours: () => "this" };
    supervisor.start();
    await pass();
    f.contexts[0]!.session.commit({ write: [{ name: "creds/main", value: Buffer.from("key") }] });
    f.contexts[0]!.secrets.write("token", Buffer.from("typed"));
    const rows = () => f.store.db.prepare("SELECT channel FROM sessions UNION ALL SELECT channel FROM secrets").all().length;
    return { ...f, supervisor, rows, removed: () => { f.channels.delete("one"); return supervisor.disconnect("one"); } };
  };

  it("leaves the account once its connection is closed and before its session goes, when the channel is removed", async () => {
    const at: unknown[] = [], f = await paired(async ({ reason, channel, session, secrets }) => { at.push([reason, channel.id, channel.settings, f.live("one"), session.read(["creds/main"]).get("creds/main")?.toString(), secrets.read("token")?.toString()]); return true; });
    Object.assign(f.channels.get("one")!, { settings: { page: "p1" } });
    await f.supervisor.connect("one", {}, "admin");
    await pass();
    expect(await f.removed()).toEqual({ stays: false });
    expect([at, f.rows()]).toEqual([[["removed", "one", { page: "p1" }, 0, "key", "typed"]], 0]);
  });

  it("is asked too when the channel is only turned off, and what is kept of it stays", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const signOut of [vi.fn(async () => true), vi.fn(async () => false), vi.fn(async () => { throw new Error("no"); })]) {
      const f = await paired(signOut);
      f.channels.get("one")!.on = false;
      expect(await f.supervisor.disconnect("one"), "nobody has anything to do by hand").toEqual({ stays: false });
      expect(signOut).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "disabled" }));
      expect([f.rows(), f.supervisor.stateOf("one")]).toEqual([2, { is: "off" }]);
    }
  });

  it("is not asked of a channel turned on again meanwhile", async () => {
    const signOut = vi.fn(async () => true), f = await paired(signOut);
    expect(await f.supervisor.disconnect("one")).toEqual({ stays: false });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("leaves it too from a channel that was already off", async () => {
    const signOut = vi.fn(async () => true), f = await paired(signOut);
    f.channels.get("one")!.on = false;
    await f.supervisor.stop();
    const again = f.make();
    again.start();
    f.channels.delete("one");
    expect(await again.disconnect("one")).toEqual({ stays: false });
    expect(signOut).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: "removed", channel: expect.objectContaining({ id: "one" }) }));
    expect(f.rows()).toBe(0);
  });

  it("may stay, and is said to, when it could not leave; its session goes all the same", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const signOut of [async () => false, async () => { throw new Error("5511900000001"); }]) {
      const f = await paired(signOut);
      expect(await f.removed()).toEqual({ stays: true });
      expect(f.rows()).toBe(0);
    }
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls), "Security: nothing of the error").not.toContain("5511900000001");
  });

  it("says that what may stay is this server's address, for a kind the service calls", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = await paired(async () => false, { ...createSimulated().can, needsPublicAddress: true });
    expect(await f.removed()).toEqual({ stays: true, address: true });
  });

  it("is waited for ten seconds and no more, and writes nothing after", async () => {
    let given!: Parameters<NonNullable<MessengerDriver["signOut"]>>[0];
    const f = await paired((context) => { given = context; return new Promise(() => {}); }), done = vi.fn();
    void f.removed().then(done);
    await pass(9 * SECOND);
    expect(done).not.toHaveBeenCalled();
    await pass(SECOND);
    expect([done.mock.calls, given.signal.aborted, f.rows()]).toEqual([[[{ stays: true }]], true, 0]);
    expect(() => given.session.commit({ write: [{ name: "creds/main", value: Buffer.from("late") }] })).toThrow();
    expect(() => given.secrets.read("token")).toThrow();
    expect(f.rows()).toBe(0);
  });

  it("does not hold a server that stops", async () => {
    const f = await paired(() => new Promise(() => {})), done = vi.fn();
    void f.removed().then(done);
    await pass();
    await f.supervisor.stop();
    expect(done).toHaveBeenCalledExactlyOnceWith({ stays: true });
  });

  it("is none where nothing was kept", async () => {
    const signOut = vi.fn(async () => false), f = fixture({ signOut }), supervisor = f.make();
    supervisor.start();
    await pass();
    f.channels.delete("one");
    expect(await supervisor.disconnect("one")).toEqual({ stays: false });
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe("pairing", () => {
  const step = (until: number) => ({ show: "qr", value: "take-this-account", until }) as const;

  it("is shown while it is good, only to who connects the channel, and nowhere else", async () => {
    const said = (["log", "warn", "error", "info"] as const).map((how) => vi.spyOn(console, how).mockImplementation(() => {}));
    const f = fixture(), supervisor = f.make(), service = f.service.service("one");
    service.askToPair(step(Date.now() + MINUTE));
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "pairing" });
    expect(supervisor.pairingOf("one", "admin")).toEqual(step(Date.now() + MINUTE));
    expect(supervisor.pairingOf("one", "lia")).toBeNull();
    expect(JSON.stringify([f.states, f.told, f.over, said.map(({ mock }) => mock.calls)])).not.toContain("take-this");
    await pass(MINUTE);
    expect(supervisor.pairingOf("one", "admin")).toBeNull();
    service.askToPair(step(Date.now() + MINUTE));
    service.accept();
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(supervisor.pairingOf("one", "admin")).toBeNull();
  });

  it("goes when the channel is disconnected in the middle of it", async () => {
    const f = fixture(), supervisor = f.make();
    f.service.service("one").askToPair(step(Date.now() + MINUTE));
    await supervisor.connect("one", {}, "admin");
    await pass();
    await supervisor.disconnect("one");
    expect(supervisor.pairingOf("one", "admin")).toBeNull();
    expect(supervisor.stateOf("one")).toEqual({ is: "off" });
  });
});

describe("what was written while the channel was out", () => {
  it("comes once, in order, and marked, and what comes after it is not", async () => {
    const f = fixture(), supervisor = f.make();
    supervisor.start();
    await pass();
    f.say("before");
    await pass(SECOND);
    f.service.service("one").fall();
    await pass();
    f.say("first"); f.say("aside", "c2"); f.say("second");
    await pass(SECOND);
    f.say("now");
    await pass();
    expect(f.got.map(({ message, missed }) => [message.is === "message" && message.text, missed])).toEqual([["before", false], ["first", true], ["aside", true], ["second", true], ["now", false]]);
  });

  it("is not lost when the server stops in the middle of storing it", async () => {
    const f = fixture(), supervisor = f.make(), held = gate(), keep = f.io.receive, asked = vi.fn();
    f.io.receive = async (...args) => { asked(); await held.promise; await keep(...args); };
    supervisor.start();
    await pass();
    f.say("one"); f.say("two");
    await pass();
    expect(asked).toHaveBeenCalledTimes(1);
    const stopped = vi.fn(), stopping = supervisor.stop().then(stopped);
    await pass();
    expect(stopped).not.toHaveBeenCalled();
    held.open();
    await stopping;
    expect(f.texts()).toEqual(["one"]);
    expect([f.live("one"), f.live("two")]).toEqual([0, 0]);
    f.make().start();
    await pass();
    expect(f.texts()).toEqual(["one", "two"]);
  });
});

describe("stopping", () => {
  it("leaves no timer behind and opens nothing more", async () => {
    const f = fixture({ open: async (context, usual) => { if (context.channel.id === "one") throw new Error("no"); return usual(); } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const supervisor = f.make();
    supervisor.start();
    await pass(5 * SECOND);
    await supervisor.stop();
    const before = f.opens.length;
    expect(vi.getTimerCount()).toBe(0);
    expect(refusal(() => supervisor.connect("one", {}, "admin"))).toBe("stopping");
    await pass(30 * MINUTE);
    expect(f.opens).toHaveLength(before);
    expect(f.told).toEqual([]);
  });
});

it("starts no clock for a channel that falls as the server stops", async () => {
  const f = fixture(), supervisor = f.make();
  supervisor.start();
  await pass();
  const stopping = supervisor.stop();
  f.service.service("one").fall();
  await stopping;
  expect(vi.getTimerCount()).toBe(0);
});

it("goes on when whoever hears of a state fails", async () => {
  const f = fixture();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  f.states.push = () => { throw new Error("no room"); };
  const supervisor = f.make();
  supervisor.start();
  await pass();
  expect(supervisor.stateOf("one")).toEqual({ is: "on" } satisfies ConnectionState);
});

describe("the account of a channel", () => {
  const WHO = "r".repeat(43);
  /** On with one account, and then turned off by the phone. */
  async function signedOut() {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = fixture(), supervisor = f.make(), service = f.service.service("one"), accounts = createAccounts(f.store);
    service.be("number-one");
    supervisor.start();
    await pass(SECOND);
    f.contexts.find(({ channel }) => channel.id === "one")!.account("number-one").write(Buffer.from("four today"));
    service.refuse("signed-out");
    await pass(SECOND);
    service.accept();
    return { ...f, supervisor, service, accounts };
  }

  it("stays the same when it is paired again, with its notebook", async () => {
    const { supervisor, moved, accounts, contexts } = await signedOut();
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect([supervisor.stateOf("one"), moved, accounts.waits("one", WHO, 1)]).toEqual([{ is: "on" }, [], false]);
    expect(contexts.at(-1)!.account("number-one").read()!.toString()).toBe("four today");
  });

  it("is another when who may connect it pairs another, and who did it is told", async () => {
    const { supervisor, service, moved, accounts, contexts } = await signedOut();
    service.be("number-two");
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect([supervisor.stateOf("one"), moved, accounts.waits("one", WHO, 1), accounts.waits("two", WHO, 1)]).toEqual([{ is: "on" }, ["one admin"], true, false]);
    expect(contexts.at(-1)!.account("number-two").read()).toBeNull();
  });

  it("is refused when it is another and nobody asked, and the session of it goes", async () => {
    const { supervisor, service, moved, accounts, told, contexts, store } = await signedOut();
    await supervisor.connect("one", {}, "admin");
    await pass(SECOND);
    contexts.at(-1)!.session.commit({ write: [{ name: "key/1", value: Buffer.from("k") }] });
    service.be("number-two");
    service.fall();
    await pass(5 * SECOND);
    expect([supervisor.stateOf("one"), told.at(-1), moved, accounts.waits("one", WHO, 1)]).toEqual([{ is: "refused", why: "signed-out" }, "one signed-out", [], false]);
    expect(store.db.prepare("SELECT count(*) AS n FROM sessions").get()!.n).toBe(0);
    await supervisor.connect("one", {}, "admin");
    await pass();
    expect([supervisor.stateOf("one"), moved]).toEqual([{ is: "on" }, ["one admin"]]);
  });

  it("is refused when who asked may not connect the channel any more", async () => {
    const { supervisor, service, moved } = await signedOut();
    service.be("number-two");
    await supervisor.connect("one", {}, "lia");
    await pass();
    expect([supervisor.stateOf("one"), moved]).toEqual([{ is: "refused", why: "signed-out" }, []]);
  });

  it("does not change by a connection that is over", async () => {
    const { supervisor, contexts, accounts, channels, moved } = await signedOut();
    await supervisor.connect("one", {}, "admin");
    await pass();
    const context = contexts.at(-1)!, notebook = context.account("number-one");
    channels.get("one")!.on = false;
    await supervisor.disconnect("one");
    expect(() => context.account("number-two")).toThrow();
    expect(() => notebook.write(Buffer.from("x"))).toThrow();
    expect([moved, accounts.waits("one", WHO, 1)]).toEqual([[], false]);
  });

  it("is refused once, however often the connection says it while it closes", async () => {
    const held = gate(), f = fixture({ open: async (_context, usual) => { const one = await usual(); return { ...one, close: async () => { await held.promise; await one.close(); } }; } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const supervisor = f.make();
    f.service.service("one").be("number-one");
    supervisor.start();
    await pass(SECOND);
    const { account } = f.contexts.find(({ channel }) => channel.id === "one")!;
    for (let time = 0; time < 2; time += 1) expect(() => account("number-two")).toThrow();
    await pass();
    held.open();
    await pass(SECOND);
    expect([supervisor.stateOf("one"), f.told, f.moved]).toEqual([{ is: "refused", why: "signed-out" }, ["one signed-out"], []]);
  });
});

describe("a channel its service calls", () => {
  const call = { url: "https://here.invalid/hooks/mg_", token: "t", ours: () => "this" as const };

  it("does not open without an address, says so in ten minutes, and opens by itself once there is one", async () => {
    const f = fixture({ can: PROFILES.templates }), supervisor = f.make();
    f.channels.delete("two");
    supervisor.start();
    await pass(MINUTE);
    expect([f.opens, supervisor.stateOf("one"), f.told]).toEqual([[], { is: "down" }, []]);
    await pass(10 * MINUTE);
    expect([f.opens, f.told]).toEqual([[], ["one down"]]);
    f.io.call = call;
    await pass(5 * MINUTE);
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(f.contexts[0]!.call).toMatchObject({ url: "https://here.invalid/hooks/mg_one", token: "t" });
    expect(f.over).toEqual(["one"]);
  });

  it("is the only one told of an address, and the only one that waits for it", async () => {
    const f = fixture(), supervisor = f.make();
    f.io.call = call;
    supervisor.start();
    await pass();
    expect(supervisor.stateOf("one")).toEqual({ is: "on" });
    expect(f.contexts[0]!.call).toBeUndefined();
  });
});

it("asks to leave with the address the service calls, where it calls", async () => {
  const asked: unknown[] = [];
  for (const [can, url] of [[PROFILES.templates, "https://here.invalid/hooks/mg_one"], [undefined, undefined]] as const) {
    const f = fixture({ ...(can ? { can } : {}), signOut: async ({ call }) => { asked.push(call?.url); return true; } }), supervisor = f.make();
    f.io.call = { url: "https://here.invalid/hooks/mg_", token: "t", ours: () => "this" };
    createVault(f.store).secretsOf("one").write("key", Buffer.from("k"));
    supervisor.start();
    await pass();
    f.channels.get("one")!.on = false;
    await supervisor.disconnect("one");
    expect(asked.at(-1)).toBe(url);
  }
  expect(asked).toHaveLength(2);
});
