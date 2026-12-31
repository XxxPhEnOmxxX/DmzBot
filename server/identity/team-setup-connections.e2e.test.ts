// "Set up a team" and the MCP servers of an existing bot: turning one on takes managing connections, as on the bot's page.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Seen = Record<string, any>;
const FAKE_MCP = fileURLToPath(new URL("../testing/fake-mcp-server.ts", import.meta.url));
const model = { instanceId: "claude", model: "claude-sonnet-5-5" };

let server: IdentityServer, owner: string, approver: string, lead: string;
let clerk: { id: string; threadId: string };
let room: { id: string; threadId: string };

const ok = async (cookie: string | undefined, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Seen> => {
  const { status, body: answer } = await server.answer(method, path, cookie, headers, body);
  expect(status, `${method} ${path} ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
};
const serversOf = async (id: string) => ((await ok(owner, "GET", "/api/bots")).bots as Seen[]).find((bot) => bot.id === id)!.mcpServers as string[] | undefined;
const dumped = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Seen;

/** A turn of the lead in the room, asked by `who`, and the capability it was handed. */
async function leadTurn(who: string): Promise<string> {
  // The engine of the fixture never ends a turn of its own, and a second one would wait behind it.
  await server.answer("POST", `/api/groups/${room.id}/interrupt`, owner, {}, { threadId: room.threadId });
  const before = (() => { try { return dumped().pid as number; } catch { return 0; } })();
  await ok(who, "POST", `/api/groups/${room.id}/messages`, { text: "ajuste a equipe", threadId: room.threadId, sendId: randomUUID() });
  let bearer = "";
  await vi.waitFor(() => {
    const dump = dumped();
    expect(dump.pid).not.toBe(before);
    bearer = dump.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN as string;
  }, { timeout: 30_000, interval: 100 });
  return bearer;
}
const submit = (bearer: string, mcpServers: string[]) => server.answer("POST", "/api/internal/team-setup-requests", undefined, { authorization: `Bearer ${bearer}` },
  { fromBotId: lead, fromThreadId: room.threadId, plan: { reason: "Ligar o estoque", operations: [{ action: "update", botId: clerk.id, fields: { mcpServers } }] } });
const plan = async (bearer: string, mcpServers: string[]) => {
  const { status, body } = await submit(bearer, mcpServers);
  expect(status, JSON.stringify(body)).toBeLessThan(300);
  return body as Seen;
};
/** A refused plan: nothing written, and the words are the page's. */
async function refused(who: string, mcpServers: string[]) {
  const before = await serversOf(clerk.id);
  const { status, body } = await submit(await leadTurn(who), mcpServers);
  expect(status, JSON.stringify(body)).toBe(403);
  expect(body.error).toContain("permission to manage connections");
  expect(await serversOf(clerk.id)).toEqual(before);
}
const respond = (who: string, requestId: string) => server.answer("POST", `/api/threads/${room.threadId}/respond`, who, {}, { requestId, behavior: "allow" });
const undo = (who: string, requestId: string) => server.answer("POST", `/api/threads/${room.threadId}/undo`, who, {}, { requestId });
const manageNoMore = (who: string) => server.database((db) => db.prepare("DELETE FROM profile_permissions WHERE profile_id = ? AND permission = 'connectors.manage'").run(server.profileOf(who)));
/** The newest line of the History this person reads. */
const lastChange = async (who: string) => ((await ok(who, "GET", "/api/studio/changes")).rows as Seen[])[0]!;
const takeBack = (who: string, id: string) => server.answer("POST", `/api/studio/changes/${id}/undo`, who, {}, {});
/** As the screen does: the preview's yes, then the undo. */
async function takeBackWithYes(who: string, id: string) {
  const preview = await server.answer("POST", `/api/studio/changes/${id}/preview`, who, {}, {});
  if (preview.status >= 300) return preview;
  return server.answer("POST", `/api/studio/changes/${id}/undo`, who, {}, { mark: preview.body.mark });
}
/** The MCP servers a real turn of the clerk starts. */
async function clerkStarts(): Promise<string[]> {
  // The lead goes on after a setup, so the clerk's turn is told apart by its own words.
  const marker = `estoque-${randomUUID()}`;
  await ok(owner, "POST", `/api/bots/${clerk.id}/messages`, { text: marker, threadId: clerk.threadId, sendId: randomUUID() });
  let names: string[] = [];
  await vi.waitFor(() => {
    const dump = dumped();
    expect(JSON.stringify(dump.prompt)).toContain(marker);
    names = Object.keys(dump.mcpConfig.mcpServers as object);
  }, { timeout: 30_000, interval: 100 });
  await ok(owner, "POST", `/api/bots/${clerk.id}/interrupt`, { threadId: clerk.threadId });
  return names;
}

async function start(leadLevel: "ask" | "full", shown?: { only: () => string }) {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  approver = server.cookieFor(["bots.manage", "bots.trust"]);
  server.database((db) => db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()));
  for (const name of ["liberado", "nao-liberado"]) {
    await ok(owner, "POST", "/api/mcp/servers", { name, command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP] });
    await ok(owner, "PATCH", `/api/mcp/servers/${name}`, { enabled: true });
  }
  const make = async (name: string) => (await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone", modelSelection: model }, "setup", "web"))).bot as { id: string; threadId: string };
  lead = (await make("Comprador")).id;
  clerk = await make("Cotador");
  const unit = (await ok(owner, "POST", "/api/org/units", { name: "Compras" })).unit.id as string;
  const person = (await ok(server.cookieFor([]), "GET", "/api/identity/me")).person as { id: string };
  await ok(owner, "PUT", `/api/org/units/${unit}/people/${person.id}`, { role: "responsible" });
  for (const id of [lead, clerk.id]) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
  await ok(owner, "PUT", `/api/org/units/${unit}/coordinator`, { botId: lead });
  await ok(owner, "PUT", "/api/resource-grants/mcp/liberado", { scope: "bots", bots: [clerk.id] });
  await ok(owner, "PATCH", `/api/bots/${clerk.id}`, { mcpServers: [] });
  if (leadLevel === "full") await ok(owner, "PATCH", `/api/bots/${lead}`, { approvalMode: "full" });
  // A coordinator changes a bot shown to other people than its own on the card alone (peer-roster.ts setupChangeCovered).
  if (shown) {
    const email = ((await ok(shown.only(), "GET", "/api/identity/me")).person as { email: string }).email;
    const key = ((await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    await ok(owner, "PUT", `/api/bots/${lead}/access`, { everyone: "none", people: { [key]: "edit" } });
  }
  room = (await ok(owner, "POST", "/api/groups", { name: "Cotações", memberIds: [lead] })).group;
}

describe("a team setup that applies with no card", () => {
  beforeAll(() => start("ask"), 180_000);
  afterAll(async () => { await server?.stop(); });

  it("is refused, at Ask, to who may not turn a server on by the bot's page", async () => {
    const page = await server.answer("PATCH", `/api/bots/${clerk.id}`, approver, {}, { mcpServers: ["liberado"] });
    expect(page.status, JSON.stringify(page.body)).toBe(403);
    await refused(approver, ["liberado"]);
  }, 120_000);

  // The internal route already asks bots.manage of whoever asked, before the plan is read.
  it("is refused to who holds neither permission", async () => {
    const { status, body } = await submit(await leadTurn(server.cookieFor([])), ["liberado"]);
    expect(status, JSON.stringify(body)).toBe(403);
    expect(body.error).toContain("bots.manage");
    expect(await serversOf(clerk.id)).toEqual([]);
  }, 120_000);

  it("keeps a server that was not released to the bot out of its list, and a turn starts only the released one", async () => {
    const card = await plan(await leadTurn(owner), ["liberado", "nao-liberado"]);
    expect(card.state).toBe("applied");
    // Others read the room, and not all of them may read the clerk's servers: the bot is told, and no name.
    expect(card.notReleased).toEqual([{ botId: clerk.id }]);
    expect(JSON.stringify(card)).not.toContain("nao-liberado");
    expect(await serversOf(clerk.id)).toEqual(["liberado"]);
    const started = await clerkStarts();
    expect(started).toContain("liberado");
    expect(started).not.toContain("nao-liberado");
  }, 120_000);

  it("is undone, when it narrowed, only by who manages connections", async () => {
    const card = await plan(await leadTurn(approver), []);
    expect(await serversOf(clerk.id)).toEqual([]);
    const back = await undo(approver, card.requestId);
    expect(back.status, JSON.stringify(back.body)).toBe(403);
    expect(back.body.errorKey).toBe("serverError.bot.connectionsClosed");
    expect(await serversOf(clerk.id)).toEqual([]);
    expect((await undo(owner, card.requestId)).status).toBe(200);
    expect(await serversOf(clerk.id)).toEqual(["liberado"]);
  }, 120_000);
});

describe("a team setup in the History", () => {
  beforeAll(() => start("ask"), 180_000);
  afterAll(async () => { await server?.stop(); });

  it("gives a server back only to who manages connections, even who has just taken it away", async () => {
    await plan(await leadTurn(owner), ["liberado"]);
    await plan(await leadTurn(approver), []);
    const change = await lastChange(approver);
    expect(change.lines.join(" ")).toContain("Cotador");
    // The line is its author's alone.
    expect(((await ok(owner, "GET", "/api/studio/changes")).rows as Seen[]).map((row) => row.id)).not.toContain(change.id);
    const refusedBack = await takeBack(approver, change.id);
    expect(refusedBack.status, JSON.stringify(refusedBack.body)).toBe(403);
    // Refused before any yes is asked for.
    expect((await server.answer("POST", `/api/studio/changes/${change.id}/preview`, approver, {}, {})).status).toBe(403);
    expect(await serversOf(clerk.id)).toEqual([]);
    const back = await takeBackWithYes(owner, change.id);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await serversOf(clerk.id)).toEqual(["liberado"]);
  }, 120_000);

  it("lets who turned a server on take it back at once, though they no longer manage connections", async () => {
    await ok(owner, "PATCH", `/api/bots/${clerk.id}`, { mcpServers: [] });
    const maker = server.cookieFor(["bots.manage", "bots.trust", "connectors.manage"]);
    await plan(await leadTurn(maker), ["liberado"]);
    const change = await lastChange(maker);
    manageNoMore(maker);
    const off = await takeBack(maker, change.id);
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(await serversOf(clerk.id)).toEqual([]);
  }, 120_000);
});

describe("answering the card of a team setup", () => {
  let asker: string;
  beforeAll(async () => {
    await start("ask", { only: () => (asker = server.cookieFor(["bots.manage", "bots.trust", "connectors.manage", "rooms.create"])) });
  }, 180_000);
  afterAll(async () => { await server?.stop(); });

  it("is refused to who has stopped managing connections since asking, and the card stays", async () => {
    const card = await plan(await leadTurn(asker), ["liberado"]);
    expect(card.state).toBe("pending");
    manageNoMore(asker);
    const answer = await respond(asker, card.requestId as string);
    expect(answer.status, JSON.stringify(answer.body)).toBe(403);
    expect(answer.body.errorKey).toBe("serverError.bot.connectionsClosed");
    expect(await serversOf(clerk.id)).toEqual([]);
    const again = await respond(owner, card.requestId as string);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(await serversOf(clerk.id)).toEqual(["liberado"]);
    // The line is of who said yes.
    expect((await lastChange(owner))?.lines.join(" ")).toContain("Cotador");
  }, 120_000);
});

describe("a team setup from a conversation at full access", () => {
  beforeAll(() => start("full"), 180_000);
  afterAll(async () => { await server?.stop(); });

  it("is refused to who may not manage connections", async () => {
    await refused(approver, ["liberado"]);
  }, 120_000);
});
