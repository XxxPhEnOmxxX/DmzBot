// The card of a change to a bot, in a room several people read: who edits the bot reads the texts it changes, everybody
// else its title, its reason and which fields changed, by every way out and in what was written before.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { handleToolCall } from "../../scripts/mcp-server.ts";
import { startIdentityServer, type EventStreamReader, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Seen = Record<string, any>;
const MARKS = ["MARCA-ANTIGA", "MARCA-NOVA", "marca-pasta", "marca-estoque"];
const model = { instanceId: "claude", model: "claude-sonnet-5-5" };

let server: IdentityServer, folder: string, owner: string, ana: string, editor: string, auditor: string, token: string;
let lead: string, clerk: string, room: { id: string; threadId: string };
let streams: { ana: EventStreamReader; owner: EventStreamReader };
/** The three cards by their request: the bot on itself, on another bot, and a plan for the team. */
const cards = {} as Record<"own" | "other" | "team", string>;

const ok = async (cookie: string | undefined, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Seen> => {
  const { status, body: answer } = await server.answer(method, path, cookie, headers, body);
  expect(status, `${method} ${path} ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
};
const clean = (seen: unknown, where: string) => { for (const mark of MARKS) expect(JSON.stringify(seen), where).not.toContain(mark); };
const messages = `/api/threads/`;
const cardIn = (seen: Seen, request: string): Seen => (seen.messages as Seen[]).find(({ card }) => card?.requestId === request)!.card;
const page = (who: string) => ok(who, "GET", `${messages}${room.threadId}/messages`);
/** An answer as it is written, for files too. */
const text = (who: string, path: string) => new Promise<string>((resolve, reject) => {
  get({ host: "127.0.0.1", port: server.port(), path, headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", cookie: who } }, (res) => {
    let read = "";
    res.setEncoding("utf8").on("data", (chunk) => (read += chunk)).on("end", () => (res.statusCode === 200 ? resolve(read) : reject(new Error(`${path}: ${res.statusCode} ${read}`))));
  }).on("error", reject);
});

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  folder = mkdtempSync(join(tmpdir(), "marca-pasta-"));
  mkdirSync(join(folder, "work"));
  owner = server.ownerCookie();
  ana = server.cookieFor(["tokens.create"]);
  editor = server.cookieFor([]);
  auditor = server.cookieFor(["audit.view"]);
  const me = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person as { id: string; email: string };
  const edits = await me(editor);
  const key = ((await ok(owner, "GET", "/api/team/people")).people as { key: string; email: string }[]).find(({ email }) => email === edits.email)!.key;
  await ok(owner, "POST", "/api/mcp/servers", { name: "marca-estoque", command: process.execPath, args: ["--version"] });
  const make = async (name: string) => {
    const { id } = (await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone", modelSelection: model }, "setup", "web"))).bot as { id: string };
    await ok(owner, "PATCH", `/api/bots/${id}`, { soul: `MARCA-ANTIGA de ${name}.`, cwd: join(folder, "work"), title: name });
    return id;
  };
  [lead, clerk] = [await make("Comprador"), await make("Cotador")];
  const unit = (await ok(owner, "POST", "/api/org/units", { name: "Compras" })).unit.id as string;
  // Somebody has to answer for a group that holds bots; this one takes no part in what follows.
  await ok(owner, "PUT", `/api/org/units/${unit}/people/${(await me(server.cookieFor([]))).id}`, { role: "responsible" });
  for (const id of [lead, clerk]) await ok(owner, "PUT", `/api/bots/${id}/unit`, { unitId: unit });
  await ok(owner, "PUT", `/api/org/units/${unit}/coordinator`, { botId: lead });
  await ok(owner, "PUT", `/api/bots/${lead}/access`, { everyone: "chat", people: { [key]: "edit" } });
  await ok(owner, "PUT", `/api/bots/${clerk}/access`, { everyone: "chat", people: {} });
  room = (await ok(owner, "POST", "/api/groups", { name: "Cotações", memberIds: [lead] })).group;
  server.database((db) => db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()));
  token = (await ok(ana, "POST", "/api/identity/me/tokens", { name: "script", days: 30, permissions: [] })).token;

  streams = { ana: server.stream(ana), owner: server.stream(owner) };
  await Promise.all(Object.values(streams).map((one) => one.waitFor(({ event }) => event === "hello")));
  await ok(owner, "POST", `/api/groups/${room.id}/messages`, { text: "ajuste a equipe", threadId: room.threadId, sendId: randomUUID() });
  let bearer = "";
  await vi.waitFor(() => {
    bearer = /DMZ_COMMS_TOKEN[\\":]+([\w.-]+)/u.exec(JSON.stringify(JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig.mcpServers.agents))![1]!;
  }, { timeout: 30_000, interval: 100 });
  const asks = (path: string, body: object) => ok(undefined, "POST", `/api/internal/${path}`, { fromBotId: lead, fromThreadId: room.threadId, ...body }, { authorization: `Bearer ${bearer}` });
  cards.own = (await asks("profile-requests", { changes: { soul: "MARCA-NOVA do comprador.", cwd: folder, title: "Compras" }, reason: "Pedido do dono" })).requestId;
  cards.other = (await asks("profile-requests", { forBotId: clerk, changes: { soul: "MARCA-NOVA do cotador." }, reason: "Pedido do dono" })).requestId;
  cards.team = (await asks("team-setup-requests", { plan: { reason: "Mais gente", operations: [
    { action: "update", botId: clerk, fields: { soul: "MARCA-NOVA outra vez.", title: "Cotações", mcpServers: ["marca-estoque"] } },
    { action: "create", key: "novo", fields: { name: "Conferente", title: "Conferência", soul: "MARCA-NOVA do conferente.", modelSelection: model } }] } })).requestId;
  for (const id of Object.values(cards)) expect(id).toBeTruthy();
}, 180_000);
afterAll(async () => { await server?.stop(); if (folder) rmSync(folder, { recursive: true, force: true }); });

describe("the card of a change to a bot, read in a room", () => {
  it("shows its texts to who edits the bot", async () => {
    const seen = await page(owner);
    for (const [name, id] of Object.entries(cards)) expect(JSON.stringify(cardIn(seen, id)), name).toContain("MARCA-NOVA");
    for (const id of [cards.own, cards.other]) expect(JSON.stringify(cardIn(seen, id))).toContain("MARCA-ANTIGA");
    expect(JSON.stringify(cardIn(await page(editor), cards.own)), "an editor of the bot").toContain("MARCA-ANTIGA de Comprador");
  });

  it("tells everybody else what it was for and which fields changed, and no text or folder", async () => {
    const seen = await page(ana);
    clean(seen, "the page");
    expect(cardIn(seen, cards.own)).toMatchObject({ title: expect.stringContaining("Comprador"), subtitle: expect.stringMatching(/Pedido do dono[\s\S]*instructions[\s\S]*folder/iu) });
    expect(Object.keys(cardIn(seen, cards.own).profileRequest.changes).sort()).toEqual(["cwd", "soul", "title"]);
    expect(cardIn(seen, cards.team).subtitle).toMatch(/Mais gente[\s\S]*Cotador[\s\S]*Conferente/u);
  });

  it("is cut bot by bot: who edits only the one that asked does not read another's", async () => {
    const seen = await page(editor);
    clean(cardIn(seen, cards.other), "another bot's card");
    expect(JSON.stringify(cardIn(seen, cards.team))).not.toContain("Cotador.");
  });

  it("goes by no other way out", async () => {
    for (const one of Object.values(streams)) await one.waitFor(({ data }) => JSON.stringify(data).includes(cards.other));
    expect(JSON.stringify(streams.owner.events)).toContain("MARCA-ANTIGA");
    clean(streams.ana.events, "live");
    const bearer = { authorization: `Bearer ${token}` };
    clean(await handleToolCall("get_channel_messages", { channel_id: room.id }, (path) => ok(undefined, "GET", path, undefined, bearer)), "our MCP server");
    for (const path of ["/api/bots", "/api/groups", "/api/search?q=MARCA", "/api/inbox"]) {
      const { status, body } = await server.answer("GET", path, ana);
      if (path === "/api/bots" || path.startsWith("/api/search")) expect(status, path).toBe(200);
      clean(body, path);
    }
    const exported = `${messages}${room.threadId}/export`;
    expect(await text(owner, `${exported}?format=json`)).toContain("MARCA-ANTIGA");
    for (const format of ["json", "markdown"]) {
      const file = await text(ana, `${exported}?format=${format}`);
      expect(file).toContain("Comprador");
      clean(file, `exported as ${format}`);
    }
  });

  it("is not whole in the records of who only audits", async () => {
    expect(await text(owner, "/api/decisions")).toContain("MARCA-ANTIGA");
    for (const path of ["/api/decisions", "/api/decisions.csv", "/api/admin-activity?what=decisions", "/api/admin-activity.csv?what=decisions"]) {
      const read = await text(auditor, path);
      expect(read, path).toContain("Pedido do dono");
      clean(read, path);
    }
  });

  it("is undone only by who reads it whole, and the plan's own card is cut live too", async () => {
    const undo = (who: string, requestId: string) => server.answer("POST", `${messages}${room.threadId}/undo`, who, {}, { requestId });
    for (const who of [ana, editor]) for (const id of [cards.other, cards.team]) {
      const refused = await undo(who, id);
      expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    }
    // The structure changed with the plan, which ends the open streams: these are new.
    const live = [server.stream(owner), server.stream(ana)] as const;
    await Promise.all(live.map((one) => one.waitFor(({ event }) => event === "hello")));
    const undone = await undo(owner, cards.team);
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    for (const one of live) await one.waitFor(({ data }) => JSON.stringify(data).includes(cards.team));
    expect(JSON.stringify(live[0].events)).toContain("MARCA-NOVA");
    clean(live[1].events, "the plan's card, live");
  });

  it("is cut in what was stored before, too", async () => {
    await server.restart();
    clean(await page(ana), "the page after a restart");
    expect(JSON.stringify(cardIn(await page(owner), cards.own))).toContain("MARCA-ANTIGA");
  }, 120_000);
});

describe("saying yes to a change whose texts are no longer the person's to read", () => {
  let yard: IdentityServer;
  afterAll(async () => { await yard?.stop(); });

  it("is refused to who asked for it once they stop managing the bot, and the step keeps none of the texts", async () => {
    // Reading the web makes a lasting change wait for a yes; the turn stays open, its finish gate never made.
    yard = await startIdentityServer({
      FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: join(tmpdir(), `never-${randomUUID()}`),
      FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "WebFetch", input: { url: "https://example.test" }, output: "a page" }, { name: "mcp__agents__propose_profile", input: { soul: "MARCA-NOVA na etapa." }, output: "done" }]),
    });
    const root = yard.ownerCookie(), asker = yard.cookieFor(["bots.manage"]);
    const send = async (cookie: string | undefined, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => await yard.answer(method, path, cookie, headers, body) as { status: number; body: Seen };
    const good = async (...asked: Parameters<typeof send>) => { const answer = await send(...asked); expect(answer.status, `${asked[1]} ${asked[2]} ${JSON.stringify(answer.body)}`).toBeLessThan(300); return answer.body; };
    const { id } = (await good(root, "POST", "/api/bots", withOnly({ name: "Cotador", visibility: "everyone", modelSelection: model }, "setup", "web"))).bot as { id: string };
    await good(root, "PATCH", `/api/bots/${id}`, { soul: "MARCA-ANTIGA." });
    await good(root, "PUT", `/api/bots/${id}/access`, { everyone: "chat", people: {} });
    const manages = async (permissions: string[]) => {
      const own = ((await good(root, "GET", "/api/identity/profiles")).profiles as { id: string; name: string; updatedAt: unknown }[]).find((one) => one.id === yard.profileOf(asker))!;
      await good(root, "PATCH", `/api/identity/profiles/${own.id}`, { name: own.name, requiresCode: false, permissions, updatedAt: own.updatedAt });
    };
    const { threadId } = (await good(asker, "POST", `/api/bots/${id}/tasks`, { title: "Ajuste" })).task as { threadId: string };
    await good(asker, "POST", `/api/bots/${id}/messages`, { text: "leia e ajuste", threadId });
    const read = () => good(asker, "GET", `/api/threads/${threadId}/messages`);
    await vi.waitFor(async () => expect(JSON.stringify(await read())).toContain("propose_profile"), { timeout: 40_000, interval: 300 });
    const bearer = /DMZ_COMMS_TOKEN[\\":]+([\w.-]+)/u.exec(JSON.stringify(JSON.parse(readFileSync(yard.dumpPath, "utf8")).mcpConfig.mcpServers.agents))![1]!;
    const asked = await good(undefined, "POST", "/api/internal/profile-requests", { fromBotId: id, fromThreadId: threadId, changes: { soul: "MARCA-NOVA." }, reason: "Pedido" }, { authorization: `Bearer ${bearer}` });
    expect(asked.state).toBe("pending");
    expect(JSON.stringify(cardIn(await read(), asked.requestId))).toContain("MARCA-NOVA.");
    expect(JSON.stringify(await read())).not.toContain("na etapa");
    // The one-output route names no tool, so it cuts the whole message first.
    const step = ((await read()).messages as { id: string; tool?: { name?: string } }[]).find((one) => one.tool?.name?.includes("propose_profile"))!;
    expect((await send(asker, "GET", `/api/threads/${threadId}/messages/${step.id}/tool`)).status).toBe(404);

    await manages([]);
    clean(await read(), "the page of who no longer edits the bot");
    const answer = (behavior: string) => send(asker, "POST", `/api/threads/${threadId}/respond`, { requestId: asked.requestId, behavior });
    expect(await answer("allow")).toMatchObject({ status: 403, body: { error: expect.stringContaining("edit Cotador") } });
    const soul = async () => ((await good(root, "GET", "/api/bots")).bots as { id: string; soul?: string }[]).find((one) => one.id === id)!.soul;
    expect(await soul()).toBe("MARCA-ANTIGA.");
    await manages(["bots.manage"]);
    expect((await answer("allow")).status).toBe(200);
    expect(await soul()).toBe("MARCA-NOVA.");
  }, 180_000);
});
