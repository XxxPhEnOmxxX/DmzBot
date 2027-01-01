import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConnectionState, DriverContext, Incoming, MessengerConnection, Outgoing, PairingStep } from "../driver.ts";
import { memorySession, messengerContract, type ContractRig } from "../testing/contract.ts";
import { PROFILES } from "../testing/profiles.ts";
import { createSimulated, signedCall, type SimulatedDriver, type SimulatedService } from "./simulated.ts";

const channel = { id: "ch_1", kind: "simulated", settings: {} };

const groupsOf = (service: SimulatedService): NonNullable<ContractRig["groups"]> => {
  const at = (id: string) => ({ conversation: { id, kind: "group" as const }, from: { id: "admin" } });
  return {
    account: "Desk",
    put: (group) => { service.write({ is: "joined", bot: true, ...at(group) }); },
    takeOut: (group) => { service.write({ is: "left", ...at(group) }); },
    enter: (group, sender) => { service.write({ is: "joined", bot: false, ...at(group), from: { id: sender } }); },
    move(group, to) { for (let time = 0; time < 2; time += 1) service.write({ is: "moved", to, ...at(group) }); return true; },
    let(group, may) { service.write({ is: "group", ...may, ...at(group) }); return true; },
    write: ({ group, sender, text, calls = false, quoted }) => service.write({
      is: "message", ...at(group), from: { id: sender }, text, mentioned: calls, ...(quoted ? { replyTo: "m0", quoted: { from: { id: quoted.sender }, text: quoted.text } } : {}),
    }),
  };
};
/** `learns`: a service that knows no names, whose connection finds its own address out as it opens. */
const rig = (options: Parameters<typeof createSimulated>[0], learns = false) => () => {
  const driver = createSimulated(options), service = driver.service(channel.id);
  if (learns) service.be("own-account");
  const ids = { conversation: (name: string) => `7${Number.parseInt(name, 36)}`, sender: (name: string) => `9${Number.parseInt(name.replace("-", ""), 36)}` };
  const [where, whose] = learns ? [ids.conversation("c1"), ids.sender("of-c1")] : ["c1", "of-c1"];
  return {
    driver, channel, ...(learns ? { ids } : {}),
    write: ({ conversation, sender, text }) => service.write({ is: "message", conversation: { id: conversation, kind: "direct" }, from: { id: sender }, text }),
    sound(how) {
      if (how === "unclear") return false;
      service.write({ is: "message", conversation: { id: where, kind: "direct" }, from: { id: whose }, forwarded: how === "forwarded", media: [{ ref: service.offer(Buffer.from("x")), kind: how === "file" ? "audio" : "voice" }] });
      return true;
    },
    odd(conversation, sender) { service.write({ is: "message", conversation: { id: conversation, kind: "direct" }, from: { id: sender }, unsupported: "sticker" }); return true; },
    takeOver() { service.refuse("in-use"); return true; },
    offer: (_kind, bytes) => service.offer(Buffer.alloc(bytes, 7)),
    handedOver: (ref) => service.handedOver(ref),
    arrived: () => service.sent().map(({ text }) => text ?? ""),
    answerNext: (answer) => service.answerNext(answer === "later" ? { is: "later", afterMs: 5 } : answer === "refused" ? { is: "refused", why: "blocked-by-them" } : { is: "unknown" }),
    hold: () => service.hold(),
    ...(options?.byPhone ? {} : { knows: (phone: string, sender: string) => { service.knows(phone, { id: sender, conversation: `with-${sender}` }); } }),
    askAgain: async (text) => service.askAgain(text) !== null,
    ...(driver.can.groups === "none" ? {} : { groups: groupsOf(service) }),
    ...(driver.can.needsPublicAddress ? {
      secrets: { key: "the-key" },
      calls: {
        hello: (token, text) => ({ method: "GET", header: () => undefined, query: new URLSearchParams({ token, text }), body: Buffer.alloc(0) }),
        news: ({ id, conversation, sender, text }) => signedCall("the-key", [service.news({ is: "message", id, conversation: { id: conversation, kind: "direct" }, from: { id: sender }, text })]),
      },
    } : {}),
    ...(driver.can.starts === "template" ? {
      templates: {
        approve: (template) => { service.approve(template); },
        wroteLongAgo: (conversation, sender) => { service.write({ is: "message", at: Date.now() - driver.can.replyWindowMs! - 1, conversation: { id: conversation, kind: "direct" }, from: { id: sender }, text: "long ago" }); },
      },
    } : {}),
    failLater: (text, why) => { service.failLater(text, why); },
  } satisfies ContractRig;
};
for (const [name, can] of Object.entries(PROFILES)) messengerContract(`simulated, ${name}`, rig({ can }));
messengerContract("simulated, that takes a phone without telling who has it", rig({ can: PROFILES.templates, byPhone: true }));
messengerContract("simulated, in no group", rig({ can: { ...PROFILES.free, groups: "none" } }));
messengerContract("simulated, with no list of its groups", rig({ can: PROFILES.replies, lists: false }));
messengerContract("simulated, with an address it learns", rig({ address: "https://learnt.invalid/bot" }, true));

describe("the simulated channel", () => {
  const open: MessengerConnection[] = [];
  afterEach(async () => { vi.useRealTimers(); await Promise.all(open.splice(0).map((one) => one.close())); });

  const connect = async (driver: SimulatedDriver, { id = channel.id, stop = new AbortController(), receive, call }: { id?: string; stop?: AbortController; receive?: DriverContext["receive"]; call?: DriverContext["call"] } = {}) => {
    let point: string | null = null;
    const got: Incoming[] = [], states: ConnectionState[] = [], steps: PairingStep[] = [];
    const opening = driver.open({
      channel: { ...channel, id }, secrets: { read: () => null, write: () => {}, clear: () => {} }, session: memorySession(), cursor: { read: () => point, write: (value) => { point = value; } },
      receive: receive ?? (async (message) => { got.push(message); }), state: (next) => { states.push(next); }, account: () => ({ read: () => null, write: () => {} }), address: () => {}, accountName: () => {}, pairing: (step) => { steps.push(step); }, ...(call ? { call } : {}), notDelivered: () => {}, mayResend: () => true, signal: stop.signal,
    });
    void opening.then((one) => open.push(one), () => {});
    return { opening, got, states, steps, at: () => point };
  };
  const hears = (driver: SimulatedDriver, conversation = "c1", at?: number) => driver.service(channel.id).write({ is: "message", conversation: { id: conversation, kind: "direct" }, from: { id: "p" }, text: "hello", ...(at === undefined ? {} : { at }) });
  const out = (more: Partial<Outgoing> = {}): Outgoing => ({ conversation: "c1", id: `o${Math.random()}`, reply: true, text: "hi", ...more });

  it("brings every kind of news in one envelope, whole", async () => {
    const driver = createSimulated(), { got } = await connect(driver), service = driver.service(channel.id);
    const where = { conversation: { id: "g", kind: "group", name: "Night shift" }, from: { id: "p", aliases: ["p2"], phone: "+5511", name: "Lia" } } as const;
    service.write({ is: "message", ...where, text: "see", media: [{ ref: "r", kind: "voice", bytes: 9 }], album: "a", replyTo: "m0", choice: "2", startToken: "t", forwarded: true, mentioned: true, ownNumber: true });
    service.write({ is: "edit", ...where, of: "m1", text: "seen" });
    service.write({ is: "delete", ...where, of: "m1" });
    service.write({ is: "reaction", ...where, of: "m1", reaction: "👍" });
    service.write({ is: "joined", ...where, bot: true });
    await vi.waitFor(() => expect(got).toHaveLength(5));
    expect(got.map(({ is }) => is)).toEqual(["message", "edit", "delete", "reaction", "joined"]);
    expect(got[0]).toEqual({ id: expect.any(String), at: expect.any(Number), is: "message", ...where, text: "see", media: [{ ref: "r", kind: "voice", bytes: 9 }], album: "a", replyTo: "m0", choice: "2", startToken: "t", forwarded: true, mentioned: true, ownNumber: true });
    expect(new Set(got.map(({ id }) => id)).size).toBe(5);
  });

  it("keeps the channels apart, and one identity across them", async () => {
    const driver = createSimulated(), one = await connect(driver), two = await connect(driver, { id: "ch_2" });
    hears(driver);
    await vi.waitFor(() => expect(one.got).toHaveLength(1));
    expect(two.got).toEqual([]);
    expect(driver.identitySpace(channel)).toBe(driver.identitySpace({ ...channel, id: "ch_2" }));
    expect(createSimulated({ space: "other" }).identitySpace(channel)).toBe("other");
  });

  it("a point of a service that is gone hides nothing the new one brings", async () => {
    const old = createSimulated(), before = await connect(old);
    hears(old);
    await vi.waitFor(() => expect(before.at()).not.toBeNull());
    const fresh = createSimulated(), got: string[] = [];
    hears(fresh);
    open.push(await fresh.open({
      channel, secrets: { read: () => null, write: () => {}, clear: () => {} }, session: memorySession(), cursor: { read: () => before.at(), write: () => {} },
      receive: async ({ id }) => { got.push(id); }, state: () => {}, account: () => ({ read: () => null, write: () => {} }), address: () => {}, accountName: () => {}, pairing: () => {}, notDelivered: () => {}, mayResend: () => true, signal: new AbortController().signal,
    }));
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(0));
  });

  it("offers again by itself what could not be stored", async () => {
    vi.useFakeTimers();
    const driver = createSimulated(), receive = vi.fn<DriverContext["receive"]>().mockRejectedValueOnce(new Error("full")).mockResolvedValue();
    const id = hears(driver);
    await (await connect(driver, { receive })).opening;
    await vi.advanceTimersByTimeAsync(0);
    expect(receive).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(receive.mock.calls.map(([message]) => message.id)).toEqual([id, id]);
  });

  it("writes first only where its profile lets it", async () => {
    for (const [name, can, answer] of [["free", PROFILES.free, "sent"], ["replies", PROFILES.replies, "refused"], ["templates", PROFILES.templates, "refused"]] as const) {
      const driver = createSimulated({ can }), connection = await (await connect(driver)).opening;
      expect((await connection.send(out({ reply: false }))).is, name).toBe(answer);
      hears(driver);
      expect(await connection.send(out({ reply: false })), name).toMatchObject({ is: "sent" });
    }
  });

  it("closes the window of an answer, where its profile has one", async () => {
    const driver = createSimulated({ can: PROFILES.templates }), connection = await (await connect(driver)).opening;
    hears(driver, "c1", Date.now() - PROFILES.templates.replyWindowMs - 1);
    expect(await connection.send(out())).toEqual({ is: "refused", why: "window" });
    hears(driver);
    expect(await connection.send(out())).toMatchObject({ is: "sent" });
  });

  it("a doubt may have left or not, as asked", async () => {
    const driver = createSimulated({ can: PROFILES.replies }), service = driver.service(channel.id), connection = await (await connect(driver)).opening;
    hears(driver);
    service.answerNext({ is: "unknown" });
    await connection.send(out({ text: "left" }));
    service.answerNext({ is: "unknown" }, { left: false });
    await connection.send(out({ text: "stayed" }));
    expect(service.sent().map(({ text }) => text)).toEqual(["left"]);
  });

  it("shows only the signals its profile has", async () => {
    const driver = createSimulated({ can: PROFILES.replies }), connection = await (await connect(driver)).opening;
    await connection.show("c1", "read");
    await connection.show("c1", "typing");
    expect(driver.service(channel.id).shown()).toEqual([{ conversation: "c1", what: "typing" }]);
  });

  it("falls, and another connection takes over from the same point", async () => {
    const driver = createSimulated(), one = await connect(driver), first = await one.opening;
    driver.service(channel.id).fall();
    expect(one.states.at(-1)).toEqual({ is: "down" });
    expect(await first.send(out())).toMatchObject({ is: "later" });
    hears(driver);
    const two = await connect(driver);
    await vi.waitFor(() => expect(two.got).toHaveLength(1));
    expect(one.got).toEqual([]);
  });

  it("is refused by the service, stays so, and opens once it is accepted again", async () => {
    const driver = createSimulated(), service = driver.service(channel.id), one = await connect(driver);
    await one.opening;
    service.refuse("signed-out");
    expect(one.states.at(-1)).toEqual({ is: "refused", why: "signed-out" });
    const two = await connect(driver);
    await expect(two.opening).rejects.toThrow("refused");
    expect(two.states).toEqual([{ is: "connecting" }, { is: "refused", why: "signed-out" }]);
    service.accept();
    await (await connect(driver)).opening;
  });

  it("takes the address it is given, and leaves one that is another system's or another channel's", async () => {
    const mine = { url: "https://here.invalid/hooks/mg_ch_1", token: "t", ours: (url: string) => (url.startsWith("https://here.invalid/") ? (url.endsWith("mg_ch_1") ? "this" as const : "other" as const) : null) };
    const driver = createSimulated({ can: PROFILES.templates }), service = driver.service(channel.id);
    await (await connect(driver, { call: mine })).opening;
    expect(service.calledAt()).toBe(mine.url);
    for (const theirs of ["https://there.invalid/hook", "https://here.invalid/hooks/mg_ch_2"]) {
      service.callAt(theirs);
      const one = await connect(driver, { call: mine });
      await expect(one.opening).rejects.toThrow();
      expect(one.states.at(-1)).toEqual({ is: "refused", why: "in-use" });
      expect(service.calledAt()).toBe(theirs);
    }
  });

  it("says that the same person goes on under another id", async () => {
    const driver = createSimulated(), { got } = await connect(driver);
    driver.service(channel.id).write({ is: "renamed", conversation: { id: "c1", kind: "direct" }, from: { id: "old" }, to: { id: "new", phone: "+5511" } });
    await vi.waitFor(() => expect(got).toHaveLength(1));
    expect(got[0]).toMatchObject({ is: "renamed", from: { id: "old" }, to: { id: "new", phone: "+5511" } });
  });

  it("asks to be paired, waits for it, and takes the step back when it is done or stopped", async () => {
    const driver = createSimulated(), service = driver.service(channel.id), step = { show: "qr", value: "scan-me", until: 9 } as const;
    service.askToPair(step);
    const one = await connect(driver);
    expect(one.states).toEqual([{ is: "connecting" }, { is: "pairing" }]);
    expect(one.steps).toEqual([step]);
    service.accept();
    await one.opening;
    expect(one.steps).toEqual([step, null]);
    expect(one.states.at(-1)).toEqual({ is: "on" });

    service.askToPair(step);
    const stop = new AbortController(), two = await connect(driver, { stop });
    stop.abort();
    await expect(two.opening).rejects.toThrow();
    expect(two.steps).toEqual([step, null]);
  });
});
