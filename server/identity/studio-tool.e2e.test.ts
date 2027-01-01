// The tool `studio` on the real server in server mode (2026-12-27-91): what a bot changes for the person who asked, with
// the authority of the screen and no more.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { withOnly } from "../testing/bot-with-everything.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { studioToolBench } from "../testing/studio-tool.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-studio-tool-")), dump = join(folder, "spawn.json");
let server: IdentityServer, owner: string, rui: string, group: string, till: string;
const { call, ok, launched, turnOf, stateOf, release } = studioToolBench(() => server, dump);
const pause = (node: string, paused = true) => ({ op: "pause", node, paused });
const lastChange = () => server.database((db) => ({ ...db.prepare('SELECT "by", via, bot_id, operations, undo FROM org_changes ORDER BY rowid DESC LIMIT 1').get() })) as Record<string, string | null>;
const changes = () => server.database((db) => (db.prepare("SELECT count(*) AS n FROM org_changes").get() as { n: number }).n);

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie(); rui = server.cookieFor([]);
  group = (await ok(owner, "POST", "/api/org/units", { name: "Oficina" })).unit.id;
  await ok(owner, "PUT", `/api/org/units/${group}/people/${(await ok(rui, "GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  till = (await ok(owner, "POST", "/api/bots", { name: "Caixa" })).bot.id;
  await ok(owner, "PUT", `/api/bots/${till}/unit`, { unitId: group });
  await ok(owner, "POST", "/api/mcp/servers", { name: "notas", command: process.execPath, args: ["--version"] });
  await ok(owner, "PATCH", "/api/mcp/servers/notas", { enabled: true });
  await ok(owner, "PUT", "/api/resource-grants/mcp/notas", { scope: "bots", bots: [till], groups: [] });
}, 120_000);
afterEach(release, 60_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

it("finds, pauses and takes back, leaving what the screen leaves but for the way it came", async () => {
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(`bot:${till}`)] });
  const { via: _screen, bot_id: _none, ...byScreen } = lastChange();
  await ok(owner, "POST", "/api/studio/apply", { operations: [pause(`bot:${till}`, false)] });

  const turn = await turnOf(owner, "stop the till"), { status, body } = await turn.look("caixa");
  expect(status, JSON.stringify(body)).toBe(200);
  expect(body.nodes).toMatchObject([{ id: `bot:${till}`, kind: "bot", in: [{ id: `unit:${group}`, name: "Oficina" }], can: expect.arrayContaining([{ op: "pause", tool: "studio" }]) }]);
  expect((await turn.change(pause("Caixa"))).body).toMatchObject({ code: "which", candidates: [{ id: `bot:${till}` }] });

  const done = await turn.change(pause(`bot:${till}`), "7");
  expect(done, JSON.stringify(done.body)).toMatchObject({ status: 201, body: { applied: true, undoable: true } });
  const { via, bot_id, ...byBot } = lastChange(), before = changes();
  expect([via, bot_id, await stateOf(owner, `bot:${till}`)]).toEqual(["bot", turn.botId, "paused"]);
  expect(byBot).toEqual(byScreen);
  expect((await turn.change(pause(`bot:${till}`), "7")).body).toEqual(done.body);
  expect(changes()).toBe(before);

  const { requestId } = done.body;
  expect(await turn.card(requestId)).toMatchObject({ autoApplied: true, studioRequest: { botId: turn.botId, undoable: true } });
  await ok(owner, "POST", `/api/threads/${turn.threadId}/undo`, { requestId });
  expect(await stateOf(owner, `bot:${till}`)).toBeUndefined();
  expect((await turn.card(requestId)).undone).toBe(true);

  // Undone from the history, away from the conversation, the card says so too.
  const again = (await turn.change(pause(`bot:${till}`), "8")).body;
  expect((await turn.card(again.requestId)).undone).toBeUndefined();
  const [row] = (await ok(owner, "GET", "/api/studio/changes")).rows;
  await ok(owner, "POST", `/api/studio/changes/${row.id}/undo`, {});
  await expect.poll(async () => (await turn.card(again.requestId)).undone).toBe(true);
}, 90_000);

it("says on the groups card too that the history took the change back", async () => {
  const turn = await turnOf(owner, "a group for the yard");
  const made = await turn.internal("POST", "team-setup-requests", { plan: { reason: "Asked", org: [{ op: "create_group", name: "Pátio" }] } });
  expect(made, JSON.stringify(made.body)).toMatchObject({ status: 201, body: { applied: true } });
  expect((await turn.card(made.body.requestId)).undone).toBeUndefined();
  const [row] = (await ok(owner, "GET", "/api/studio/changes")).rows;
  await ok(owner, "POST", `/api/studio/changes/${row.id}/undo`, {});
  await expect.poll(async () => (await turn.card(made.body.requestId)).undone).toBe(true);
}, 90_000);

it("blocks at once, and asks on a card for what gives back and what would stop the bot itself", async () => {
  const turn = await turnOf(owner, "no notes for the till"), servers = async () => (await ok(owner, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === till).mcpServers;
  const block = (blocked: boolean) => turn.change({ op: "set_bot_servers", bot: till, server: "notas", blocked });
  expect((await block(true)).status).toBe(201);
  expect(await servers()).not.toContain("notas");
  const answer = (requestId: string, behavior: string) => ok(owner, "POST", `/api/threads/${turn.threadId}/respond`, { requestId, behavior });
  const asked = await block(false);
  expect(asked, JSON.stringify(asked.body)).toMatchObject({ status: 201, body: { applied: false, state: "pending" } });
  expect(await servers()).not.toContain("notas");
  // The map shows the same card to who asked, and to nobody else; its yes is the card's own answer.
  const waiting = async (cookie = owner) => (await ok(cookie, "GET", "/api/studio/asks")).asks as { requestId: string }[];
  expect(await waiting()).toMatchObject([{ threadId: turn.threadId, requestId: asked.body.requestId, nodes: [`bot:${till}`], preview: { confirm: true } }]);
  expect(await waiting(rui)).toEqual([]);
  expect(await answer(asked.body.requestId, "allow")).toMatchObject({ outcome: "allowed-once" });
  expect(await waiting()).toEqual([]);
  expect(await servers() ?? ["notas"]).toContain("notas");
  expect(await turn.card(asked.body.requestId)).toMatchObject({ answered: "allow", studioRequest: { result: { state: "applied" } } });
  const own = await turn.change(pause(`bot:${turn.botId}`));
  expect(own).toMatchObject({ status: 201, body: { state: "pending" } });
  expect(await answer(own.body.requestId, "deny")).toMatchObject({ outcome: "rejected" });
  expect(await stateOf(owner, `bot:${turn.botId}`)).toBeUndefined();
}, 90_000);

it("does for each person what the screen does, and tells them no more", async () => {
  const hidden = (await ok(owner, "POST", "/api/bots", { name: "Reservado", visibility: { people: [] } })).bot.id as string;
  const turn = await turnOf(rui, "rest the shop"), before = changes();
  for (const node of [`bot:${till}`]) expect([(await turn.change(pause(node))).status, (await call(rui, "POST", "/api/studio/apply", { operations: [pause(node)] })).status]).toEqual([403, 403]);
  expect(await turn.change(pause(`bot:${hidden}`))).toEqual(await turn.change(pause("bot:nowhere")));
  expect(JSON.stringify([await turn.look(), await turn.look("reservado"), await turn.look(hidden)])).not.toMatch(/Reservado/);
  expect(changes()).toBe(before);
  expect((await turn.change(pause(`unit:${group}`), "9")).status).toBe(201);
  expect(await stateOf(owner, `unit:${group}`)).toBe("paused");
  // An engine that starts again counts its calls from the beginning: the same number is no repetition of another call.
  expect((await turn.change(pause(`unit:${group}`, false), "9")).status).toBe(201);
  expect(await stateOf(owner, `unit:${group}`)).toBeUndefined();
}, 90_000);

it("asks of the bot's owner too: who manages bots alone lends no pause to an administrator", async () => {
  const keeper = server.cookieFor(["bots.create", "bots.manage"]), theirs = (await ok(keeper, "POST", "/api/bots", withOnly({ name: "Do gerente" }, "setup"))).bot.id as string;
  await ok(owner, "PATCH", `/api/bots/${theirs}`, { visibility: "everyone" });
  expect((await (await turnOf(keeper, "mine to stop")).change(pause(`bot:${till}`))).status).toBe(403);
  const refused = await (await turnOf(owner, "stop it from here", theirs)).change(pause(`bot:${till}`));
  expect(refused, JSON.stringify(refused.body)).toMatchObject({ status: 403, body: { code: "denied" } });
  expect(await stateOf(owner, `bot:${till}`)).toBeUndefined();
  // Giving a server back takes managing connections, of the bot's owner as of who asks: no card is even opened.
  const block = (blocked: boolean) => ({ op: "set_bot_servers", bot: till, server: "notas", blocked });
  await ok(owner, "POST", "/api/studio/apply", { operations: [block(true)] });
  const given = await (await turnOf(owner, "give the notes back from here", theirs)).change(block(false));
  expect(given, JSON.stringify(given.body)).toMatchObject({ status: 403, body: { code: "denied" } });
}, 90_000);

it("shows the map the cards of mcp_server that give access, to who could say yes to them there", async () => {
  const waiting = async (cookie = owner) => (await ok(cookie, "GET", "/api/studio/asks")).asks as { threadId: string; requestId: string }[];
  const asked = async (turn: Awaited<ReturnType<typeof turnOf>> & { cookie: string }, body: object) => {
    const answer = await turn.internal("POST", "mcp-servers", body);
    expect(answer.status, JSON.stringify(answer.body)).toBe(202);
    const { messages } = await ok(turn.cookie, "GET", `/api/threads/${turn.threadId}/messages`);
    return (messages as { card?: any }[]).filter((one) => one.card?.mcpRequest).at(-1)!.card.requestId as string;
  };
  const person = async (cookie: string, marker: string) => ({ ...(await turnOf(cookie, marker)), cookie });
  const release = { action: "release", name: "notas", bots: ["group:Oficina"] };

  // Who reads the conversation and may no longer manage connections gets nothing; who may, and does not read it, neither.
  const keeper = server.cookieFor(["connectors.manage", "bots.trust"]), theirs = await person(keeper, "give the shop the notes");
  const kept = await asked(theirs, release);
  expect([await waiting(keeper), await waiting()]).toMatchObject([[{ requestId: kept }], []]);
  server.database((db) => db.prepare("DELETE FROM profile_permissions WHERE profile_id = ? AND permission = 'connectors.manage'").run(server.profileOf(keeper)));
  expect(await waiting(keeper)).toEqual([]);

  const turn = await person(owner, "give the whole shop the notes");
  const requestId = await asked(turn, release);
  expect(await waiting()).toMatchObject([{ threadId: turn.threadId, requestId, reason: "", nodes: [`unit:${group}`], preview: { confirm: true, lines: expect.arrayContaining([expect.stringContaining("Oficina")]), gains: [] } }]);
  await ok(owner, "POST", `/api/threads/${turn.threadId}/respond`, { requestId, behavior: "allow" });
  expect(await waiting()).toEqual([]);

  const other = (await ok(owner, "POST", "/api/bots", { name: "Balcão" })).bot.id as string;
  const open = await asked(turn, { action: "release_address", address: "http://10.1.2.3:9443" });
  const stale = await asked(turn, { action: "release", name: "notas", bots: ["Balcão"] });
  expect(await waiting()).toMatchObject([
    { requestId: open, nodes: [], preview: { confirm: true, lines: expect.arrayContaining([expect.stringContaining("10.1.2.3")]) } },
    { requestId: stale, nodes: [`bot:${other}`], preview: { confirm: true, gains: [{ family: "mcp", text: expect.stringContaining("Balcão") }] } },
  ]);
  // A server that reaches elsewhere is not what the card asked for: the yes would apply nothing, and the map shows no preview.
  await ok(owner, "PUT", "/api/mcp/servers/notas", { command: process.execPath, args: ["--help"] });
  expect((await waiting())[1]).toMatchObject({ requestId: stale, nodes: [], preview: null });
  await ok(owner, "POST", `/api/threads/${turn.threadId}/respond`, { requestId: open, behavior: "deny" });
  await ok(owner, "POST", `/api/threads/${turn.threadId}/respond`, { requestId: stale, behavior: "deny" });
  expect(await waiting()).toEqual([]);
}, 120_000);

it("keeps a card off the map of who reads the room and would be refused its yes", async () => {
  const waiting = async (cookie: string) => (await ok(cookie, "GET", "/api/studio/asks")).asks as { requestId: string }[];
  const shared = (await ok(owner, "POST", "/api/bots", { name: "Partilhado" })).bot.id as string;
  await ok(owner, "PATCH", `/api/bots/${shared}`, { visibility: "everyone" });
  // A new bot has nothing connected: the tool that asks for a release is connected to it as the Studio would.
  const connect = [{ op: "connect_bot", bot: shared, items: ["setup"], opens: true }];
  await ok(owner, "POST", "/api/studio/apply", { operations: connect, mark: (await ok(owner, "POST", "/api/studio/preview", { operations: connect })).mark });
  const room = (await ok(owner, "POST", "/api/groups", { name: "Sala", memberIds: [shared] })).group as { id: string; threadId: string };
  const reader = server.cookieFor(["connectors.manage"]);
  rmSync(dump, { force: true });
  await ok(owner, "POST", `/api/groups/${room.id}/messages`, { text: "notes to the shop, in the room", threadId: room.threadId, sendId: randomUUID() });
  const turn = await launched("notes to the shop, in the room");
  const answer = await turn.internal("POST", "mcp-servers", { action: "release", name: "notas", bots: ["Partilhado"] });
  expect(answer.status, JSON.stringify(answer.body)).toBe(202);
  const [asked] = await waiting(owner);
  expect(await waiting(reader)).toEqual([]);
  expect((await call(reader, "POST", `/api/threads/${room.threadId}/respond`, { requestId: asked!.requestId, behavior: "allow" })).status).toBe(403);
  await ok(owner, "POST", `/api/threads/${room.threadId}/respond`, { requestId: asked!.requestId, behavior: "deny" });
}, 90_000);

it("is listed to a person's main bot alone, and answers nothing to a bot that had it left out", async () => {
  const main = await turnOf(owner, "what is there"), other = await turnOf(owner, "and you", till);
  expect([main.env.DMZ_STUDIO, other.env.DMZ_STUDIO]).toEqual(["1", undefined]);
  await ok(owner, "PATCH", `/api/bots/${main.botId}`, { toolScope: { deny: ["mcp:agents:studio"] } });
  try {
    const before = changes(), refused = { status: 403, body: { code: "bot_limit", errorParams: { tool: "studio" } } };
    expect(await main.look()).toMatchObject(refused);
    expect(await main.change(pause(`bot:${till}`))).toMatchObject(refused);
    expect(changes()).toBe(before);
  } finally { await ok(owner, "PATCH", `/api/bots/${main.botId}`, { toolScope: null }); }
}, 90_000);

it("keeps who the group or their role still lets in, says which and writes nothing", async () => {
  const desk = (await ok(owner, "POST", "/api/bots", { name: "Balcão" })).bot.id as string;
  await ok(owner, "PUT", `/api/bots/${desk}/unit`, { unitId: group });
  const who = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person as { id: string };
  const [member, manager, lead] = [await who(server.cookieFor([])), await who(server.cookieFor(["bots.manage"])), await who(rui)];
  await ok(owner, "PUT", `/api/org/units/${group}/people/${member.id}`, { role: "member" });
  await ok(owner, "PUT", `/api/bots/${desk}/access`, { everyone: "none", people: { [personKeyOf(manager.id)]: "chat" } });
  const sharing = async () => (await ok(owner, "GET", "/api/bots")).bots.find((one: { id: string }) => one.id === desk).access;
  const turn = await turnOf(owner, "take them off the desk"), [kept, before] = [await sharing(), changes()];
  // Test people have no name of their own: the server says the one it gives them, the same in both places.
  for (const [person, left] of [
    [member, /(.+) would still have access to Balcão: it comes from the group Oficina\./],
    [lead, /(.+) would still be able to configure Balcão: \1 is responsible for the group Oficina\./],
    [manager, /(.+) would still be able to configure Balcão: \1 manages the bots\./],
  ] as const) {
    const { status, body } = await turn.change({ op: "set_bot_audience", bot: desk, people: [{ id: personKeyOf(person.id), level: "none" }] });
    expect([status, body.code], JSON.stringify(body)).toEqual([409, "still"]);
    expect(body.error).toMatch(left);
    console.log(body.error);
  }
  expect([await sharing(), changes()]).toEqual([kept, before]);
}, 90_000);

it("tells the bot that it only takes access away, and who may not change bots only that it may not", async () => {
  const desk = (await ok(owner, "POST", "/api/bots", { name: "Portaria" })).bot.id as string;
  const one = (await ok(server.cookieFor([]), "GET", "/api/identity/me")).person.id as string;
  const give = { op: "set_bot_audience", bot: desk, people: [{ id: personKeyOf(one), level: "chat" }] };
  // Rui sees the bot and may not change who uses it.
  const seer = (await ok(rui, "GET", "/api/identity/me")).person.id as string;
  await ok(owner, "PUT", `/api/bots/${desk}/access`, { everyone: "none", people: { [personKeyOf(seer)]: "chat" } });
  const sharing = async () => (await ok(owner, "GET", "/api/bots")).bots.find((bot: { id: string }) => bot.id === desk).access;
  const admin = await turnOf(owner, "let them use the front desk"), [kept, before] = [await sharing(), changes()];
  expect(await admin.change(give)).toMatchObject({ status: 409, body: { error: "Not done: A bot can only take access away. To give it, use the bot's page in the Studio." } });
  const other = await (await turnOf(rui, "open the front desk to them")).change(give);
  expect(other.status, JSON.stringify(other.body)).toBe(403);
  expect(other.body.error).toBe("Not done: the person you act for may not do this, or the owner of this bot may not.");
  expect([await sharing(), changes()]).toEqual([kept, before]);
}, 90_000);
