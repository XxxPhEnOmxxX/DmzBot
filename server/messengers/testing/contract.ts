// What every connection must do, whichever service it is for. A new connection runs this battery against its own fake
// of the service, and enters the registry only once it passes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { undeclared } from "../abilities.ts";
import { mediaSink, MediaTooLargeError, type CallKeys, type CallRequest, type ConnectionState, type DriverContext, type Incoming, type MediaKind, type MessageTemplate, type MessengerConnection, type MessengerDriver, type MessengerRef, type OutMedia, type Outgoing, type RefusedSend, type SessionEntry } from "../driver.ts";
import { createRegistry } from "../registry.ts";

/** A connection, and its service as a test drives it from the other side. */
export interface ContractRig {
  driver: MessengerDriver;
  channel: MessengerRef;
  /** What the setup of this channel left sealed. */
  secrets?: Record<string, string>;
  /** The service's own id for the conversation or the person a test calls by that name, where it takes no name for one. */
  ids?: { conversation(name: string): string; sender(name: string): string };
  /** Someone writes to the channel in a direct conversation. Says the id the connection must give the message. */
  write(message: { conversation: string; sender: string; text: string }): string;
  /** Someone sends a sound to the channel: recorded there and then, recorded and passed on, as a file, or as a recording
   * the service does not say whether was passed on. False where the service always says. */
  sound(how: "recorded" | "forwarded" | "file" | "unclear"): boolean;
  /** Someone sends what this connection does not read, such as a sticker or a place. False where it reads everything. */
  odd(conversation: string, sender: string): boolean;
  /** Another system starts reading the account's messages in place of this one. False where the service lets both. */
  takeOver(): boolean;
  /** Someone has that phone at the service, and never wrote here. Left out where it tells nobody by their phone. */
  knows?(phone: string, sender: string): void;
  /** The device of who got `text` could not read it, and asks the connection for it. Whether it came again. Left out where
   * a connection keeps nothing of what it sent. */
  askAgain?(text: string): Promise<boolean>;
  /** The service's side of its calls to this server. Left out only where it makes none. */
  calls?: {
    /** It checks the address it was given, with the token that came along, and waits to hear `text`. */
    hello(token: string, text: string): CallRequest;
    /** It brings what someone wrote. */
    news(message: { id: string; conversation: string; sender: string; text: string }): CallRequest;
  };
  /** Left out only where nothing is written from a template. */
  templates?: {
    approve(template: MessageTemplate): void;
    /** Someone wrote, longer ago than the service lets them be answered. */
    wroteLongAgo(conversation: string, sender: string): void;
  };
  /** The service takes `text` back after it had taken it: it was not delivered. Left out where it never says so later. */
  failLater?(text: string, why: RefusedSend): void;
  /** A file waits at the service. Says the reference a message would bring it by. Left out by a connection that does not
   * bring files yet: what the battery asks of them is then skipped, and said to be. */
  offer?(kind: MediaKind, bytes: number): string;
  /** How many bytes of that file were taken from the service; none until that is known. */
  handedOver?(ref: string): number;
  /** The texts that reached the service, in order. */
  arrived(): string[];
  /** How the service answers the next message sent. */
  answerNext(answer: "later" | "refused" | "unknown"): void;
  /** The service takes the messages sent from now on, and answers none until released. */
  hold(): () => void;
  /** The groups of the service. Left out by a connection that takes part in none, or does not bring them yet: what the
   * battery asks of them is then skipped, and said to be. */
  groups?: {
    /** What the account is called, as someone would type it. */
    account: string;
    put(group: string): void;
    takeOut(group: string): void;
    /** Someone who is not the account comes into it; left out where the service never tells. */
    enter?(group: string, sender: string): void;
    /** The group goes on under another id. False where that never happens. */
    move(group: string, to: string): boolean;
    /** What the bot may read and write there changes. False where the service never says. */
    let(group: string, may: { reads: "all" | "mentioned"; writes: boolean }): boolean;
    /** Someone writes there, to the bot by the service's own mark if it `calls`, or in answer to someone's `quoted` words. Says the id. */
    write(message: { group: string; sender: string; text: string; calls?: boolean; quoted?: { sender: string; text: string } }): string;
  };
  /** Whether the service still has this server as one of the devices of the account. Only where the connection has `signOut`. */
  inAccount?(): boolean;
  end?(): Promise<void> | void;
}

const gate = () => {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
};
const nothing = async function* (): AsyncGenerator<Uint8Array> {};

/** A connection that runs in a thread of its own takes longer than the usual second. */
const waitFor = <T>(check: () => T | Promise<T>): Promise<T> => vi.waitFor(check, { timeout: 20_000, interval: 10 });

/** What a channel keeps of a session, in memory, for a test that opens a connection by itself. */
export function memorySession(): DriverContext["session"] {
  const kept = new Map<string, SessionEntry>(), good = (one: SessionEntry | undefined) => one && (one.until === undefined || one.until > Date.now());
  return {
    read: (names) => new Map(names.flatMap((name) => (good(kept.get(name)) ? [[name, kept.get(name)!.value]] : []))),
    names: (kind) => [...kept.values()].filter((one) => good(one) && one.name.startsWith(`${kind}/`)).map(({ name }) => name),
    commit({ write = [], remove = [] }) {
      for (const name of remove) kept.delete(name);
      for (const one of write) kept.set(one.name, one);
    },
  };
}

export function messengerContract(name: string, make: () => ContractRig | Promise<ContractRig>): void {
  describe(`the contract of a connection: ${name}`, () => {
    let rig: ContractRig, opened: { connection: MessengerConnection; stop: AbortController }[], ids: number;
    /** The channel's own storage, which outlives each connection. */
    let point: string | null, address: string | null, secrets: Map<string, Buffer>, session: DriverContext["session"], stored: Incoming[], states: ConnectionState[], accounts: string[], lost: [string, RefusedSend][];
    let store: (message: Incoming) => Promise<void>, mayResend: (id: string) => boolean;

    beforeEach(async () => {
      rig = await make();
      [opened, ids, point, address, stored, states, accounts, lost] = [[], 0, null, null, [], [], [], []];
      session = memorySession();
      secrets = new Map(Object.entries(rig.secrets ?? {}).map(([key, value]) => [key, Buffer.from(value)]));
      store = async (message) => { stored.push(message); };
      mayResend = () => true;
    });
    afterEach(async () => {
      await Promise.all(opened.map(({ connection }) => connection.close()));
      await rig.end?.();
    });

    const context = (stop: AbortController): DriverContext => ({
      channel: rig.channel, address: (value) => { address = value; }, accountName: () => {}, account(id) { accounts.push(id); return { read: () => null, write: () => {} }; },
      secrets: { read: (key) => secrets.get(key) ?? null, write: (key, value) => { secrets.set(key, Buffer.from(value)); }, clear: () => secrets.clear() },
      session,
      cursor: { read: () => point, write: (value) => { point = value; } },
      receive: (message) => store(message), state: (next) => { states.push(next); }, pairing: () => {}, mayResend: (id) => mayResend(id), notDelivered: (id, why) => { lost.push([id, why]); }, signal: stop.signal,
    });
    const open = async () => {
      const stop = new AbortController(), connection = await rig.driver.open(context(stop));
      opened.push({ connection, stop });
      return connection;
    };
    const texts = () => stored.map((message) => message.is === "message" ? message.text : message.is);
    const where = (name = "c1") => rig.ids?.conversation(name) ?? name, whose = (name = "c1") => rig.ids?.sender(`of-${name}`) ?? `of-${name}`;
    const say = (text: string, name = "c1") => rig.write({ conversation: where(name), sender: whose(name), text });
    /** Answers someone who wrote: the one thing every service allows. */
    const ready = async () => {
      say("hello");
      const connection = await open();
      await waitFor(() => expect(texts()).toContain("hello"));
      return connection;
    };
    const answer = (more: Partial<Outgoing> = {}): Outgoing => ({ conversation: where(), id: `m${++ids}`, reply: true, text: "hi", ...more });
    const file = (kind: MediaKind, bytes: number): OutMedia => ({ kind, name: "file", mime: "application/octet-stream", bytes, read: nothing });

    it("declares every ability, and the registry takes it", () => {
      expect(undeclared(rig.driver.can)).toBeNull();
      expect(createRegistry([rig.driver]).driverOf(rig.driver.kind)).toBe(rig.driver);
      expect(rig.driver.identitySpace(rig.channel)).toBe(rig.driver.identitySpace({ ...rig.channel }));
      expect(rig.driver.identitySpace(rig.channel)).not.toBe("");
    });

    it("opens the conversation by an HTTPS address that carries the text, or says it has none yet", () => {
      const link = rig.driver.link(rig.channel, "a b&c");
      if (link === null) return;
      expect(new URL(link).protocol).toBe("https:");
      expect(decodeURIComponent(link.replaceAll("+", " "))).toContain("a b&c");
    });

    it("knows once it is open the address that starts a conversation, by itself or by what it told of it", async () => {
      await open();
      const link = rig.driver.link({ ...rig.channel, ...(address === null ? {} : { address }) }, "a-token");
      expect(new URL(link!).protocol).toBe("https:");
      expect(link).toContain("a-token");
    });

    it("tells which account it is of, when it can, before it is open and the same each time", async () => {
      const first = await open(), told = [...accounts];
      await first.close();
      await ready();
      expect(new Set(accounts).size, "one account").toBeLessThanOrEqual(1);
      expect(accounts, "once in each opening, and never after it").toEqual([...told, ...told]);
    });

    it("says of what it does not read that it came, and goes on to what follows", async () => {
      await open();
      if (!rig.odd(where(), whose())) return;
      say("after");
      await waitFor(() => expect(texts()).toEqual([undefined, "after"]));
      expect(stored[0]).toMatchObject({ is: "message", unsupported: expect.any(String), conversation: { id: where() }, from: { id: whose() } });
      expect(stored[1]).not.toHaveProperty("unsupported");
    });

    it("stops, and says why, when another system reads the messages in its place", async () => {
      const connection = await ready();
      if (!rig.takeOver()) return;
      await waitFor(() => expect(states.at(-1)).toEqual({ is: "refused", why: "in-use" }));
      expect(await connection.send(answer())).toMatchObject({ is: "later" });
    });

    it("says it is on once it is open", async () => {
      await open();
      expect(states.at(-1)).toEqual({ is: "on" });
    });

    it("brings what was written, in order, with who, where and when", async () => {
      const first = say("one"), before = Date.now();
      await open();
      const second = say("two");
      await waitFor(() => expect(texts()).toEqual(["one", "two"]));
      expect(stored.map(({ id }) => id)).toEqual([first, second]);
      expect(stored[0]).toMatchObject({ is: "message", conversation: { id: where(), kind: "direct" }, from: { id: whose() }, forwarded: false, ownNumber: false });
      expect(Math.abs(stored[0]!.at - before)).toBeLessThan(60_000);
    });

    it("tells a recording of who wrote from one passed on and from a sound file, and what is not clear is no recording of theirs", async () => {
      await open();
      const own = (news: Incoming | undefined) => news?.is === "message" && !news.forwarded && news.media?.[0]?.kind === "voice";
      const brought = async (how: Parameters<ContractRig["sound"]>[0]) => {
        const had = stored.length;
        if (!rig.sound(how)) return null;
        await waitFor(() => expect(stored).toHaveLength(had + 1));
        return stored[had];
      };
      expect(await brought("recorded")).toMatchObject({ forwarded: false, media: [{ kind: "voice" }] });
      expect(await brought("forwarded")).toMatchObject({ forwarded: true });
      expect(await brought("file")).toMatchObject({ media: [{ kind: "audio" }] });
      const unclear = await brought("unclear");
      if (unclear) expect(own(unclear)).toBe(false);
    });

    it("moves its point only after the message is stored", async () => {
      const { promise, open: resolve } = gate(), asked = vi.fn();
      store = async (message) => { asked(); await promise; stored.push(message); };
      say("one");
      await open();
      await waitFor(() => expect(asked).toHaveBeenCalled());
      const waiting = point;
      expect(waiting).toBeNull();
      resolve();
      await waitFor(() => expect(texts()).toEqual(["one"]));
    });

    it("keeps its point when a message could not be stored, and brings it again before the next", async () => {
      const keep = store, failed = vi.fn();
      store = async () => { failed(); throw new Error("the disk is full"); };
      const lost = say("one");
      say("two");
      const connection = await open();
      await waitFor(() => expect(failed).toHaveBeenCalled());
      await connection.close();
      expect(point).toBeNull();
      store = keep;
      await open();
      await waitFor(() => expect(texts()).toEqual(["one", "two"]));
      expect(stored[0]!.id).toBe(lost);
    });

    it("brings what was written while it was closed", async () => {
      await (await ready()).close();
      say("meanwhile");
      await open();
      await waitFor(() => expect(texts().at(-1)).toBe("meanwhile"));
    });

    it("sends, and says the id the service gave", async () => {
      const connection = await ready(), sent = [await connection.send(answer({ text: "a" })), await connection.send(answer({ text: "b" }))];
      expect(sent).toEqual([{ is: "sent", id: expect.any(String) }, { is: "sent", id: expect.any(String) }]);
      expect(new Set(sent.map((one) => one.is === "sent" && one.id)).size).toBe(2);
      expect(rig.arrived()).toEqual(["a", "b"]);
    });

    it("takes what a bot starts to who wrote before, also once it is opened again", async () => {
      await (await ready()).close();
      expect(await (await open()).send(answer({ reply: false, text: "news" }))).toMatchObject({ is: "sent" });
      expect(rig.arrived()).toEqual(["news"]);
    });

    it("gives the address of a phone with nothing asked of the service, and never where it finds people", async () => {
      const connection = await open();
      if (!connection.byPhone) return;
      expect(connection.find).toBeUndefined();
      const one = connection.byPhone("+15550100");
      expect(one).toEqual({ id: expect.any(String), conversation: expect.any(String) });
      expect(connection.byPhone("+15550100")).toEqual(one);
      expect(connection.byPhone("+15550199").id).not.toBe(one.id);
      expect([rig.arrived(), stored], "nothing is written, and nothing is told").toEqual([[], []]);
    });

    it("finds by their phone who is at the service, nobody for one it does not know, and rejects when it could not ask", async () => {
      const connection = await open();
      if (!rig.knows) return void expect(connection.find).toBeUndefined();
      rig.knows("+15550100", whose());
      expect(await connection.find!("+15550100")).toEqual({ id: whose(), conversation: expect.any(String) });
      expect(await connection.find!("+15550199")).toBeNull();
      await connection.close();
      await expect(connection.find!("+15550100")).rejects.toThrow();
      expect(rig.arrived(), "nothing is written by looking").toEqual([]);
      expect(stored).toEqual([]);
    });

    it("gives a message again to who could not read it, only while the core allows it", async () => {
      const connection = await ready(), asked: string[] = [], message = answer({ text: "secret" });
      if (!rig.askAgain) return;
      await connection.send(message);
      expect(await rig.askAgain("secret")).toBe(true);
      mayResend = (id) => { asked.push(id); return false; };
      expect(await rig.askAgain("secret")).toBe(false);
      expect(asked).toEqual([message.id]);
      expect(await rig.askAgain("never sent")).toBe(false);
    });

    it("tells a wait, a refusal and a doubt apart", async () => {
      const connection = await ready();
      rig.answerNext("later");
      const later = await connection.send(answer());
      expect(later.is === "later" && later.afterMs > 0, JSON.stringify(later)).toBe(true);
      rig.answerNext("refused");
      expect(await connection.send(answer())).toEqual({ is: "refused", why: expect.stringMatching(/^(?:blocked-by-them|window|gone|too-large|unsupported|template|held-back|payment)$/) });
      rig.answerNext("unknown");
      expect(await connection.send(answer())).toEqual({ is: "unknown" });
      expect(await connection.send(answer())).toMatchObject({ is: "sent" });
    });

    it("sends once what it is asked to send twice, if it says so", async () => {
      const connection = await ready(), message = answer({ text: "once" });
      if (!rig.driver.can.sameIdOnRetry) return;
      rig.answerNext("unknown");
      await connection.send(message);
      await connection.send(message);
      await connection.send(message);
      expect(rig.arrived()).toEqual(["once"]);
    });

    it("refuses what its own limits do not take, before the service sees it", async () => {
      const connection = await ready(), { text, choices, media } = rig.driver.can;
      expect(await connection.send(answer({ text: "x".repeat(text.max + 1) }))).toEqual({ is: "refused", why: "too-large" });
      expect(await connection.send(answer({ choices: Array.from({ length: choices + 1 }, (_, at) => `${at}`) }))).toEqual({ is: "refused", why: "unsupported" });
      for (const kind of ["image", "document", "audio", "voice"] as const) {
        expect(await connection.send(answer({ media: file(kind, media.out[kind] + 1) })), kind).toEqual({ is: "refused", why: media.out[kind] ? "too-large" : "unsupported" });
      }
      expect(rig.arrived()).toEqual([]);
    });

    it("hands over a file whole, and stops a larger one before its end", async (test) => {
      const { offer } = rig;
      if (!offer) return test.skip();
      const connection = await ready(), got: Uint8Array[] = [], take = async (part: Uint8Array) => { got.push(part); };
      await connection.media(offer("document", 200_000), mediaSink(200_000, take));
      expect(Buffer.concat(got)).toHaveLength(200_000);
      got.length = 0;
      const large = offer("document", 5_000_000);
      await expect(connection.media(large, mediaSink(200_000, take))).rejects.toBeInstanceOf(MediaTooLargeError);
      expect(Buffer.concat(got).length).toBeLessThanOrEqual(200_000);
      await waitFor(() => expect(rig.handedOver!(large)).toBeGreaterThan(0));
      expect(rig.handedOver!(large)).toBeLessThan(2_500_000);
    });

    it("leaves the account when the channel is removed, and only turned off it can be opened again", async (test) => {
      const { signOut } = rig.driver;
      if (!signOut) return test.skip();
      const leave = (reason: "removed" | "disabled") => { const { channel, session, secrets, call, signal } = context(new AbortController()); return signOut({ channel, session, secrets, call, signal, reason }); };
      await (await ready()).close();
      const typed = [...secrets];
      expect(await leave("disabled")).toBe(true);
      expect([...secrets], "what was typed is the core's to delete").toEqual(typed);
      await (await open()).close();
      expect(rig.inAccount!()).toBe(true);
      expect(await leave("disabled")).toBe(true);
      expect(await leave("removed"), "after it was turned off").toBe(true);
      expect(rig.inAccount!()).toBe(false);
      expect([...secrets]).toEqual(typed);
    });

    it("gives up leaving the account when it is told to", async (test) => {
      const { signOut } = rig.driver;
      if (!signOut) return test.skip();
      await (await ready()).close();
      const stop = new AbortController(), { channel, session, secrets, call, signal } = context(stop);
      stop.abort();
      expect(await signOut({ channel, session, secrets, call, signal, reason: "removed" })).toBe(false);
      expect(rig.inAccount!()).toBe(true);
    });

    describe("in a group", () => {
      const asks = (what: string, test: (groups: NonNullable<ContractRig["groups"]>, id: (name: string) => string) => Promise<void>) => it(what, async (context) => {
        if (!rig.groups) return context.skip();
        await test(rig.groups, (group) => rig.ids?.conversation(group) ?? group);
      });

      it("offers to leave one and to list them only where it takes part in some", async () => {
        const connection = await open();
        if (rig.driver.can.groups === "none") expect([connection.leave, connection.groups]).toEqual([undefined, undefined]);
        else if (rig.groups) expect(connection.leave).toBeTypeOf("function");
      });

      asks("tells once, and in order, that the bot came in, what was written, and that it is out", async (groups, id) => {
        const { put, write, takeOut } = groups;
        put(id("g1"));
        write({ group: id("g1"), sender: whose(), text: "one" });
        takeOut(id("g1"));
        await open();
        await waitFor(() => expect(stored.at(-1)?.is).toBe("left"));
        const told = stored.filter(({ is }) => is !== "group");
        expect(told.map((news) => (news.is === "message" ? news.text : news.is))).toEqual(["joined", "one", "left"]);
        expect(told[0]).toMatchObject({ is: "joined", bot: true });
        for (const news of told) expect(news.conversation).toMatchObject({ id: id("g1"), kind: "group" });
      });

      asks("tells of each person who comes in once, only where it says it does, and never of the account as a person", async ({ put, enter }, id) => {
        if (!enter) return;
        put(id("g1"));
        for (const who of ["c1", "c2"]) enter(id("g1"), whose(who));
        await open();
        await waitFor(() => expect(stored.filter(({ is }) => is === "joined").length).toBeGreaterThan(rig.driver.can.tellsNewcomers ? 2 : 0));
        const came = stored.flatMap((news) => (news.is === "joined" && !news.bot ? [news] : []));
        expect(came.map((news) => news.from.id)).toEqual(rig.driver.can.tellsNewcomers ? [whose("c1"), whose("c2")] : []);
        expect(new Set(came.map((news) => news.id)).size).toBe(came.length);
        for (const news of came) expect(news.conversation).toMatchObject({ id: id("g1"), kind: "group" });
      });

      asks("says that a group goes on under another id, and what follows is there", async ({ put, write, move }, id) => {
        put(id("g1"));
        await open();
        if (!move(id("g1"), id("g2"))) return;
        write({ group: id("g2"), sender: whose(), text: "after" });
        await waitFor(() => expect(texts()).toContain("after"));
        const moves = stored.filter(({ is }) => is === "moved");
        expect(moves.length).toBeGreaterThan(0);
        for (const news of moves) expect(news).toMatchObject({ conversation: { id: id("g1"), kind: "group" }, to: id("g2") });
        expect(stored.at(-1)!.conversation.id).toBe(id("g2"));
      });

      asks("says what the bot may read and write there, as it changes", async (groups, id) => {
        groups.put(id("g1"));
        await open();
        for (const may of [{ reads: "all", writes: false }, { reads: "all", writes: true }] as const) {
          if (!groups.let(id("g1"), may)) return;
          await waitFor(() => expect(stored.at(-1)).toMatchObject({ is: "group", conversation: { id: id("g1"), kind: "group" }, ...may }));
        }
      });

      asks("takes the bot as called by the service's own mark, and not by its name typed", async (groups, id) => {
        groups.put(id("g1"));
        groups.let(id("g1"), { reads: "all", writes: true });
        groups.write({ group: id("g1"), sender: whose(), text: `ask ${groups.account} tomorrow` });
        groups.write({ group: id("g1"), sender: whose(), text: "now", calls: true });
        await open();
        await waitFor(() => expect(stored.filter(({ is }) => is === "message")).toHaveLength(2));
        expect(stored.flatMap((news) => (news.is === "message" ? [news.mentioned] : []))).toEqual([false, true]);
      });

      asks("brings what a message answers apart from its own words", async (groups, id) => {
        groups.put(id("g1"));
        groups.write({ group: id("g1"), sender: whose(), text: "is this so", calls: true, quoted: { sender: whose("c2"), text: "pay it today" } });
        await open();
        await waitFor(() => expect(stored.some(({ is }) => is === "message")).toBe(true));
        const news = stored.find((one) => one.is === "message") as Extract<Incoming, { is: "message" }>;
        expect(news).toMatchObject({ from: { id: whose() }, forwarded: false, quoted: { text: "pay it today", from: { id: whose("c2") } } });
        expect(news.text).toContain("is this so");
        expect(news.text).not.toContain("pay it today");
      });

      asks("leaves when it is told to, and lists only those it is in", async (groups, id) => {
        groups.put(id("g1"));
        groups.put(id("g2"));
        const connection = await open();
        await waitFor(() => expect(stored.filter(({ is }) => is === "joined")).toHaveLength(2));
        const list = async () => (await connection.groups?.())?.map((one) => one.id).sort();
        if (connection.groups) expect(await list()).toEqual([id("g1"), id("g2")].sort());
        expect(await connection.leave!(id("g1"))).toBe(true);
        if (connection.groups) expect(await list()).toEqual([id("g2")]);
        await connection.close();
        expect(await connection.leave!(id("g2"))).toBe(false);
      });
    });

    describe("called by its service", () => {
      const keys = (more: Partial<CallKeys> = {}): CallKeys => ({ secret: (name) => secrets.get(name) ?? Buffer.from("no such key"), token: "the-token", ...more });
      const asks = (what: string, test: (calls: NonNullable<ContractRig["calls"]>, driver: NonNullable<MessengerDriver["calls"]>) => Promise<void> | void) => it(what, async (context) => {
        if (!rig.driver.can.needsPublicAddress) return context.skip();
        await test(rig.calls!, rig.driver.calls!);
      });
      const news = (id: string, text = id) => ({ id, conversation: where(), sender: whose(), text });
      const headersOf = ({ method, header, query }: CallRequest) => ({ method, header, query });

      it("says how a call is proven exactly where it is called", () => {
        expect([rig.driver.calls !== undefined, rig.calls !== undefined]).toEqual([rig.driver.can.needsPublicAddress, rig.driver.can.needsPublicAddress]);
      });

      asks("knows a call of the service by its bytes, and none that was changed or made with another key", (calls, driver) => {
        const call = calls.news(news("m1"));
        expect(driver.mayRead(headersOf(call))).toBe(true);
        expect(driver.proves(call, keys())).toEqual({ is: "proven" });
        expect(driver.proves({ ...call, body: Buffer.concat([call.body, Buffer.from(" ")]) }, keys())).toBeNull();
        expect(driver.proves(call, keys({ secret: () => Buffer.from("another key") }))).toBeNull();
        expect(driver.proves({ ...call, header: () => undefined }, keys())).toBeNull();
      });

      asks("does not have a body read that carries no proof at all", (calls, driver) => {
        const call = headersOf(calls.news(news("m1")));
        for (const said of [undefined, "", "nothing like it"]) expect(driver.mayRead({ ...call, header: () => said }), `${said}`).toBe(false);
      });

      asks("answers the check of its address only with the right token, and that proves nothing else", (calls, driver) => {
        expect(driver.proves(calls.hello("the-token", "1158201444"), keys())).toEqual({ is: "echo", text: "1158201444" });
        for (const token of ["another", "", "the-token-and-more"]) expect(driver.proves(calls.hello(token, "1158201444"), keys()), token).toBeNull();
      });

      asks("resolves a call once all it brought is stored, and rejects when it was not", async (calls) => {
        const { promise, open: resolve } = gate(), keep = store, done = vi.fn(), connection = await open(), { body } = calls.news(news("m1"));
        store = async (message) => { await promise; await keep(message); };
        const called = connection.called!(body).then(done);
        await new Promise((passed) => setTimeout(passed, 20));
        expect(done).not.toHaveBeenCalled();
        resolve();
        await called;
        expect(texts()).toEqual(["m1"]);
        expect(stored[0]).toMatchObject({ is: "message", id: "m1", conversation: { id: where(), kind: "direct" }, from: { id: whose() } });
        store = async () => { throw new Error("the disk is full"); };
        await expect(connection.called!(calls.news(news("m2")).body)).rejects.toThrow();
        store = keep;
        await connection.called!(calls.news(news("m2")).body);
        expect(stored.map(({ id }) => id)).toEqual(["m1", "m2"]);
      });

      asks("takes no call once it is closed, so the service makes it again", async (calls) => {
        const connection = await open();
        await connection.close();
        await expect(connection.called!(calls.news(news("m1")).body)).rejects.toThrow();
        expect(stored).toEqual([]);
      });
    });

    describe("with templates", () => {
      const visit: MessageTemplate = { name: "visit", language: "en", category: "utility", text: "Hello, {{who}}. We come on {{day}}.", fields: ["who", "day"], usable: true, state: "APPROVED" };
      const asks = (what: string, test: (templates: NonNullable<ContractRig["templates"]>, connection: MessengerConnection) => Promise<void>) => it(what, async (context) => {
        if (rig.driver.can.starts !== "template") return context.skip();
        rig.templates!.approve(visit);
        rig.templates!.wroteLongAgo(where("c2"), whose("c2"));
        const connection = await open();
        await waitFor(() => expect(stored).toHaveLength(1));
        await test(rig.templates!, connection);
      });
      const written = (values: Record<string, string> = { who: "Lia", day: "Monday" }, name = visit.name): Outgoing => ({ conversation: where("c2"), id: `m${++ids}`, reply: false, template: { name, language: visit.language, values } });

      it("lists them exactly where a bot may start from one", async () => {
        const connection = await open();
        expect([connection.templates !== undefined, rig.templates !== undefined]).toEqual([rig.driver.can.starts === "template", rig.driver.can.starts === "template"]);
      });

      asks("lists what the service approved, whole, and rejects when it could not ask", async (_templates, connection) => {
        expect(await connection.templates!()).toEqual([visit]);
        await connection.close();
        await expect(connection.templates!()).rejects.toThrow();
      });

      asks("takes a template where free words no longer go", async (_templates, connection) => {
        expect(await connection.send({ conversation: where("c2"), id: "free", reply: true, text: "hi" })).toEqual({ is: "refused", why: "window" });
        expect(await connection.send(written())).toMatchObject({ is: "sent" });
        expect(rig.arrived()).toEqual(["Hello, Lia. We come on Monday."]);
      });

      asks("sends none that the service does not have, holds back, or that lacks a field", async (templates, connection) => {
        templates.approve({ ...visit, name: "paused", usable: "state", state: "PAUSED" });
        for (const one of [written(undefined, "unknown"), written(undefined, "paused"), written({ who: "Lia" })]) expect(await connection.send(one)).toEqual({ is: "refused", why: "template" });
        expect(rig.arrived()).toEqual([]);
      });
    });

    it("says by its own id of a message that the service took it back later", async (test) => {
      if (!rig.failLater) return test.skip();
      const connection = await ready(), message = answer({ text: "lost" });
      expect(await connection.send(message)).toMatchObject({ is: "sent" });
      expect(lost).toEqual([]);
      rig.failLater("lost", "held-back");
      await waitFor(() => expect(lost).toEqual([[message.id, "held-back"]]));
    });

    it("shows a signal, or lets it go, without a word", async () => {
      const connection = await ready();
      await expect(connection.show(where(), "read")).resolves.toBeUndefined();
      await expect(connection.show(where(), "typing")).resolves.toBeUndefined();
    });

    it("closes with no message left in the air", async () => {
      const connection = await ready(), release = rig.hold(), settled = vi.fn();
      void connection.send(answer({ text: "held" })).then(settled);
      await waitFor(() => expect(rig.arrived()).toEqual(["held"]));
      expect(settled).not.toHaveBeenCalled();
      await connection.close();
      expect(settled).toHaveBeenCalledWith({ is: "unknown" });
      release();
      expect(await connection.send(answer({ text: "after" }))).toMatchObject({ is: "later" });
      await connection.close();
      expect(rig.arrived()).toEqual(["held"]);
    });

    it("closes only after what it was storing is stored", async () => {
      const { promise, open: resolve } = gate(), asked = vi.fn(), closed = vi.fn();
      store = async (message) => { asked(); await promise; stored.push(message); };
      say("one");
      const connection = await open();
      await waitFor(() => expect(asked).toHaveBeenCalled());
      const closing = connection.close().then(closed);
      say("two");
      // Long enough for all but that to be closed.
      await new Promise((done) => setTimeout(done, 700));
      expect(closed).not.toHaveBeenCalled();
      resolve();
      await closing;
      expect(texts()).toEqual(["one"]);
      await open();
      await waitFor(() => expect(texts()).toEqual(["one", "two"]));
    });

    it("stops when it is told to, before it opens or after", async () => {
      const early = new AbortController();
      early.abort();
      await expect(rig.driver.open(context(early))).rejects.toThrow();
      const connection = await ready();
      opened.at(-1)!.stop.abort();
      await waitFor(async () => expect(await connection.send(answer({ text: "after" }))).toMatchObject({ is: "later" }));
      say("unheard");
      await new Promise((done) => setTimeout(done, 20));
      expect(texts()).toEqual(["hello"]);
      expect(rig.arrived()).toEqual([]);
    });
  });
}
