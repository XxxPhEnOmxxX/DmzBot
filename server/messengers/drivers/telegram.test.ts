import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { undeclared } from "../abilities.ts";
import type { ConnectionState, DriverContext, Incoming, MessengerConnection, MessengerDriver } from "../driver.ts";
import { createFakeTelegram, type FakeTelegram } from "../testing/fake-telegram.ts";
import { createTelegram } from "./telegram.ts";

const tokenOf = (bot: number) => [String(bot), "Ab_9-".repeat(7)].join(":");
const TOKEN = tokenOf(123456789);
const CHANGES_THE_BOT = /^(?:set|delete|log|close|promote|leave|ban|create|edit(?!MessageReplyMarkup))/i;

let fake: FakeTelegram, driver: MessengerDriver, warned: string[];
const open: MessengerConnection[] = [];
beforeEach(() => {
  fake = createFakeTelegram({ token: TOKEN });
  driver = createTelegram({ fetch: fake.fetch });
  warned = [];
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { warned.push(args.map(String).join(" ")); });
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((one) => one.close()));
  fake.check();
  for (const { method } of fake.calls) expect(method).not.toMatch(CHANGES_THE_BOT);
  expect(warned.join("\n")).not.toContain(TOKEN.split(":")[1]);
  vi.restoreAllMocks();
});

/** A channel with its own storage, which outlives each connection. */
function channel(id = "ch_1", { token = TOKEN as string | null, receive }: { token?: string | null; receive?: DriverContext["receive"] } = {}) {
  const kept = { point: null as string | null, addresses: [] as string[], states: [] as ConnectionState[], got: [] as Incoming[] };
  const ref = () => ({ id, kind: "telegram", settings: {}, ...(kept.addresses.length ? { address: kept.addresses.at(-1)! } : {}) });
  const connect = async (stop = new AbortController(), by = driver) => {
    const connection = await by.open({
      channel: ref(), signal: stop.signal, address: (value) => { kept.addresses.push(value); }, state: (next) => { kept.states.push(next); }, pairing: () => {},
      secrets: { read: (name) => (name === "token" && token !== null ? Buffer.from(token) : null), write: () => {}, clear: () => {} },
      cursor: { read: () => kept.point, write: (value) => { kept.point = value; } },
      receive: receive ?? (async (message) => { kept.got.push(message); }),
    });
    open.push(connection);
    return connection;
  };
  return { ...kept, kept, ref, connect };
}
const called = () => fake.calls.map(({ method }) => method);

describe("what it is", () => {
  it("declares what Telegram gives a bot", () => {
    expect(undeclared(driver.can)).toBeNull();
    expect(driver).toMatchObject({ kind: "telegram", setup: [{ name: "token", secret: true }] });
    expect(driver.can).toMatchObject({ starts: "never", replyWindowMs: null, groups: "existing", groupReads: "by-role", choices: 10, text: { max: 4096, style: "markdown" }, signals: { read: false, typing: true }, extras: ["edits"], needsPublicAddress: false, sameIdOnRetry: false, opensBy: "start-link" });
    expect(driver.identitySpace(channel("a").ref())).toBe(driver.identitySpace(channel("b").ref()));
  });

  it("has a start link once it knows the bot's name, and only for what a link can carry", async () => {
    const one = channel();
    expect(driver.link(one.ref(), "abc")).toBeNull();
    await one.connect();
    expect(driver.link(one.ref(), "Ab_9-")).toBe("https://t.me/caixa_bot?start=Ab_9-");
    expect(driver.link(one.ref(), "x".repeat(64))).not.toBeNull();
    for (const code of ["", "x".repeat(65), "a b", "a&b=c", "é", "a\n"]) expect(driver.link(one.ref(), code), JSON.stringify(code)).toBeNull();
    expect(driver.link({ ...one.ref(), address: "evil.test/x?" }, "abc")).toBeNull();
  });
});

describe("opening", () => {
  it("checks the token, looks for a webhook, tells the bot's name and is on", async () => {
    const one = channel();
    await one.connect();
    expect(called().slice(0, 2)).toEqual(["getMe", "getWebhookInfo"]);
    expect(one.states).toEqual([{ is: "connecting" }, { is: "on" }]);
    expect(one.addresses).toEqual(["caixa_bot"]);
  });

  it("tells the name again at each opening, as it is then", async () => {
    const one = channel();
    await (await one.connect()).close();
    fake.on("getMe", () => ({ result: { id: 123456789, is_bot: true, username: "outro_bot" } }));
    await one.connect();
    expect(one.addresses).toEqual(["caixa_bot", "outro_bot"]);
  });

  it("is refused for its credentials when Telegram does not know the token, or it is none", async () => {
    for (const [token, code] of [[TOKEN, 401], [TOKEN, 404], ["not a token", 0], [null, 0]] as const) {
      if (code) fake.on("getMe", () => ({ code, description: "Unauthorized" }));
      const one = channel("ch_1", { token });
      await expect(one.connect(), String(code)).rejects.toThrow();
      expect(one.states.at(-1)).toEqual({ is: "refused", why: "credentials" });
    }
  });

  it("does not open, and refuses nothing, when Telegram cannot be reached or says something else", async () => {
    for (const failure of ["no-name", "refused", "cut", "not-json", "redirect"] as const) {
      const one = channel();
      fake.fail(failure);
      await expect(one.connect(), failure).rejects.toThrow();
      expect(one.states).toEqual([{ is: "connecting" }]);
    }
    for (const result of [null, {}, { id: "1", username: "x" }, { id: 1.5, username: "caixa_bot" }, { id: 1 }, { id: 1, username: "a/b" }]) {
      fake.on("getMe", () => ({ result }));
      const one = channel();
      await expect(one.connect(), JSON.stringify(result)).rejects.toThrow();
      expect(one.states).toEqual([{ is: "connecting" }]);
    }
  });

  it("is in use when another system has a webhook on it, which stays there and is told to nobody", async () => {
    fake.on("getWebhookInfo", () => ({ result: { url: "https://other.test/hook-secret" } }));
    const one = channel(), error = await one.connect().then(() => null, (thrown: Error) => thrown);
    expect(one.states.at(-1)).toEqual({ is: "refused", why: "in-use" });
    expect(called()).toEqual(["getMe", "getWebhookInfo"]);
    expect([warned.join("\n"), String(error?.stack), JSON.stringify(one.states)].join("\n")).not.toContain("other.test");
  });

  it("gives a bot to one channel at a time", async () => {
    const one = channel("ch_1"), two = channel("ch_2"), first = await one.connect();
    await expect(two.connect()).rejects.toThrow();
    expect(two.states.at(-1)).toEqual({ is: "refused", why: "in-use" });
    expect(two.addresses).toEqual([]);
    expect(one.states.at(-1)).toEqual({ is: "on" });
    await first.close();
    await two.connect();
    expect(two.states.at(-1)).toEqual({ is: "on" });
  });

  it("stopped halfway it does not open, and leaves the bot to another channel", async () => {
    for (const method of ["getMe", "getWebhookInfo"] as const) {
      const stop = new AbortController(), one = channel("ch_1");
      fake.on(method, () => { stop.abort(); return { result: method === "getMe" ? { id: 123456789, username: "caixa_bot" } : { url: "" } }; });
      await expect(one.connect(stop), method).rejects.toThrow();
      expect(one.states, method).toEqual([{ is: "connecting" }]);
      fake.on(method, () => ({ result: method === "getMe" ? { id: 123456789, username: "caixa_bot" } : { url: "" } }));
      await (await channel("ch_2").connect()).close();
    }
    const stopped = new AbortController();
    stopped.abort();
    const before = fake.calls.length;
    await expect(channel().connect(stopped)).rejects.toThrow();
    expect(fake.calls).toHaveLength(before);
  });
});
