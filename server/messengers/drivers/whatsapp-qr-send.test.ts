import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Outgoing } from "../driver.ts";
import { memorySession } from "../testing/contract.ts";
import type { LineOrder } from "./whatsapp-qr-link.ts";
import { createSending, limitsOf } from "./whatsapp-qr-send.ts";
import { PACE } from "./whatsapp-qr-pace.ts";
import { createWhatsAppQr } from "./whatsapp-qr.ts";

const MIDDAY = new Date(2026, 11, 28, 12).getTime(), HOUR = 3_600_000, DAY = 24 * HOUR;
beforeEach(() => { vi.useFakeTimers({ now: MIDDAY }); });
afterEach(() => { vi.useRealTimers(); });

const ANA = "9000/7001", KEY = "7001@lid";
let ids = 0;
const answer = (more: Partial<Outgoing> = {}): Outgoing => ({ conversation: ANA, id: `row-${++ids}-0`, reply: true, text: "oi", ...more });

function fixture({ settings = {}, session = memorySession() }: { settings?: Record<string, string>; session?: ReturnType<typeof memorySession> } = {}) {
  const orders: LineOrder[] = [], told: unknown[] = [], mayResend = vi.fn((_id: string) => true);
  let notebook: Buffer | null = null, gone = 0;
  const open = () => createSending({
    session, account: "9000", notebook: { read: () => notebook, write: (value) => { notebook = value; } }, settings, can: createWhatsAppQr().can,
    order: (one) => { orders.push(one); }, limited: (limit) => { told.push(limit); }, mayResend,
  });
  const sending = open(), sends = () => orders.filter((one) => one.do === "send");
  /** Lets what is waited for go by, and gives the id under which it went. */
  const left = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); expect(sends()).toHaveLength(++gone); return sends().at(-1)!.id; };
  return { session, sending, open, orders, told, mayResend, sends, left };
}

describe("an answer", () => {
  it("marks what they wrote as read and shows typing, for as long as its length asks, before it goes", async () => {
    for (const [length, seconds] of [[1, 1], [50, 2], [250, 10], [5000, 12]] as const) {
      const { sending, orders, sends } = fixture();
      sending.heard(ANA, "A1", KEY);
      sending.heard(ANA, "A2", KEY);
      const sent = sending.send(answer({ text: "x".repeat(length) }));
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(orders, `${length} characters`).toEqual([{ do: "read", to: KEY, ids: ["A1", "A2"] }, { do: "typing", to: KEY }]);
      await vi.advanceTimersByTimeAsync(1);
      expect(sends()).toHaveLength(1);
      sending.said({ say: "sent", id: sends()[0]!.id, how: "sent" });
      expect(await sent).toEqual({ is: "sent", id: sends()[0]!.id });
    }
  });

  it("counts the time that typing was already shown, while it goes on being shown", async () => {
    const { sending, sends, left } = fixture();
    await sending.show(ANA, "typing");
    await vi.advanceTimersByTimeAsync(8000);
    await sending.show(ANA, "typing");
    void sending.send(answer({ text: "x".repeat(250) }));
    await vi.advanceTimersByTimeAsync(1999);
    expect(sends()).toHaveLength(0);
    await left(1);
    await sending.show(ANA, "typing");
    await vi.advanceTimersByTimeAsync(60_000);
    void sending.send(answer({ text: "x".repeat(50) }));
    await vi.advanceTimersByTimeAsync(1999);
    expect(sends(), "it was gone long ago").toHaveLength(1);
    await left(1);
  });

  it("goes at once when it is tried again, under the same id, which says nothing of ours", async () => {
    const { sending, left } = fixture(), message = answer();
    const first = sending.send(message), id = await left(1000);
    sending.keep(id, Buffer.from("bytes"));
    sending.said({ say: "sent", id, how: "unknown" });
    expect(await first).toEqual({ is: "unknown" });
    void sending.send(message);
    expect(await left()).toBe(id);
    expect(id).toMatch(/^3EB0[0-9A-F]{18}$/);
    void sending.send(answer());
    expect(await left(1000)).not.toBe(id);
  });

  it("is told as it went", async () => {
    const { sending, left } = fixture();
    for (const [how, result] of [["gone", { is: "refused", why: "gone" }], ["refused", { is: "refused", why: "unsupported" }], ["unknown", { is: "unknown" }], ["failed", { is: "later", afterMs: 5000 }], ["token", { is: "later", afterMs: 60_000 }]] as const) {
      const sent = sending.send(answer()), id = await left(1000);
      sending.said({ say: "sent", id, how });
      expect(await sent, how).toEqual(result);
    }
  });
});

describe("where it goes", () => {
  it("is who wrote, by the address they are known by, and of a phone alone only on its day", async () => {
    const { sending, sends, left } = fixture();
    void sending.send(answer({ conversation: "9000/phone/5511900000002/2026-12-28" }));
    await left(1000);
    expect(sends()[0]).toMatchObject({ to: "5511900000002@s.whatsapp.net" });
    for (const conversation of ["9000/phone/5511900000002/2026-12-27", "8000/7001", "9000/", "9000/7001/x", "junk"]) expect(await sending.send(answer({ conversation })), conversation).toEqual({ is: "refused", why: "gone" });
    vi.setSystemTime(MIDDAY + DAY);
    expect(await sending.send(answer({ conversation: "9000/phone/5511900000002/2026-12-28" })), "Security: whoever has it today may be someone else").toEqual({ is: "refused", why: "gone" });
    expect(sends()).toHaveLength(1);
  });
});

describe("while WhatsApp limits the account", () => {
  const UNTIL = MIDDAY + 6 * HOUR;

  it("a message refused for that waits for the date and is not tried before, nor another to the same person until they write", async () => {
    const { sending, sends, told, left } = fixture(), sent = sending.send(answer()), id = await left(1000), now = Date.now();
    sending.said({ say: "limits", lock: { until: UNTIL } });
    sending.said({ say: "sent", id, how: "locked" });
    expect(await sent).toEqual({ is: "later", afterMs: UNTIL - now, paced: true });
    expect(told).toEqual([{ until: UNTIL }]);
    expect(await sending.send(answer())).toEqual({ is: "later", afterMs: UNTIL - now, paced: true });
    expect(await sending.send(answer({ reply: false, conversation: "9000/7002" }))).toMatchObject({ is: "later", paced: true });
    void sending.send(answer({ conversation: "9000/7002" }));
    await left(1000);
    sending.heard(ANA, "A9", KEY);
    void sending.send(answer());
    await left(1000);
    expect(sends()).toHaveLength(3);
  });

  it("says when it is over, by itself", async () => {
    const { sending, told } = fixture();
    sending.said({ say: "limits", lock: { until: UNTIL } });
    await vi.advanceTimersByTimeAsync(UNTIL - MIDDAY - 1);
    expect(told).toEqual([{ until: UNTIL }]);
    await vi.advanceTimersByTimeAsync(1);
    expect(told).toEqual([{ until: UNTIL }, null]);
  });

  it("of the quota, with no date it asks again each hour, and starts nothing", async () => {
    const { sending, told, orders, left } = fixture(), sent = sending.send(answer()), id = await left(1000);
    sending.said({ say: "limits", cap: { level: 2, until: null } });
    sending.said({ say: "sent", id, how: "capped" });
    expect(await sent).toEqual({ is: "later", afterMs: HOUR, paced: true });
    expect(told).toEqual([{ until: null }]);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(orders.at(-1)).toEqual({ do: "limits" });
    sending.said({ say: "limits", cap: { level: 0, until: null } });
    expect(told.at(-1)).toBeNull();
  });

  it("is still so when it is opened again, and a first warning of the quota is no limit", async () => {
    const { sending, open, told } = fixture();
    sending.said({ say: "limits", cap: { level: 1, until: UNTIL } });
    expect([told, sending.limit()]).toEqual([[], null]);
    sending.said({ say: "limits", lock: { until: UNTIL } });
    sending.close();
    expect(open().limit()).toEqual({ until: UNTIL });
  });
});

describe("what the bot starts", () => {
  it("keeps the pace, which is no failure, and who wrote before is not new, also once opened again", async () => {
    const { sending, open, left, orders } = fixture({ settings: { newPerDay: "0" } }), news = (conversation = ANA) => answer({ reply: false, conversation });
    expect(await sending.send(news())).toMatchObject({ is: "later", paced: true });
    sending.heard(ANA, "A1", KEY);
    sending.close();
    const again = open();
    void again.send(news());
    await left();
    expect(orders.map((one) => one.do), "nothing is read or typed for it").toEqual(["send"]);
    expect(await again.send(news())).toMatchObject({ is: "later", paced: true });
    expect(await again.send(news("9000/7002"))).toMatchObject({ is: "later", paced: true });
  });

  it("goes by the limits of the channel, and one that is no number is the usual", () => {
    expect(limitsOf({})).toEqual(PACE);
    expect(limitsOf({ waitSeconds: "90", perHour: "2", newPerDay: "0", warmDays: "30" })).toEqual({ gapMs: [90_000, 180_000], perHour: 2, newPerDay: 0, warmDays: 30 });
    expect(limitsOf({ waitSeconds: "-1", perHour: "0", newPerDay: "many", warmDays: "0" })).toEqual(PACE);
  });
});

describe("the copy of what was sent", () => {
  it("is given again only to who it was for, while the core lets it and for seven days", async () => {
    const { sending, session, open, mayResend, left } = fixture(), message = answer(), commit = vi.spyOn(session, "commit");
    void sending.send(message);
    const id = await left(1000);
    sending.keep(id, Buffer.from("bytes"));
    expect(commit.mock.lastCall![0].write).toEqual([{ name: `sent/${id}`, value: expect.any(Buffer), conversation: ANA, until: Date.now() + 7 * DAY }]);
    sending.close();
    const again = open();
    expect(again.copy(id, ["7001@lid"])?.toString()).toBe("bytes");
    expect(again.copy(id, ["5511900000002@s.whatsapp.net", "7001@lid"])?.toString(), "asked by the phone").toBe("bytes");
    expect(mayResend).toHaveBeenLastCalledWith(message.id);
    for (const who of [["7002@lid"], ["5511900000002@s.whatsapp.net"], [], ["group@g.us"]]) expect(again.copy(id, who), String(who)).toBeNull();
    mayResend.mockReturnValue(false);
    expect(again.copy(id, ["7001@lid"])).toBeNull();
    mayResend.mockReturnValue(true);
    expect(again.copy("3EB0FFFF", ["7001@lid"])).toBeNull();
    vi.setSystemTime(Date.now() + 7 * DAY);
    expect(again.copy(id, ["7001@lid"])).toBeNull();
  });

  it("of a phone alone is given on that day, and not to who has it on the next", async () => {
    const { sending, left } = fixture(), who = ["5511900000002@s.whatsapp.net"];
    void sending.send(answer({ conversation: "9000/phone/5511900000002/2026-12-28" }));
    const id = await left(1000);
    sending.keep(id, Buffer.from("bytes"));
    expect(sending.copy(id, who)).not.toBeNull();
    vi.setSystemTime(MIDDAY + DAY);
    expect(sending.copy(id, who)).toBeNull();
  });

  it("is kept of nothing that was not asked to go", () => {
    const { sending, session } = fixture();
    expect(() => sending.keep("3EB0AAAA", Buffer.from("bytes"))).toThrow();
    expect(session.names("sent")).toEqual([]);
  });
});

describe("closed", () => {
  it("what may have left is a doubt, what had not waits, and nothing more goes", async () => {
    const { sending, sends, left, orders } = fixture(), gone = sending.send(answer());
    await left(1000);
    const typed = sending.send(answer({ conversation: "9000/7002" }));
    await vi.advanceTimersByTimeAsync(500);
    sending.close();
    expect(await gone).toEqual({ is: "unknown" });
    expect(await typed).toMatchObject({ is: "later" });
    expect(await sending.send(answer())).toMatchObject({ is: "later" });
    const had = orders.length;
    await sending.show(ANA, "typing");
    await vi.advanceTimersByTimeAsync(DAY);
    expect([sends().length, orders.length]).toEqual([1, had]);
  });
});

it("a file is told of without its bytes, which go one part at a time as they are asked for", async () => {
  const { sending, orders, left } = fixture(), said = (id: string) => sending.said({ say: "want", id });
  const sent = sending.send(answer({ text: "veja", media: { kind: "image", name: "a.png", mime: "image/png", bytes: 2, async *read() { yield Buffer.from("a"); yield Buffer.from("b"); } } }));
  const id = await left(1000), parts = () => orders.flatMap((one) => (one.do === "part" ? [one.part && Buffer.from(one.part).toString()] : []));
  expect(orders.at(-1)).toEqual({ do: "send", id, to: KEY, text: "veja", file: { kind: "image", name: "a.png", mime: "image/png" } });
  for (const got of [["a"], ["a", "b"], ["a", "b", null]]) { said(id); await vi.advanceTimersByTimeAsync(0); expect(parts()).toEqual(got); }
  sending.said({ say: "sent", id, how: "sent" });
  expect(await sent).toEqual({ is: "sent", id });
});
