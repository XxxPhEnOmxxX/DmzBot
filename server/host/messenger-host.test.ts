import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { createBlocks } from "../messengers/blocks.ts";
import { openMessengers } from "../messengers/db.ts";
import type { Incoming, Sender } from "../messengers/driver.ts";
import { simulated } from "../messengers/drivers/simulated.ts";
import { createVault } from "../messengers/secrets.ts";
import { createWho } from "../messengers/who.ts";
import { createMessengerHost, type MessengerHostDeps } from "./messenger-host.ts";

afterEach(() => { vi.restoreAllMocks(); });

it("stays shut over a messengers.db it cannot read, says why, leaves it as it is, and lets the server work", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), file = join(dataDir, "messengers.db"), gone: string[] = [];
  writeFileSync(file, "not a database");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [] },
    identity: { people: { byKey: () => null }, messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengers: { judgeWith() {}, botGone: (id: string) => { gone.push(id); return []; } }, serverName: () => "s" },
  } as unknown as MessengerHostDeps);
  expect(String(error.mock.calls[0]![0])).toMatch(/^messengers: not started\. .+/);
  host.start();
  host.turnSettled({ bot: { id: "b" }, threadId: "t", turnId: "x", stoppedByPerson: false, internal: false });
  host.botGone("b", "Bot");
  expect(gone, "a deleted bot still leaves its channels").toEqual(["b"]);
  const json = vi.fn();
  await host.routes({ path: "/api/me/messengers", json, res: {} } as never);
  expect(json).toHaveBeenCalledWith({}, 503, expect.objectContaining({ errorKey: "serverError.messengers.unavailable" }));
  await host.routes({ path: "/api/bots", json, res: {} } as never);
  expect(json).toHaveBeenCalledTimes(1);
  // The service keeps what it could not deliver and calls again; told there is nothing here, it may drop the address.
  const server = createServer((req, res) => { void host.door(req, res, new URL(req.url!, "http://here")).then((taken) => { if (!taken) res.writeHead(404).end(); }); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  for (const [path, method] of [["/hooks/mg_c1", "POST"], ["/hooks/mg_nobody?hub.mode=subscribe", "GET"]] as const) {
    const answer = await fetch(`${at}${path}`, { method, ...(method === "POST" ? { body: "{}" } : {}) });
    expect([answer.status, answer.headers.get("retry-after"), await answer.json()], path).toEqual([503, expect.stringMatching(/^\d+$/), { error: "Try again later" }]);
  }
  for (const path of ["/hooks/mg_", "/hooks/mg_c1/more", "/hooks/ch_c1"]) expect((await fetch(`${at}${path}`, { method: "POST", body: "{}" })).status, path).toBe(404);
  server.closeAllConnections();
  server.close();
  await host.stop();
  expect(readFileSync(file, "utf8")).toBe("not a database");
});

it("closes the connection of a channel that a deleted bot left with nobody", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), channel = { id: "left-alone", kind: "simulated", name: "Office", on: true, owner: null };
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }),
    identity: { org: { transaction: (work: () => unknown) => work() },
      people: { byKey: () => null }, serverName: () => "s", messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [], personOf: () => null, offerCode: () => "none", acceptInvite: () => null }),
      messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengers: { judgeWith() {}, channel: () => channel, channels: () => [channel], linksOf: () => [], linkFor: () => null, botOf: () => null, botGone: () => { channel.on = false; return [channel.id]; } },
    },
  } as unknown as MessengerHostDeps);
  const db = new DatabaseSync(join(dataDir, "messengers.db"), { readOnly: true }), stored = () => Number(db.prepare("SELECT count(*) AS n FROM inbox").get()!.n);
  const writes = () => simulated.service(channel.id).write({ is: "message", conversation: { id: "x", kind: "direct" }, from: { id: "x" }, text: "hi" });
  host.start();
  writes();
  await vi.waitFor(() => { expect(stored()).toBe(1); });
  host.botGone("b", "Bot");
  await new Promise((resolve) => setTimeout(resolve, 50));
  writes();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(stored()).toBe(1);
  db.close();
  await host.stop();
});

it("gives a line the time of its bot's link, or the server's own, also over a messengers.db it cannot read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const readable of [true, false]) {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), times: Record<string, unknown> = { hours: 24, always: "never", plain: null };
    if (!readable) writeFileSync(join(dataDir, "messengers.db"), "not a database");
    const host = createMessengerHost({
      dataDir, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({}),
      identity: { org: { transaction: (work: () => unknown) => work() }, people: { byKey: () => null }, serverName: () => "s", messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [] }),
        messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengers: { judgeWith() {}, channels: () => [], linkFor: (channel: string, bot: string) => (channel === "ch" && bot in times ? { idleHours: times[bot] } : null) } },
    } as unknown as MessengerHostDeps);
    const at = (source: string, bot: string) => host.quiet.idleHours({ source, bot, origin: "contact", ref: "r" } as never);
    expect([at("ch", "hours"), at("ch", "always"), at("ch", "plain"), at("ch", "unlinked"), at("gone", "hours")]).toEqual([24, "never", 168, 168, 168]);
    expect(host.quiet.waits({ source: "ch", ref: "r", origin: "contact" } as never), "what cannot be known keeps the session").toBe(!readable);
    await host.stop();
  }
});

it("holds back the answer to a blocked contact in a conversation they had by an id of the day, and by the phone alone", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), channel = { id: "ch", kind: "simulated", name: "Office", on: true, owner: null, settings: {} }, store = openMessengers(dataDir);
  const who = createWho({ store, spaceOf: () => "one", personOf: () => null }), blocks = createBlocks(store, () => "org/simulated");
  const writes = (from: Sender) => String(store.db.prepare("SELECT contact FROM conversations WHERE id = ?").get(who.conversationOf("ch", { is: "message", id: "m", at: 5, conversation: { id: from.id, kind: "direct" }, from, text: "x" } as Incoming))!.contact);
  const phone = "+5511987654321", ref = (id: string) => store.refOf("one", id);
  writes({ id: "day-1", passing: true, phone });
  blocks.block("ch", writes({ id: "7001", phone, aliases: ["day-1"] }), "admin", "p_admin");
  writes({ id: "day-2", passing: true, phone });
  writes({ id: "8002", phone: "+5511900000009" });
  const refs = ["day-1", "7001", "day-2", "8002"].map(ref);
  store.close();
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }),
    identity: { org: { transaction: (work: () => unknown) => work() }, people: { byKey: () => null }, serverName: () => "s", messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [] }), messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengers: { judgeWith() {}, channel: () => channel, channels: () => [channel] } },
  } as unknown as MessengerHostDeps);
  expect(refs.map((one) => host.ways.barred({ origin: "contact", source: "ch", ref: one } as never))).toEqual(["blocked", "blocked", "blocked", null]);
  await host.stop();
  // A turn may still start while the server stops, and it reads who the conversation is with.
  expect(host.ways.barred({ origin: "contact", source: "ch", ref: refs[0]! } as never)).toBe("blocked");
  host.release();
  expect(() => host.ways.barred({ origin: "contact", source: "ch", ref: refs[0]! } as never)).toThrow();
});

it("holds a \"stop\" as far as the service its connection says it reaches, and not only its kind", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), channel = { id: "ch", kind: "simulated", name: "Office", on: true, owner: null, settings: {} }, store = openMessengers(dataDir);
  createWho({ store, spaceOf: () => "one", personOf: () => null }).conversationOf("ch", { is: "message", id: "m", at: 5, conversation: { id: "7001", kind: "direct" }, from: { id: "7001" }, text: "x" } as Incoming);
  const ref = store.refOf("one", "7001"), declared = simulated.can;
  simulated.can = { ...declared, service: "the-service" };
  store.db.prepare("INSERT INTO stops (scope, ref, at) VALUES ('org/the-service', ?, 5)").run(ref);
  store.close();
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }),
    identity: { org: { transaction: (work: () => unknown) => work() }, people: { byKey: () => null }, serverName: () => "s", messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [] }), messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengers: { judgeWith() {}, channel: () => channel, channels: () => [channel] } },
  } as unknown as MessengerHostDeps);
  try { expect(host.ways.barred({ origin: "contact", source: "ch", ref } as never)).toBe("asked"); }
  finally { simulated.can = declared; await host.stop(); }
});

it("finishes at the start a change of id a stop had cut short, and lets what was held go once answered", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), channel = { id: "ch", kind: "simulated", name: "Office", on: false, owner: null, settings: {} }, store = openMessengers(dataDir);
  const conversation = createWho({ store, spaceOf: () => "one", personOf: () => null }).conversationOf("ch", { is: "message", id: "m", at: 5, conversation: { id: "7001", kind: "direct" }, from: { id: "7001" }, text: "x" } as Incoming);
  store.db.prepare("INSERT INTO outbox (id, conversation, purpose, person, created_at, due_at, sealed) VALUES ('o', ?, 'reply', 'p', 1, 1, ?)").run(conversation, store.seal("outgoing", "o", "{}"));
  const fromRef = store.refOf("one", "7001"), toRef = store.refOf("one", "7002"), had = store.refOf("conversation/ch", "7002");
  store.close();
  const askRename = vi.fn(() => true), declared = simulated.identitySpace;
  simulated.identitySpace = () => "one";
  let answered!: (channel: string, toRef: string) => void;
  const people = { speaks: () => null, askRename, expireRenames: () => [], openRenames: () => [{ channel: "ch", fromRef, to: { id: "7002" }, person: "p" }] };
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }), lines: { list: () => [] }, runs: {},
    identity: { org: { transaction: (work: () => unknown) => work() }, people: { byKey: () => null }, serverName: () => "s", messengerPeople: (deps: { renamed: typeof answered }) => { answered = deps.renamed; return people; }, messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null, all: () => [] }, messengers: { judgeWith() {}, channel: () => channel, channels: () => [channel], onChange: () => () => {} } },
  } as unknown as MessengerHostDeps);
  const after = openMessengers(dataDir);
  try {
    host.start();
    expect(after.db.prepare("SELECT ref FROM conversations").get()!.ref).toBe(had);
    expect(after.db.prepare("SELECT out, why FROM held").all()).toEqual([{ out: "o", why: "confirm" }]);
    expect(askRename).toHaveBeenCalledWith("ch", "7002");
    answered("ch", toRef);
    expect(after.db.prepare("SELECT count(*) AS n FROM held").get()!.n).toBe(0);
  } finally { simulated.identitySpace = declared; after.close(); await host.stop(); }
});

it("says what each kind of messenger cannot show", async () => {
  const host = createMessengerHost({
    dataDir: mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({}),
    identity: { org: { transaction: (work: () => unknown) => work() }, people: { byKey: () => null }, serverName: () => "s", messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengers: { judgeWith() {}, channels: () => [] }, messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [] }) },
  } as unknown as MessengerHostDeps);
  expect(host.ways.routes).toContainEqual({ channel: "simulated", supports: { table: false, card: false, attachment: true } });
  expect([host.ways.cameBy("messenger-forged"), host.ways.cameBy("of-the-web")]).toEqual([null, null]);
  await host.stop();
});

it("makes a link with the address the channel's connection told of", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), channel = { id: "ch", kind: "simulated", name: "Office", on: true, owner: null, settings: {} };
  const store = openMessengers(dataDir);
  createVault(store).addressOf("ch").write("https://chat.test/acme_bot");
  store.close();
  let linkOf!: (code: string) => string | null;
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }),
    identity: { org: { transaction: (work: () => unknown) => work() },
      people: { byKey: () => null }, serverName: () => "s", messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengers: { judgeWith() {}, channel: () => channel, channels: () => [channel] },
      messengerPeople: (deps: { service(of: typeof channel): { link(code: string): string | null } }) => { linkOf = (code) => deps.service(channel).link(code); return {}; },
    },
  } as unknown as MessengerHostDeps);
  const link = vi.spyOn(simulated, "link");
  linkOf("tok");
  expect(link).toHaveBeenCalledWith(expect.objectContaining({ id: "ch", address: "https://chat.test/acme_bot" }), expect.any(String));
  await host.stop();
});

it("puts in the audit that the session of a banned account was deleted, and nothing of what it held", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-messenger-host-")), channel = { id: "banned", kind: "simulated", name: "Office", on: true, owner: null, settings: {} }, recordAudit = vi.fn();
  const store = openMessengers(dataDir);
  createVault(store).sessionOf("banned").commit({ write: [{ name: "creds/5511900000001", value: Buffer.from("SECRET-KEY") }] });
  store.close();
  const host = createMessengerHost({
    dataDir, store: { bot: () => null, bots: [], onChange: () => () => {} }, authority: { register() {} }, personLanguage: () => undefined, inbox: () => ({ over() {}, tellOnce() {} }),
    identity: { org: { transaction: (work: () => unknown) => work() }, recordAudit,
      people: { byKey: () => null }, serverName: () => "s", messengerPeople: () => ({ openRenames: () => [], expireRenames: () => [] }),
      messengerTriggers: { judgeWith() {}, byId: () => null, forChannel: () => [], of: () => [] }, messengerGroups: { judgeWith() {}, standing: () => null, group: () => null }, messengers: { judgeWith() {}, channel: () => channel, channels: () => [channel], linksOf: () => [], linkFor: () => null, botOf: () => null },
    },
  } as unknown as MessengerHostDeps);
  const db = new DatabaseSync(join(dataDir, "messengers.db"), { readOnly: true }), kept = () => Number(db.prepare("SELECT count(*) AS n FROM sessions").get()!.n);
  host.start();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(kept()).toBe(1);
  simulated.service("banned").refuse("banned");
  await vi.waitFor(() => { expect(kept()).toBe(0); });
  expect(recordAudit.mock.calls).toEqual([[{ actor: "system", event: "agents.messenger-banned", details: { channel: "Office", channelId: "banned" } }]]);
  db.close();
  await host.stop();
});
