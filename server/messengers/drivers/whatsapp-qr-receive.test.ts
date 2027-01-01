import { randomBytes } from "node:crypto";
import { messageSecretCrypto, proto } from "baileys";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Incoming, SessionEntry } from "../driver.ts";
import type { FakePerson } from "../testing/fake-whatsapp.ts";
import { fixture, OURS, WAIT } from "../testing/whatsapp-qr-fixture.ts";

afterEach(() => { vi.unstubAllEnvs(); });

const ANA = { phone: "5511900000002", lid: "90000000000002" }, BIA = { phone: "5511900000003", lid: "90000000000003" };
const BY_PHONE = { from: `${ANA.phone}@s.whatsapp.net`, addressing_mode: "pn", sender_pn: null };
const { Type } = proto.Message.ProtocolMessage;
type Fixture = Awaited<ReturnType<typeof fixture>>;
const ana = (f: Fixture) => f.fake.person(ANA.phone, ANA.lid);
const news = async (f: Fixture, count: number): Promise<Incoming[]> => vi.waitFor(() => { const all = f.received.map(({ message }) => message); expect(all.length, JSON.stringify([f.states.one, all])).toBeGreaterThanOrEqual(count); return all; }, WAIT);
const quiet = (ms: number) => new Promise((done) => { setTimeout(done, ms); });
/** What the account's own phone tells this device, which is not a message of a conversation. */
const own = (f: Fixture) => f.fake.person(OURS.phone, OURS.lid, "DmzBot");
const recovered = (id: string, message: proto.IMessage): proto.IMessage => ({ protocolMessage: { type: Type.PEER_DATA_OPERATION_REQUEST_RESPONSE_MESSAGE, peerDataOperationRequestResponseMessage: { stanzaId: "ASKED", peerDataOperationResult: [
  { placeholderMessageResendResponse: { webMessageInfoBytes: proto.WebMessageInfo.encode({ key: { remoteJid: `${ANA.phone}@s.whatsapp.net`, fromMe: false, id }, message, messageTimestamp: 1_798_400_000 }).finish() } },
] } } });
const PEER = { attrs: { category: "peer", notify: null, sender_pn: null } };

/** The connection without its supervisor. `written` is told the kinds of what is about to be written, each time. */
async function alone(f: Fixture, written: (kinds: string[], entries: readonly SessionEntry[]) => void): Promise<{ received: Incoming[] }> {
  const session = f.vault.sessionOf("one"), received: Incoming[] = [];
  const connection = await f.driver.open({
    channel: { id: "one", kind: "whatsapp-qr", settings: {} }, session: { ...session, commit(change) { written((change.write ?? []).map(({ name }) => name.split("/")[0]!), change.write ?? []); session.commit(change); } },
    secrets: f.vault.secretsOf("one"), cursor: f.vault.cursorOf("one"), address: () => {}, accountName: () => {}, account: () => ({ read: () => null, write: () => {} }), receive: async (one) => { received.push(one); }, notDelivered: () => {}, mayResend: () => true,
    signal: new AbortController().signal, state: () => {}, pairing: (step) => { if (step) f.fake.scan(step.value, OURS); },
  });
  f.ends(() => connection.close());
  await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
  return { received };
}

describe("what is written to the number", () => {
  it("arrives in order in each conversation, and one that stops holds no other", async () => {
    const f = await fixture(), [one, other] = [ana(f), f.fake.person(BIA.phone, BIA.lid, "Bia")];
    await f.ready();
    let failing = true;
    f.breaks((message) => failing && message.from.id === ANA.lid);
    const ids = [await one.write("um"), await one.write("dois")], free = await other.write("oi");
    expect((await news(f, 1))[0]).toMatchObject({ id: free, from: { id: BIA.lid, name: "Bia" } });
    failing = false;
    expect((await news(f, 3)).slice(1).map(({ id }) => id)).toEqual(ids);
  }, 60_000);

  it("is not lost when the core fails five times: the channel falls, and hands it over when it is back", async () => {
    const f = await fixture();
    await f.ready();
    f.breaks(() => true);
    const id = await ana(f).write("não some");
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    expect(f.fake.waiting, "WhatsApp was told it is here, and does not send it again").toEqual([]);
    f.breaks(null);
    expect((await news(f, 1)).map((one) => one.id)).toEqual([id]);
    await f.is({ is: "on" });
  }, 90_000);

  it("on the phone of the account says so", async () => {
    const f = await fixture();
    await f.ready();
    await own(f).write({ deviceSentMessage: { destinationJid: `${ANA.lid}@lid`, message: { conversation: "sou eu" } } }, undefined, { attrs: { recipient: `${ANA.lid}@lid`, sender_pn: null } });
    expect((await news(f, 1))[0]).toMatchObject({ ownNumber: true, text: "sou eu", from: { id: OURS.lid }, conversation: { id: `${OURS.lid}/${ANA.lid}` } });
  }, 60_000);

  it("in a group is let go unopened, and the group is told of once", async () => {
    const f = await fixture();
    await f.ready();
    for (const id of ["G1", "G2"]) f.fake.send({ tag: "message", attrs: { id, from: "120363000000000001@g.us", participant: `${ANA.lid}@lid`, type: "text", t: "1798400000", addressing_mode: "lid" }, content: [{ tag: "enc", attrs: { v: "2", type: "skmsg" }, content: Buffer.from("not opened") }] });
    await vi.waitFor(() => { expect(f.fake.confirmations.map(({ id }) => id)).toEqual(["G1", "G2"]); }, WAIT);
    await ana(f).write("direto");
    const all = await news(f, 2);
    expect(all.filter(({ conversation: { kind } }) => kind === "group")).toEqual([
      expect.objectContaining({ is: "joined", bot: true, conversation: { id: `${OURS.lid}/120363000000000001@g.us`, kind: "group" }, from: { id: OURS.lid } }),
    ]);
    expect(JSON.stringify(all)).not.toContain("G2");
  }, 60_000);
});

describe("someone known by the phone alone", () => {
  it("is who WhatsApp says has it", async () => {
    const f = await fixture();
    await f.ready();
    f.fake.tells(ANA.phone, ANA.lid);
    await ana(f).write("oi", undefined, { attrs: BY_PHONE });
    expect((await news(f, 1))[0]).toMatchObject({ from: { id: ANA.lid, phone: `+${ANA.phone}` }, conversation: { id: `${OURS.lid}/${ANA.lid}` } });
  }, 60_000);

  it.each(["does not know", "fails to tell", "does not answer"])("is nobody known when WhatsApp %s, and the message is not lost", async (how) => {
    const f = await fixture();
    await f.ready();
    if (how !== "does not know") f.fake.breakLookup(how === "fails to tell" ? "broken" : "silent");
    const id = await ana(f).write("oi", undefined, { attrs: BY_PHONE });
    expect((await news(f, 1))[0]).toMatchObject({ id, from: { passing: true, phone: `+${ANA.phone}` } });
    await vi.waitFor(() => { expect(f.fake.confirmations).toEqual([{ id, how: expect.not.stringContaining("ack") }]); }, WAIT);
  }, 60_000);
});

it("keeps what is of a phone's conversation under the day the server is in, as the core does, also after its zone changes", async () => {
  // It is another day in each, at any time.
  vi.stubEnv("TZ", "Etc/GMT+12");
  const kept: SessionEntry[] = [], f = await fixture(), { received } = await alone(f, (_kinds, written) => { kept.push(...written); });
  vi.stubEnv("TZ", "Etc/GMT-14");
  await ana(f).write({ conversation: "oi", messageContextInfo: { messageSecret: Buffer.alloc(32, 7) } }, undefined, { attrs: BY_PHONE });
  await vi.waitFor(() => { expect(received).toHaveLength(1); }, WAIT);
  const { id } = received[0]!.conversation, day = new Intl.DateTimeFormat("en-CA", { timeZone: "Etc/GMT-14" }).format(received[0]!.at);
  expect(id).toBe(`${OURS.lid}/phone/${ANA.phone}/${day}`);
  const of = (kind: string) => kept.filter(({ name }) => name.startsWith(`${kind}/`)).map(({ conversation }) => conversation);
  expect(new Set(of("journal"))).toEqual(new Set([id]));
  expect(new Set(of("message-secret"))).toEqual(new Set([id]));
  await ana(f).write("não abre", undefined, { attrs: BY_PHONE, spoiled: true });
  await vi.waitFor(() => { expect(of("unopened")).toEqual([id]); }, WAIT);
}, 60_000);

it("is confirmed to WhatsApp only once it is kept, also from someone it could not name", async () => {
  const f = await fixture(), before: number[] = [], { received } = await alone(f, (kinds) => { if (kinds.includes("journal")) before.push(f.fake.confirmations.length); });
  f.fake.breakLookup("broken");
  const id = await ana(f).write("oi", undefined, { attrs: BY_PHONE });
  await vi.waitFor(() => { expect(f.fake.confirmations.map((one) => one.id)).toEqual([id]); }, WAIT);
  expect(before, "nothing was confirmed when it was about to be kept").toEqual([0]);
  await vi.waitFor(() => { expect(received).toEqual([expect.objectContaining({ id, text: "oi", from: expect.objectContaining({ passing: true }) })]); }, WAIT);
}, 60_000);

describe("a message that does not open", () => {
  const UNREAD = { is: "message", unsupported: "other", from: { id: ANA.lid }, conversation: { id: `${OURS.lid}/${ANA.lid}` } };

  it("is told of when its time is over, once, and does not bar the true one", async () => {
    const f = await fixture({ unopenedMs: 1500 }), one = ana(f);
    await f.ready();
    const id = await one.write("não abre", undefined, { spoiled: true });
    const [told] = await news(f, 1);
    expect(told).toMatchObject(UNREAD);
    expect(told!.id).not.toBe(id);
    expect(f.fake.confirmations).toContainEqual({ id, how: "retry" });
    await one.write("agora abre", id);
    expect((await news(f, 2))[1]).toMatchObject({ id, text: "agora abre" });
    await quiet(2000);
    expect(f.received).toHaveLength(2);
  }, 60_000);

  it("that comes in time is told of by itself alone", async () => {
    const f = await fixture({ unopenedMs: 2000 }), one = ana(f);
    await f.ready();
    const id = await one.write("não abre", undefined, { spoiled: true });
    await vi.waitFor(() => { expect(f.fake.confirmations).toContainEqual({ id, how: "retry" }); }, WAIT);
    await one.write("agora abre", id);
    await news(f, 1);
    await quiet(2500);
    expect(f.received.map(({ message }) => message)).toEqual([expect.objectContaining({ id, text: "agora abre" })]);
  }, 60_000);

  it("is still told of when the server stopped meanwhile", async () => {
    const f = await fixture({ unopenedMs: 4000 });
    await f.ready();
    const id = await ana(f).write("não abre", undefined, { spoiled: true });
    await vi.waitFor(() => { expect(f.vault.sessionOf("one").names("unopened")).toHaveLength(1); }, WAIT);
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    expect(f.received).toEqual([]);
    f.channels.get("one")!.on = true;
    await f.connect();
    expect((await news(f, 1))[0]).toMatchObject(UNREAD);
    expect(f.received[0]!.message.id).not.toBe(id);
    await f.connect();
    await f.is({ is: "on" });
    await quiet(500);
    expect(f.received, "opened again, it does not say it again").toHaveLength(1);
  }, 60_000);

  it("to be seen only once is told of too, and one of the account's own is not", async () => {
    const f = await fixture({ unopenedMs: 500 });
    await f.ready();
    await own(f).write("minha", undefined, { spoiled: true, attrs: { recipient: `${ANA.lid}@lid`, sender_pn: null } });
    await ana(f).write("uma vez", undefined, { absent: "view_once" });
    await news(f, 1);
    await quiet(1500);
    expect(f.received.map(({ message }) => message)).toMatchObject([UNREAD]);
  }, 60_000);

  it("comes by the phone of the account, as who wrote it, and is told of no more", async () => {
    const f = await fixture({ unopenedMs: 5000 });
    await f.ready();
    const id = await ana(f).write("sem conteúdo", undefined, { absent: true });
    await vi.waitFor(() => { expect(f.vault.sessionOf("one").names("unopened")).toHaveLength(1); }, WAIT);
    await own(f).write(recovered(id, { conversation: "veio do celular" }), undefined, PEER);
    expect((await news(f, 1))[0]).toMatchObject({ id, text: "veio do celular", from: { id: ANA.lid, name: "Ana" }, conversation: { id: `${OURS.lid}/${ANA.lid}` } });
    await quiet(5500);
    expect(f.received).toHaveLength(1);
  }, 60_000);

  it("is not taken from anyone who says to be that phone", async () => {
    const f = await fixture(), bia = f.fake.person(BIA.phone, BIA.lid, "Bia");
    await f.ready();
    await bia.write(recovered("FORGED", { conversation: "sou a Ana" }), undefined, PEER);
    await bia.write(recovered("FORGED", { conversation: "sou a Ana" }));
    const last = await bia.write("fim");
    await vi.waitFor(() => { expect(f.received.map(({ message }) => message.id)).toContain(last); }, WAIT);
    expect(JSON.stringify(f.received)).not.toContain("sou a Ana");
  }, 60_000);
});

describe("an edit under a second cipher", () => {
  const secret = randomBytes(32), jid = `${ANA.lid}@lid`;
  const written: proto.IMessage = { conversation: "às 9", messageContextInfo: { messageSecret: secret } };
  function edit(of: string, text: string, key = secret): proto.IMessage {
    const iv = randomBytes(12), target = { remoteJid: `${OURS.lid}@lid`, fromMe: true, id: of };
    const inside = proto.Message.encode({ protocolMessage: { type: Type.MESSAGE_EDIT, key: target, editedMessage: { conversation: text }, timestampMs: 1_798_400_005_000 } }).finish();
    return { secretEncryptedMessage: { targetMessageKey: target, secretEncType: 2, encIv: iv, encPayload: messageSecretCrypto.encryptAddon(inside, key, iv, of, { originalSender: jid, addonSender: jid }, "Message Edit") } };
  }
  const again = async (f: Fixture) => {
    await f.connect();
    await f.is({ is: "on" });
    await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
  };

  it("is an edit like any other, also when the server stopped in between", async () => {
    const f = await fixture(), one = ana(f);
    await f.ready();
    const of = await one.write(written);
    await news(f, 1);
    await one.write(edit(of, "às 10"));
    expect((await news(f, 2))[1]).toMatchObject({ is: "edit", of, text: "às 10" });
    await again(f);
    await one.write(edit(of, "às 11"));
    expect((await news(f, 3))[2]).toMatchObject({ is: "edit", of, text: "às 11", from: { id: ANA.lid } });
  }, 60_000);

  it("of a message of someone else, or that does not open, changes nothing", async () => {
    const f = await fixture(), one: FakePerson = ana(f), bia = f.fake.person(BIA.phone, BIA.lid, "Bia");
    await f.ready();
    const of = await one.write(written);
    await bia.write(edit(of, "mudei a sua"));
    await one.write(edit(of, "chave errada", randomBytes(32)));
    const last = await one.write("fim");
    await vi.waitFor(() => { expect(f.received.map(({ message }) => message.id)).toContain(last); }, WAIT);
    expect(f.received.filter(({ message: { is } }) => is === "edit")).toEqual([]);
  }, 60_000);

  it("opens by a secret that is on disk with the message, and not after it", async () => {
    const f = await fixture(), commits: string[][] = [], { received } = await alone(f, (names) => { commits.push(names); });
    await ana(f).write(written);
    await vi.waitFor(() => { expect(received).toHaveLength(1); }, WAIT);
    expect(commits.find((names) => names.includes("journal"))).toContain("message-secret");
  }, 60_000);

  it("needs a secret that is kept with the message, for thirty days, and goes with the conversation", async () => {
    const f = await fixture();
    await f.ready();
    await ana(f).write(written);
    await news(f, 1);
    const rows = () => f.store.db.prepare("SELECT conversation, until FROM sessions WHERE channel = 'one' AND until IS NOT NULL").all() as { conversation: string; until: number }[];
    await vi.waitFor(() => { expect(rows()).toHaveLength(1); }, WAIT);
    const [{ conversation, until }] = rows() as [{ conversation: string; until: number }], day = 86_400_000;
    expect(until - Date.now()).toBeGreaterThan(29.9 * day);
    expect(until - Date.now()).toBeLessThan(30.1 * day);
    expect(conversation).toBe(f.store.refOf("conversation/one", `${OURS.lid}/${ANA.lid}`));
    expect(f.vault.sessionOf("one").names("message-secret")).toHaveLength(1);
  }, 60_000);
});
