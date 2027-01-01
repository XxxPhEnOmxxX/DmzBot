import { describe, expect, it, vi } from "vitest";

import type { Incoming } from "../driver.ts";
import { fixture, OURS, WAIT } from "../testing/whatsapp-qr-fixture.ts";

const ANA = { phone: "5511900000002", lid: "90000000000002" }, BIA = { phone: "5511900000003", lid: "90000000000003" };
const GROUP = "120363000000000001@g.us", HERE = `${OURS.lid}/${GROUP}`, US = `${OURS.lid}@lid`, ADMIN = `${ANA.lid}@lid`;
type Fixture = Awaited<ReturnType<typeof fixture>>;
const all = (f: Fixture) => f.received.map(({ message }) => message);
const of = <K extends Incoming["is"]>(f: Fixture, is: K) => all(f).filter((one): one is Extract<Incoming, { is: K }> => one.is === is);
const arrives = <K extends Incoming["is"]>(f: Fixture, is: K, count = 1) => vi.waitFor(() => { expect(of(f, is).length, JSON.stringify(all(f))).toBeGreaterThanOrEqual(count); return of(f, is); }, WAIT);
const quiet = (ms: number) => new Promise((done) => { setTimeout(done, ms); });

/** A group with Ana in it, and the account put there by her. */
async function inGroup(f: Fixture) {
  const ana = f.fake.person(ANA.phone, ANA.lid);
  await f.ready();
  f.fake.group(GROUP, [ADMIN], "Pedidos");
  f.fake.addAccount(GROUP, ADMIN);
  await arrives(f, "joined");
  return ana;
}
/** Every name and value of the session, as the server reads them. */
const session = (f: Fixture): string => {
  const kept = f.vault.sessionOf("one");
  return ["creds", "lid-mapping", "device-list", "session", "sender-key", "sender-key-memory", "message-secret", "journal", "unopened", "pre-key", "tctoken", "identity-key"]
    .flatMap((kind) => kept.names(kind)).flatMap((name) => [name, kept.read([name]).get(name)?.toString() ?? ""]).join("\n");
};

describe("a group of WhatsApp", () => {
  it("is told of when the account is put there, and when it is taken out", async () => {
    const f = await fixture();
    await inGroup(f);
    expect(of(f, "joined")[0]).toMatchObject({ bot: true, conversation: { id: HERE, kind: "group", name: "Pedidos" }, from: { id: ANA.lid } });
    f.fake.removeMember(GROUP, US, ADMIN);
    expect((await arrives(f, "left"))[0]).toMatchObject({ conversation: { id: HERE, kind: "group" }, from: { id: ANA.lid } });
  }, 60_000);

  it.each([["by the hidden id alone", US], ["by the phone alone", `${OURS.phone}@s.whatsapp.net`]])("knows its own account %s when it is taken out", async (_how, jid) => {
    const f = await fixture();
    await inGroup(f);
    f.fake.removeMember(GROUP, jid, ADMIN);
    await arrives(f, "left");
  }, 60_000);

  it("does not take someone else coming or going for the bot", async () => {
    const f = await fixture();
    await inGroup(f);
    f.fake.addMember(GROUP, `${BIA.lid}@lid`, ADMIN);
    f.fake.removeMember(GROUP, `${BIA.lid}@lid`, ADMIN);
    await quiet(500);
    expect([of(f, "joined").filter((one) => one.bot).length, of(f, "left").length]).toEqual([1, 0]);
  }, 60_000);

  it("tells of who comes in, keeping no phone, once also when the account was away", async () => {
    const logged = (["log", "info", "warn", "error"] as const).map((level) => vi.spyOn(console, level));
    const f = await fixture(), entered = () => of(f, "joined").filter((one) => !one.bot);
    await inGroup(f);
    f.fake.addMember(GROUP, `${BIA.lid}@lid`, ADMIN, { phone_number: `${BIA.phone}@s.whatsapp.net` });
    await vi.waitFor(() => { expect(entered()).toHaveLength(1); }, WAIT);
    expect(entered()[0]).toMatchObject({ bot: false, conversation: { id: HERE, kind: "group" }, from: { id: BIA.lid, phone: `+${BIA.phone}` } });
    f.fake.removeMember(GROUP, `${BIA.lid}@lid`, ADMIN);
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    f.fake.addMember(GROUP, "90000000000004@lid", ADMIN, { phone_number: "5511900000004@s.whatsapp.net" });
    f.channels.get("one")!.on = true;
    await f.connect("one");
    await vi.waitFor(() => { expect(entered()).toHaveLength(2); }, WAIT);
    await quiet(1000);
    expect(entered().map(({ from }) => from.id)).toEqual([BIA.lid, "90000000000004"]);
    for (const phone of [BIA.phone, "5511900000004"]) {
      expect(session(f)).not.toContain(phone);
      expect(f.bytes()).not.toContain(phone);
      expect(logged.flatMap((one) => one.mock.calls).join()).not.toContain(phone);
    }
  }, 60_000);

  it("brings what is written there, with who wrote, who was called and what was answered", async () => {
    const f = await fixture(), ana = await inGroup(f), bia = f.fake.person(BIA.phone, BIA.lid, "Bia");
    f.fake.group(GROUP, [`${BIA.lid}@lid`]);
    await ana.writeIn(GROUP, "bom dia");
    await bia.writeIn(GROUP, { extendedTextMessage: { text: "@x por LID", contextInfo: { mentionedJid: [US] } } });
    await bia.writeIn(GROUP, { extendedTextMessage: { text: "@x por telefone", contextInfo: { mentionedJid: [`${OURS.phone}@s.whatsapp.net`] } } });
    await bia.writeIn(GROUP, { extendedTextMessage: { text: "isso", contextInfo: { stanzaId: "3EB0Q", participant: ADMIN, quotedMessage: { conversation: "pague hoje" } } } });
    const said = await arrives(f, "message", 4);
    expect(said.map(({ text, mentioned }) => [text, mentioned])).toEqual([["bom dia", false], ["@x por LID", true], ["@x por telefone", true], ["isso", false]]);
    expect(said[0]).toMatchObject({ conversation: { id: HERE, kind: "group" }, from: { id: ANA.lid, phone: `+${ANA.phone}`, name: "Ana" }, ownNumber: false });
    expect(said[3]).toMatchObject({ replyTo: "3EB0Q", quoted: { from: { id: ANA.lid }, text: "pague hoje" } });
  }, 60_000);

  it("says when only administrators write there, and when anybody does again", async () => {
    const f = await fixture();
    await inGroup(f);
    f.fake.announce(GROUP, true, ADMIN);
    expect((await arrives(f, "group"))[0]).toMatchObject({ conversation: { id: HERE }, reads: "all", writes: false });
    f.fake.announce(GROUP, false, ADMIN);
    expect((await arrives(f, "group", 2))[1]).toMatchObject({ writes: true });
  }, 60_000);

  it("takes what the bot sends, asking who is there only once", async () => {
    const f = await fixture(), ana = await inGroup(f);
    await ana.writeIn(GROUP, "oi");
    await arrives(f, "message");
    // Someone came: the list that came with the group no longer serves.
    f.fake.addMember(GROUP, `${BIA.lid}@lid`, ADMIN);
    f.fake.person(BIA.phone, BIA.lid, "Bia");
    await quiet(500);
    const asks = () => f.fake.asked.filter((node) => node.attrs.xmlns === "w:g2" && node.attrs.to === GROUP).length, connection = f.supervisor.connectionOf("one")!;
    for (const id of ["m1", "m2"]) expect(await connection.send({ conversation: HERE, id, reply: true, text: `resposta ${id}` })).toMatchObject({ is: "sent" });
    expect(f.fake.sent.map(({ text, to }) => [text, to])).toEqual([["resposta m1", GROUP], ["resposta m2", GROUP]]);
    expect(asks()).toBe(1);
  }, 60_000);

  it("takes what the bot starts there without counting it as someone new to it", async () => {
    const f = await fixture();
    f.channels.get("one")!.settings = { newPerDay: "0", waitSeconds: "0" };
    await inGroup(f);
    expect(await f.supervisor.connectionOf("one")!.send({ conversation: HERE, id: "m1", reply: false, text: "bom dia" })).toMatchObject({ is: "sent" });
    expect(await f.supervisor.connectionOf("one")!.send({ conversation: `${OURS.lid}/90000000000009`, id: "m2", reply: false, text: "oi" })).toMatchObject({ is: "later", paced: true });
  }, 60_000);

  it("is left when the core says so", async () => {
    const f = await fixture();
    await inGroup(f);
    const connection = f.supervisor.connectionOf("one")!;
    expect((await connection.groups!()).map(({ id, name }) => [id, name])).toEqual([[HERE, "Pedidos"]]);
    for (const who of [ANA.lid, ANA.phone]) expect(session(f), "listing keeps nothing of who is there").not.toContain(who);
    expect(await connection.leave!(HERE)).toBe(true);
    expect(await connection.groups!()).toEqual([]);
    expect(await connection.leave!(HERE)).toBe(false);
  }, 60_000);

  it("keeps in the journal what the core lets in, and hands it over after it fell", async () => {
    const f = await fixture(), ana = await inGroup(f);
    f.lets(HERE);
    f.breaks((message) => message.is === "message");
    await ana.writeIn(GROUP, "fica guardado");
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    f.breaks(null);
    expect((await arrives(f, "message"))[0]).toMatchObject({ text: "fica guardado" });
  }, 90_000);

  it("writes nothing of what the core does not let in, not even to hand it over later", async () => {
    const f = await fixture(), ana = await inGroup(f), words = "MARCA-DE-GRUPO-NAO-AUTORIZADO";
    const nowhere = () => {
      expect(session(f)).not.toContain(words);
      expect(f.vault.sessionOf("one").names("journal")).toEqual([]);
      expect(f.bytes()).not.toContain(words);
    };
    f.breaks((message) => message.is === "message");
    await ana.writeIn(GROUP, words);
    await vi.waitFor(() => { expect(f.fake.confirmations.length).toBeGreaterThan(0); }, WAIT);
    nowhere();
    // The connection falls while it still tries to hand it over: what was never written is gone.
    await vi.waitFor(() => { expect(f.states.one).toContainEqual({ is: "down" }); }, WAIT);
    nowhere();
    f.breaks(null);
    await f.is({ is: "on" });
    await quiet(2000);
    expect(of(f, "message")).toEqual([]);
    nowhere();
  }, 60_000);

  it("does not hold up a conversation with a person under a minute's worth of a group not let in", async () => {
    const f = await fixture(), ana = await inGroup(f);
    for (let n = 0; n < 1000; n += 1) await ana.writeIn(GROUP, `ruído ${n}`);
    const from = Date.now();
    await ana.write("direto");
    await vi.waitFor(() => { expect(of(f, "message").some(({ text }) => text === "direto")).toBe(true); }, WAIT);
    // A thousand come in a minute, and all of them at once take a fraction of it.
    console.info(`the direct message waited ${Date.now() - from} ms behind a thousand of a group`);
    expect(Date.now() - from).toBeLessThan(30_000);
  }, 120_000);

  it("keeps neither who is there nor their phones", async () => {
    const logged = (["log", "info", "warn", "error"] as const).map((level) => vi.spyOn(console, level));
    const f = await fixture(), ana = await inGroup(f), bia = f.fake.person(BIA.phone, BIA.lid, "Bia-Marca");
    f.fake.addMember(GROUP, `${BIA.lid}@lid`, ADMIN);
    await bia.writeIn(GROUP, "oi");
    await ana.writeIn(GROUP, "oi");
    await arrives(f, "message", 2);
    expect(await f.supervisor.connectionOf("one")!.send({ conversation: HERE, id: "m1", reply: true, text: "olá" })).toMatchObject({ is: "sent" });
    await quiet(500);
    expect(session(f)).not.toContain(BIA.phone);
    expect(session(f)).not.toContain("Bia-Marca");
    expect(logged.flatMap((one) => one.mock.calls).join()).not.toContain(BIA.phone);
    expect(f.vault.sessionOf("one").names("sender-key-memory")).toEqual([]);
  }, 60_000);

  /** The kinds of the session whose names say which group, who writes in it and by which device. */
  const named = (f: Fixture) => ["sender-key", "message-secret"].flatMap((kind) => f.vault.sessionOf("one").names(kind));
  const sealedWords = { conversation: "oi", messageContextInfo: { messageSecret: Buffer.alloc(32, 7) } };
  const reopen = async (f: Fixture) => {
    f.channels.get("one")!.on = false;
    await f.supervisor.disconnect("one");
    f.channels.get("one")!.on = true;
    await f.connect("one");
    await f.is({ is: "on" });
    await vi.waitFor(() => { expect(f.fake.connected()).toBe(true); }, WAIT);
  };

  it("leaves on disk nothing that names a group not let in, only the session with the device that wrote there", async () => {
    const f = await fixture(), ana = await inGroup(f);
    await ana.writeIn(GROUP, sealedWords);
    await ana.writeIn(GROUP, "de novo");
    // Held in memory, the key still opens what comes.
    await arrives(f, "message", 2);
    expect(named(f)).toEqual([]);
    expect(session(f)).not.toContain(GROUP);
    // The limit: the session with one person's device, which says nothing of where they were met.
    expect(f.vault.sessionOf("one").names("session")).toEqual([expect.stringContaining(ANA.lid)]);
    // Turned off, the channel keeps its session.
    await reopen(f);
    expect(session(f)).not.toContain(GROUP);
    expect(f.vault.sessionOf("one").names("session")).toHaveLength(1);
    expect(f.bytes()).not.toContain(GROUP);
    f.channels.delete("one");
    await f.supervisor.disconnect("one");
    expect(f.rows(), "taken off, the account leaves no session").toBe(0);
  }, 60_000);

  it("writes the keys it holds as soon as the group is let in, and they stand a restart", async () => {
    const f = await fixture(), ana = await inGroup(f);
    await ana.writeIn(GROUP, sealedWords);
    await arrives(f, "message", 1);
    f.lets(HERE);
    f.supervisor.regroup();
    expect(named(f).map((name) => name.split("/")[0])).toEqual(["sender-key", "message-secret"]);
    await reopen(f);
    await ana.writeIn(GROUP, "depois de reabrir");
    await arrives(f, "message", 2);
    expect(of(f, "message").at(-1)!.text).toBe("depois de reabrir");
  }, 60_000);

  it("takes the keys off the disk when the group is no longer let in, and still opens what comes", async () => {
    const f = await fixture(), ana = await inGroup(f);
    f.lets(HERE);
    await ana.writeIn(GROUP, sealedWords);
    await arrives(f, "message", 1);
    expect(named(f)).not.toEqual([]);
    f.shuts(HERE);
    f.supervisor.regroup();
    expect(named(f)).toEqual([]);
    expect(session(f)).not.toContain(GROUP);
    await ana.writeIn(GROUP, "segue chegando");
    await arrives(f, "message", 2);
  }, 60_000);

  it("asks to be sent again what it cannot open, a group being let in only after a restart", async () => {
    const f = await fixture(), ana = await inGroup(f);
    await ana.writeIn(GROUP, "antes");
    await arrives(f, "message", 1);
    await reopen(f);
    f.lets(HERE);
    f.supervisor.regroup();
    const id = await ana.writeIn(GROUP, "sem a chave");
    await vi.waitFor(() => { expect(f.fake.confirmations).toContainEqual(expect.objectContaining({ id, how: "retry" })); }, WAIT);
    expect(of(f, "message")).toHaveLength(1);
  }, 60_000);

  it("takes them off by itself when nothing tells the connection that the group is out", async () => {
    const f = await fixture({ settleMs: 200 }), ana = await inGroup(f);
    f.lets(HERE);
    await ana.writeIn(GROUP, sealedWords);
    await arrives(f, "message", 1);
    expect(named(f)).not.toEqual([]);
    // As when who answers for it may no longer: no operation, no notice, and nothing written there.
    f.shuts(HERE);
    await vi.waitFor(() => { expect(named(f)).toEqual([]); }, WAIT);
  }, 60_000);
});
