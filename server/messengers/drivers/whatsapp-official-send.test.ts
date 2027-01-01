import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConnectionState, MediaKind, Outgoing, OutMedia, RefusedSend, Sent } from "../driver.ts";
import { createFakeWhatsAppOfficial, type FakeWhatsAppOfficial } from "../testing/fake-whatsapp-official.ts";
import { createWhatsAppOfficialApi } from "./whatsapp-official-api.ts";
import { createSending, SEND_TIMES, type Sending } from "./whatsapp-official-send.ts";

const TOKEN = `EAA${randomBytes(20).toString("hex")}`, NUMBER = "106540352242922", ACCOUNT = "1", ANA = "BR.111", RUI = "BR.222";
let fake: FakeWhatsAppOfficial, stop: AbortController, cut: AbortController, said: ConnectionState[], lost: [string, RefusedSend][], phones: [string, string][], ids: number, sending: Sending;
const make = (times: Partial<typeof SEND_TIMES> = {}) => {
  const api = (signal: AbortSignal) => createWhatsAppOfficialApi({ token: TOKEN, fetch: fake.fetch, signal });
  return createSending({ api: api(stop.signal), sends: api(cut.signal), phoneNumberId: NUMBER, accountId: ACCOUNT, stop: stop.signal, times: { ...SEND_TIMES, channelMs: 0, deliveredMs: 0, noticeMs: 20, ...times }, account: (state) => { said.push(state); }, notDelivered: (id, why) => { lost.push([id, why]); }, toPhone: (id, address) => { phones.push([id, address]); } });
};
beforeEach(() => {
  fake = createFakeWhatsAppOfficial({ token: TOKEN, appSecret: "a-key" });
  fake.account(ACCOUNT);
  fake.number(NUMBER, { account: ACCOUNT });
  for (const user of [ANA, RUI]) fake.wrote(user);
  [stop, cut, said, lost, ids] = [new AbortController(), new AbortController(), [], [], 0];
  phones = [];
  sending = make();
});
afterEach(() => { cut.abort(); stop.abort(); vi.useRealTimers(); fake.check(); });

const message = (more: Partial<Outgoing> = {}): Outgoing => ({ conversation: ANA, id: `out-${ids += 1}`, reply: true, text: "hi", ...more });
const file = (kind: MediaKind, mime: string, name = "a-file", bytes = 10): OutMedia => ({ kind, mime, name, bytes, async *read() { yield new Uint8Array(bytes).fill(1); } });
const last = () => fake.taken.at(-1)!.body;

describe("a message", () => {
  it("goes to the person's id, never to a phone, with its own id along and no address visited for it", async () => {
    expect(await sending.send(message({ replyTo: "wamid.0" }))).toEqual({ is: "sent", id: "wamid.out1" });
    expect(last()).toEqual({ messaging_product: "whatsapp", recipient_type: "individual", recipient: ANA, type: "text", text: { body: "hi", preview_url: false }, context: { message_id: "wamid.0" }, biz_opaque_callback_data: "out-1" });
    for (const conversation of ["+12", "+55x11955550101", "../x", ""]) expect(await sending.send(message({ conversation }))).toEqual({ is: "refused", why: "gone" });
    expect(await sending.send(message({ text: " " }))).toEqual({ is: "refused", why: "unsupported" });
  });

  it("to a phone says the phone alone, and tells who it went to before it leaves", async () => {
    fake.template({ name: "hello", language: "pt_BR", category: "UTILITY", status: "APPROVED", parameter_format: "NAMED", components: [{ type: "BODY", text: "Hello" }] });
    expect(await sending.send(message({ conversation: "+5511955550101", text: "", template: { name: "hello", language: "pt_BR", values: {} } }))).toEqual({ is: "sent", id: "wamid.out1" });
    expect(last()).toMatchObject({ to: "5511955550101", type: "template" });
    expect(last()).not.toHaveProperty("recipient");
    expect(phones).toEqual([["out-1", "+5511955550101"]]);
  });

  it("has buttons where all its choices fit in them", async () => {
    const choices = ["a".repeat(20), "b".repeat(20), "Yes"];
    await sending.send(message({ choices, text: "x".repeat(1024) }));
    expect(last()).toMatchObject({ type: "interactive", interactive: { type: "button", body: { text: "x".repeat(1024) }, action: { buttons: choices.map((title, at) => ({ type: "reply", reply: { id: String(at), title } })) } } });
  });

  it("has a list where they do not, each choice whole in its row", async () => {
    const short = ["Yes", "No"];
    for (const more of [{ choices: ["1", "2", "3", "4"] }, { choices: ["a".repeat(21), "b"] }, { choices: ["Same", "Same"] }, { choices: short, text: "x".repeat(1025) }]) {
      expect(await sending.send(message({ ...more, openChoices: "Choose" }))).toMatchObject({ is: "sent" });
      expect(last().interactive).toMatchObject({ type: "list", action: { button: "Choose" } });
    }
    const long = ["Tomorrow in the afternoon, at the shop", "b".repeat(24), "🙂".repeat(20), "c".repeat(72)];
    await sending.send(message({ choices: long }));
    const { rows } = last().interactive.action.sections[0] as { rows: { id: string; title: string; description?: string }[] };
    expect(rows.map(({ title, description }) => description ?? title)).toEqual(long);
    expect(rows[1]).toEqual({ id: "1", title: "b".repeat(24) });
    expect(rows[0]!.title).toBe("Tomorrow in the afterno…");
    expect(rows[2]!.title, "no half of a character").not.toMatch(/[\uD800-\uDBFF]…$/);
    expect(last().interactive.action.button.length).toBeGreaterThan(0);
    await sending.send(message({ choices: long, openChoices: "Tap here to see all of them" }));
    expect(last().interactive.action.button).toHaveLength(20);
  });

  it("does not go with choices and nothing to choose about, or beside a file", async () => {
    expect(await sending.send(message({ choices: ["Yes"], text: "" }))).toEqual({ is: "refused", why: "unsupported" });
    expect(await sending.send(message({ choices: ["Yes"], media: file("image", "image/png") }))).toEqual({ is: "refused", why: "unsupported" });
    expect(fake.calls).toEqual([]);
  });
});

describe("a file", () => {
  const goes = async (kind: MediaKind, mime: string, more: Partial<Outgoing> = { text: "" }, name?: string) => {
    expect(await sending.send(message({ media: file(kind, mime, name), ...more })), mime).toMatchObject({ is: "sent" });
    const { type } = last();
    return { type, ...last()[type], upload: fake.uploads.get(last()[type].id) };
  };

  it("goes by the id the service gave it, with its words", async () => {
    expect(await goes("image", "image/jpeg", { text: "look" })).toEqual({ type: "image", id: "9000", caption: "look", upload: { type: "image/jpeg", name: "a-file", bytes: 10 } });
    expect(await goes("document", "application/pdf", { text: "" }, "bill.pdf")).toEqual({ type: "document", id: "9001", filename: "bill.pdf", upload: { type: "application/pdf", name: "bill.pdf", bytes: 10 } });
    expect(JSON.stringify(fake.taken)).not.toContain("link");
  });

  it("goes as a document where the service does not show it: another image, another sound", async () => {
    for (const mime of ["image/png", "image/webp"]) expect(await goes("image", mime)).toMatchObject({ type: "image" });
    for (const mime of ["image/gif", "image/svg+xml", "image/heic"]) expect(await goes("image", mime, { text: "look" })).toMatchObject({ type: "document", filename: "a-file", caption: "look" });
    for (const mime of ["audio/mpeg", "audio/aac", "audio/mp4", "audio/amr", "audio/ogg; codecs=opus"]) expect(await goes("audio", mime)).not.toHaveProperty("voice");
    expect(await goes("audio", "audio/wav")).toMatchObject({ type: "document" });
    expect(await goes("voice", "audio/ogg; codecs=opus")).toMatchObject({ type: "audio", voice: true });
    expect(await goes("voice", "audio/mpeg")).not.toHaveProperty("voice");
  });

  it("goes as plain text, by its own name, when it is a sheet or marked text", async () => {
    for (const [mime, name] of [["text/csv", "table-1.csv"], ["text/markdown", "answer.md"]] as const) expect(await goes("document", mime, { text: "" }, name)).toMatchObject({ filename: name, upload: { type: "text/plain", name } });
  });

  it("is refused with more words than go with it, and with any beside a sound", async () => {
    expect(await sending.send(message({ media: file("image", "image/png"), text: "x".repeat(1025) }))).toEqual({ is: "refused", why: "too-large" });
    expect(await sending.send(message({ media: file("voice", "audio/ogg"), text: "x" }))).toEqual({ is: "refused", why: "unsupported" });
  });

  it("that did not get there left nothing with the person: it goes later, or is refused for what it is", async () => {
    fake.fail("cut");
    expect(await sending.send(message({ media: file("image", "image/png"), text: "" }))).toMatchObject({ is: "later" });
    fake.refuses(`POST ${NUMBER}/media`, { code: 131053 });
    expect(await sending.send(message({ media: file("image", "image/png"), text: "" }))).toEqual({ is: "refused", why: "unsupported" });
    expect(fake.taken).toEqual([]);
  });
});

const REFUSED: [RefusedSend, number[]][] = [
  ["window", [131047]], ["gone", [131026, 130403]], ["blocked-by-them", [131050]], ["held-back", [131049, 130472, 131048, 131064, 368, 131031]],
  ["template", [132000, 132001, 132005, 132007, 132012, 132015, 132016, 132018]], ["payment", [131042]], ["unsupported", [100, 131008, 131009, 131051, 131053]],
];
const LIMITED: ConnectionState = { is: "on", limited: { until: null } };
const ACCOUNT_SAYS: [number[], ConnectionState][] = [
  [[131048, 131064, 368, 131031], LIMITED], [[131042], { is: "on", limited: { until: null, why: "payment" } }],
  [[0, 3, 10, 190, 200, 250, 299, 131005], { is: "refused", why: "credentials" }], [[131045, 133010], { is: "refused", why: "signed-out" }],
];

describe("what the service has against a message", () => {
  const with_ = async (code: number) => { fake.answerNext({ code }); return sending.send(message()); };

  it("is told apart by its code", async () => {
    for (const code of [4, 80007, 130429, 131016, 131057, 133004, 2]) expect(await with_(code), `${code}`).toEqual({ is: "later", afterMs: SEND_TIMES.laterMs });
    for (const [why, codes] of REFUSED) for (const code of codes) expect(await with_(code), `${code}`).toEqual({ is: "refused", why });
    for (const code of [1, 131000, 999999]) expect(await with_(code), `${code}`).toEqual({ is: "unknown" });
    expect(fake.taken).toEqual([]);
  });

  it("says of the account what it says of the account, now or later, and of the rest nothing", async () => {
    for (const [codes, state] of ACCOUNT_SAYS) {
      for (const code of codes) {
        said = [];
        const got = await with_(code);
        expect(said, `${code}`).toEqual([state]);
        if (state.is === "refused") expect(got, `${code}: nothing left, and it goes once that is mended`).toMatchObject({ is: "later" });
        sending.settled({ is: "failed", message: "w", id: "of-before", code });
        expect(said, `${code}, later`).toEqual([state, state]);
      }
    }
    said = [];
    for (const code of [131047, 131026, 132001, 130429, 1]) await with_(code);
    expect(said).toEqual([]);
  });

  it("makes who writes too much to one person wait longer each time, until one goes", async () => {
    const waits = [await with_(131056), await with_(131056), await with_(131056)].map((one) => (one.is === "later" ? one.afterMs : 0));
    expect(waits).toEqual([6_000, 12_000, 24_000]);
    fake.answerNext({ code: 131056 });
    expect(await sending.send(message({ conversation: RUI })), "each person apart").toMatchObject({ afterMs: 6_000 });
    await sending.send(message());
    expect(await with_(131056)).toMatchObject({ afterMs: 6_000 });
    for (let time = 0; time < 9; time += 1) await with_(131056);
    expect(await with_(131056)).toMatchObject({ afterMs: 300_000 });
  });

  it("told later, is told by the message's own id", () => {
    for (const [why, codes] of REFUSED) for (const code of codes) {
      sending.settled({ is: "failed", message: "wamid.1", id: "of-before", code });
      expect(lost.at(-1), `${code}`).toEqual(["of-before", why]);
    }
    for (const code of [131000, 130429, 190, undefined]) {
      sending.settled({ is: "failed", message: "wamid.1", id: "of-before", ...(code === undefined ? {} : { code }) });
      expect(lost.at(-1), `${code}: it did not arrive, whatever the reason`).toEqual(["of-before", "held-back"]);
    }
    const had = lost.length;
    sending.settled({ is: "delivered", message: "wamid.1", id: "of-before" });
    sending.settled({ is: "failed", message: "wamid.1" });
    expect(lost).toHaveLength(had);
  });
});

describe("an answer that is lost", () => {
  it("is known by what the service says next of that message, and otherwise nobody knows", async () => {
    for (const [status, expected] of [["sent", { is: "sent", id: "w9" }], ["delivered", { is: "sent", id: "w9" }]] as const) {
      sending = make({ noticeMs: 5_000 });
      fake.answerNext("lost-after");
      const one = message(), going = sending.send(one);
      await new Promise((resolve) => setTimeout(resolve, 5));
      sending.settled({ is: status, message: "w9", id: one.id });
      expect(await going).toEqual(expected);
    }
    fake.answerNext("lost-after");
    const refused = message(), going = make({ noticeMs: 5_000 });
    const answer = going.send(refused);
    await new Promise((resolve) => setTimeout(resolve, 5));
    going.settled({ is: "failed", message: "w9", id: refused.id, code: 131026 });
    expect(await answer).toEqual({ is: "refused", why: "gone" });
    expect(lost, "said once").toEqual([]);
    fake.answerNext("lost-before");
    expect(await sending.send(message())).toEqual({ is: "unknown" });
  });

  it("is not waited for once it is over", async () => {
    sending = make({ noticeMs: 60_000 });
    fake.answerNext("lost-after");
    const going = sending.send(message());
    await new Promise((resolve) => setTimeout(resolve, 5));
    stop.abort();
    expect(await going).toEqual({ is: "unknown" });
  });

  it("that the service failed before it even answered is a refusal", async () => {
    const release = fake.hold(), one = message(), going = sending.send(one);
    await vi.waitFor(() => expect(fake.taken).toHaveLength(1));
    sending.settled({ is: "sent", message: "w", id: one.id });
    sending.settled({ is: "failed", message: "w", id: one.id, code: 131049 });
    release();
    expect(await going).toEqual({ is: "refused", why: "held-back" });
    expect(lost).toEqual([]);
  });

  it("never left when nobody was there", async () => {
    fake.fail("refused");
    expect(await sending.send(message())).toMatchObject({ is: "later" });
  });
});

describe("the pace", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); });
  const flush = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  it("holds the next message of a conversation until the one before is delivered, or for five seconds", async () => {
    sending = make({ deliveredMs: 5_000 });
    const [a, b, c] = [message({ text: "a" }), message({ text: "b" }), message({ text: "c" })], done: Sent[] = [];
    for (const one of [a, b, c]) void sending.send(one).then((sent) => done.push(sent));
    await flush();
    expect(fake.taken.map(({ text }) => text)).toEqual(["a"]);
    await sending.send(message({ conversation: RUI, text: "other" }));
    sending.settled({ is: "sent", message: "w", id: a.id });
    await flush();
    expect(fake.taken.map(({ text }) => text), "sent is not delivered").toEqual(["a", "other"]);
    sending.settled({ is: "delivered", message: "w", id: a.id });
    await flush();
    expect(fake.taken.at(-1)!.text).toBe("b");
    await flush(4_999);
    expect(fake.taken.at(-1)!.text).toBe("b");
    await flush(1);
    expect(fake.taken.at(-1)!.text).toBe("c");
    expect(done).toHaveLength(3);
  });

  it("goes on when the one before failed, or was delivered before its answer came", async () => {
    sending = make({ deliveredMs: 5_000 });
    const release = fake.hold(), [a, b, c] = [message({ text: "a" }), message({ text: "b" }), message({ text: "c" })];
    for (const one of [a, b, c]) void sending.send(one);
    await flush();
    sending.settled({ is: "delivered", message: "w", id: a.id });
    release();
    await flush();
    expect(fake.taken.map(({ text }) => text)).toEqual(["a", "b"]);
    sending.settled({ is: "failed", message: "w", id: b.id, code: 131026 });
    await flush();
    expect(fake.taken.map(({ text }) => text)).toEqual(["a", "b", "c"]);
  });

  it("holds back the forty-sixth in a row to one person, and nobody else, with nothing gone wrong", async () => {
    for (let at = 0; at < 45; at += 1) expect(await sending.send(message())).toMatchObject({ is: "sent" });
    const held = await sending.send(message());
    expect(held).toEqual({ is: "later", afterMs: 6_000, paced: true });
    expect(await sending.send(message({ conversation: RUI }))).toMatchObject({ is: "sent" });
    await flush(6_000);
    expect(await sending.send(message())).toMatchObject({ is: "sent" });
    expect(await sending.send(message())).toMatchObject({ paced: true });
    await flush(45 * 6_000);
    for (let at = 0; at < 45; at += 1) expect(await sending.send(message())).toMatchObject({ is: "sent" });
    expect(await sending.send(message()), "it does not save up more").toMatchObject({ paced: true });
  });

  it("goes no faster than the number may", async () => {
    sending = make({ channelMs: 12.5 });
    for (let at = 0; at < 40; at += 1) void sending.send(message({ conversation: `BR.${at + 500}` }));
    for (let at = 0; at < 40; at += 1) fake.wrote(`BR.${at + 500}`);
    await flush(100);
    expect(fake.taken.length).toBeLessThanOrEqual(10);
    await flush(500);
    expect(fake.taken).toHaveLength(40);
  });
});

describe("a signal", () => {
  it("is of the last message someone wrote, read and being answered together", async () => {
    await sending.show(ANA, "typing");
    expect(fake.signals, "there is nothing to mark").toEqual([]);
    for (const id of ["w1", "w2"]) sending.heard(ANA, id);
    await sending.show(ANA, "read");
    await sending.show(ANA, "typing");
    expect(fake.signals).toEqual([{ messaging_product: "whatsapp", status: "read", message_id: "w2" }, { messaging_product: "whatsapp", status: "read", message_id: "w2", typing_indicator: { type: "text" } }]);
    fake.fail("cut");
    await expect(sending.show(ANA, "typing")).resolves.toBeUndefined();
    stop.abort();
    await sending.show(ANA, "typing");
    expect(fake.signals).toHaveLength(2);
  });
});

it("sends nothing once it is over", async () => {
  stop.abort();
  expect(await sending.send(message())).toMatchObject({ is: "later" });
  expect(fake.calls).toEqual([]);
});
