import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConnectionState, Outgoing } from "../driver.ts";
import { convert } from "../convert.ts";
import { fixture, OURS, WAIT } from "../testing/whatsapp-qr-fixture.ts";

afterEach(() => { vi.restoreAllMocks(); });

const ANA = { phone: "5511900000002", lid: "90000000000002" }, BIA = { phone: "5511900000003", lid: "90000000000003" }, HOUR = 3_600_000;
const TO_ANA = `${OURS.lid}/${ANA.lid}`;
let ids = 0;
const answer = (more: Partial<Outgoing> = {}): Outgoing => ({ conversation: TO_ANA, id: `row-${++ids}-0`, reply: true, text: "oi", ...more });

/** Ana wrote, and the channel is on. */
async function talking(options: Parameters<typeof fixture>[0] = {}) {
  const f = await fixture(options), ana = f.fake.person(ANA.phone, ANA.lid);
  await f.ready();
  const wrote = await ana.write("oi");
  await vi.waitFor(() => { expect(f.received).toHaveLength(1); }, WAIT);
  const send = (message: Outgoing) => f.supervisor.connectionOf("one")!.send(message);
  /** What the account told WhatsApp of a kind, after the first `from`. */
  const said = (tag: string) => f.fake.asked.filter((node) => node.tag === tag);
  return { ...f, ana, wrote, send, said };
}

describe("an answer by WhatsApp", () => {
  it("reaches the person, who sees the message read and somebody typing before it", async () => {
    const f = await talking(), sent = await f.send(answer({ text: "Veja https://example.com" }));
    expect(f.fake.sent).toMatchObject([{ id: sent.is === "sent" && sent.id, to: f.ana.lid, text: "Veja https://example.com", times: 1 }]);
    const { extendedTextMessage: text } = f.fake.sent[0]!.message;
    expect([text?.matchedText, text?.title, text?.jpegThumbnail].filter((one) => one?.length), "no preview is fetched or sent").toEqual([]);
    const order = f.fake.asked.filter(({ tag, attrs }) => tag === "message" || tag === "chatstate" || (tag === "receipt" && attrs.type?.startsWith("read"))).map(({ tag, attrs }) => [tag, attrs.to, tag === "receipt" ? attrs.id : undefined]);
    expect(order).toEqual([["receipt", f.ana.lid, f.wrote], ["chatstate", f.ana.lid, undefined], ["message", f.ana.lid, undefined]]);
    expect(await f.ana.write("obrigada"), "and they go on talking").toBeTruthy();
    await vi.waitFor(() => { expect(f.received).toHaveLength(2); }, WAIT);
  }, 60_000);

  it("is sent only once WhatsApp says it has it", async () => {
    const f = await talking(), release = f.fake.hold(), done = vi.fn(), sent = f.send(answer()).then(done);
    await vi.waitFor(() => { expect(f.fake.sent).toHaveLength(1); }, WAIT);
    await new Promise((later) => { setTimeout(later, 100); });
    expect(done).not.toHaveBeenCalled();
    release();
    await sent;
    expect(done).toHaveBeenCalledWith({ is: "sent", id: f.fake.sent[0]!.id });
  }, 60_000);

  it("with no answer in time is a doubt, and goes again under the same id", async () => {
    const f = await talking({ ackMs: 400 }), message = answer();
    f.fake.answerNext("silent");
    expect(await f.send(message)).toEqual({ is: "unknown" });
    expect(await f.send(message)).toEqual({ is: "sent", id: f.fake.sent[0]!.id });
    expect(f.fake.sent).toMatchObject([{ times: 2 }]);
  }, 60_000);

  it("whose yes came late is not given a second time", async () => {
    const f = await talking({ ackMs: 400 }), release = f.fake.hold(), message = answer();
    expect(await f.send(message)).toEqual({ is: "unknown" });
    release();
    await new Promise((later) => { setTimeout(later, 200); });
    expect(await f.send(message)).toMatchObject({ is: "sent" });
    expect(f.fake.sent).toMatchObject([{ times: 1 }]);
  }, 60_000);

  it("to someone who is not at WhatsApp is told so, and nothing leaves", async () => {
    const f = await talking();
    expect(await f.send(answer({ conversation: `${OURS.lid}/90000000000077` }))).toEqual({ is: "refused", why: "gone" });
    f.fake.answerNext({ error: 479 });
    expect(await f.send(answer())).toEqual({ is: "refused", why: "unsupported" });
    expect(f.fake.sent).toHaveLength(1);
  }, 60_000);

  it("brings the choices of a question as a numbered list, for there are no buttons", async () => {
    const f = await talking(), [piece] = convert({ text: "Qual?", choices: ["Azul", "Verde"] }, f.driver.can, { link: null, media: false, signature: null, say: (line) => line });
    expect(piece!.choices).toBeUndefined();
    await f.send(answer({ text: piece!.text! }));
    expect(f.fake.sent[0]!.text).toContain("1. Azul\n2. Verde");
  }, 60_000);
});

describe("an account under a limit", () => {
  const inHours = (hours: number) => Math.floor(Date.now() / 1000) + hours * 3600;

  it("waits for the date WhatsApp gives, says so, and still answers", async () => {
    const f = await talking(), until = inHours(5), limited: ConnectionState = { is: "on", limited: { until: until * 1000 } }, bia = f.fake.person(BIA.phone, BIA.lid, "Bia");
    f.fake.limit({ lock: { active: true, until } });
    f.fake.answerNext({ error: 463 });
    const held = await f.send(answer());
    expect(held).toMatchObject({ is: "later", paced: true });
    expect(held.is === "later" && held.afterMs / HOUR).toBeCloseTo(5, 1);
    await f.is(limited);
    expect(await f.send(answer())).toMatchObject({ is: "later", paced: true });
    expect(await f.send(answer({ reply: false }))).toMatchObject({ is: "later", paced: true });
    expect(f.fake.sent, "and nothing insisted").toHaveLength(1);
    await bia.write("oi");
    expect(await f.send(answer({ conversation: `${OURS.lid}/${BIA.lid}` }))).toMatchObject({ is: "sent" });
    f.fake.drop();
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    await f.is(limited);
  }, 90_000);

  it("is not under one when only the proof of the conversation was missing", async () => {
    const f = await talking();
    f.fake.answerNext({ error: 463 });
    expect(await f.send(answer())).toEqual({ is: "later", afterMs: 60_000 });
    expect(f.state()).toEqual({ is: "on" });
    expect(await f.send(answer())).toMatchObject({ is: "sent" });
  }, 60_000);

  it("with no quota left waits for the end of its cycle, or asks again when that is not told", async () => {
    const f = await talking(), until = inHours(48);
    f.fake.limit("broken");
    f.fake.answerNext({ error: 475 });
    expect(await f.send(answer())).toEqual({ is: "later", afterMs: HOUR, paced: true });
    await f.is({ is: "on", limited: { until: null } });
    f.fake.limit({ cap: { status: "CAPPED", until } });
    f.fake.warn();
    await f.is({ is: "on", limited: { until: until * 1000 } });
    f.fake.limit({ cap: { status: "FIRST_WARNING", until } });
    f.fake.warn();
    await f.is({ is: "on" });
  }, 60_000);
});

describe("a device that could not read a message", () => {
  it("is given it again, also after the channel is opened anew, and nobody else is", async () => {
    const f = await talking(), message = answer({ text: "segredo" }), sent = await f.send(message), id = sent.is === "sent" ? sent.id : "";
    expect(await f.ana.askAgain(id)).toBe(true);
    f.fake.drop();
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    await f.is({ is: "on" });
    await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
    expect(await f.ana.askAgain(id)).toBe(true);
    expect(f.fake.sent[0]).toMatchObject({ text: "segredo", times: 3 });
    expect(f.resends).toEqual([message.id, message.id]);
    const bia = f.fake.person(BIA.phone, BIA.lid, "Bia");
    await bia.write("oi");
    expect(await bia.askAgain(id, true), "Security: not even by its id").toBe(false);
    expect(f.resends).toHaveLength(2);
  }, 90_000);

  it("leaves no word of the message in the database, and the copy goes with the contact", async () => {
    const f = await talking();
    await f.send(answer({ text: "palavra-secreta" }));
    const rows = () => f.vault.sessionOf("one").names("sent").length;
    expect(rows()).toBe(1);
    f.store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(f.bytes()).not.toMatch(/palavra-secreta|3EB0/);
    f.store.db.prepare("INSERT INTO conversations (id, channel, ref, kind, sealed, pending) VALUES ('v', 'one', ?, 'direct', x'00', 0)").run(f.store.refOf("conversation/one", TO_ANA));
    f.store.db.exec("DELETE FROM conversations WHERE id = 'v'");
    expect(rows()).toBe(0);
  }, 60_000);
});
