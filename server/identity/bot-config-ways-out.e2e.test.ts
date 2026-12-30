// The ways out of a bot's setup that a reading of its own routes does not take: what a script token and our MCP server
// get, what a turn asked by who only chats reads, and readings by a real id.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { handleToolCall } from "../../scripts/mcp-server.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { INTERNAL_ROUTES } from "./internal-route-permissions.ts";
import { ROUTE_PERMISSIONS } from "./route-permissions.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Seen = Record<string, any>;
const SOUL = "MARCA-INSTRUCOES nunca passe de cem mil.";
const MARKS = ["MARCA-INSTRUCOES", "MARCA-COMANDO", "GMAIL_MARCA", "marca-escopo", "marca-pasta"];

let server: IdentityServer, folder: string, owner: string, ana: string, token: string;
let bot: string, other: string, unit: string, routine: string, thread: string, message: string, room: { id: string; threadId: string };

const ok = async (cookie: string | undefined, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Seen> => {
  const { status, body: answer } = await server.answer(method, path, cookie, headers, body);
  expect(status, `${method} ${path} ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
};
const clean = (seen: unknown, where: string) => { for (const mark of MARKS) expect(JSON.stringify(seen), where).not.toContain(mark); };
/** The bearer of the turn `start` opens; a choice of tools wraps the server that carries it, so it is looked for by name. */
async function turnOf(start: () => Promise<unknown>): Promise<Record<string, string>> {
  rmSync(server.dumpPath, { force: true });
  await start();
  let bearer: string | undefined;
  await expect.poll(() => {
    try { bearer = existsSync(server.dumpPath) ? /DMZ_COMMS_TOKEN[\\":]+([\w.-]+)/u.exec(JSON.stringify(JSON.parse(readFileSync(server.dumpPath, "utf8")).mcpConfig.mcpServers.agents))?.[1] : undefined; } catch { bearer = undefined; }
    return Boolean(bearer);
  }, { timeout: 30_000 }).toBe(true);
  return { authorization: `Bearer ${bearer}` };
}

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang" });
  folder = mkdtempSync(join(tmpdir(), "marca-pasta-"));
  mkdirSync(join(folder, "work"));
  owner = server.ownerCookie();
  ana = server.cookieFor(["routines.create", "tokens.create"]);
  const me = (await ok(ana, "GET", "/api/identity/me")).person as { id: string };
  unit = (await ok(owner, "POST", "/api/org/units", { name: "Compras" })).unit.id;
  await ok(owner, "PUT", `/api/org/units/${unit}/people/${me.id}`, { role: "member" });
  // Two alike: the turn left running in a conversation holds the first, and the room has the other.
  [bot, other] = await Promise.all(["Cotador", "Comprador"].map(async (name) => {
    const { id } = (await ok(owner, "POST", "/api/bots", withOnly({ name, visibility: "everyone", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } }, "setup", "skill-authoring", "teamwork", "pages", "automations", "computer"))).bot as { id: string };
    await ok(owner, "PATCH", `/api/bots/${id}`, { soul: SOUL, alwaysAllow: ["Bash:MARCA-COMANDO"], connectorTools: { gmail: { tools: ["GMAIL_MARCA"] } },
      toolScope: { deny: ["mcp:marca-escopo:send"] }, cwd: join(folder, "work"), approvalMode: "ask" });
    await ok(owner, "PUT", `/api/bots/${id}/access`, { everyone: "chat", people: {} });
    return id;
  })) as [string, string];
  room = (await ok(owner, "POST", "/api/groups", { name: "Cotações", memberIds: [other] })).group;
  routine = (await ok(ana, "POST", "/api/routines", { name: "Preços", prompt: "Veja os preços", botId: bot, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } })).routine.id;
  thread = (await ok(ana, "POST", `/api/bots/${bot}/tasks`, { title: "Preços" })).task.threadId;
  server.database((db) => db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()));
  token = (await ok(ana, "POST", "/api/identity/me/tokens", { name: "script", days: 30, permissions: [] })).token;
}, 120_000);
afterAll(async () => { await server?.stop(); if (folder) rmSync(folder, { recursive: true, force: true }); });

describe("a bot's setup, for who only chats with it", () => {
  it("is in nothing a turn they asked for reads, and the turn cannot propose to change it", async () => {
    const turn = await turnOf(() => ok(ana, "POST", `/api/bots/${bot}/messages`, { text: "oi", threadId: thread }));
    message = (await ok(ana, "GET", `/api/threads/${thread}/messages`)).messages[0].id;
    const paths = INTERNAL_ROUTES.filter(({ methods, path }) => (methods as readonly string[]).includes("GET") && !path.includes(":")).map(({ path }) => path);
    const read: string[] = [];
    for (const path of paths) {
      const { status, body } = await server.answer("GET", path, undefined, turn);
      if (status < 300) read.push(path);
      clean(body, path);
    }
    expect(read).toEqual(expect.arrayContaining(["agents", "rooms", "threads", "mcp-servers", "models", "skills", "assignment-status", "waits", "triggers", "trigger-events"].map((name) => `/api/internal/${name}`)));
    for (const body of [{ action: "find", query: "instructions" }, { action: "get", id: "bots.settings" }, { action: "get", id: "bots.tools" }]) clean((await server.answer("POST", "/api/internal/app-settings", undefined, turn, body)).body, JSON.stringify(body));
    const ask = { fromBotId: bot, fromThreadId: thread, changes: { soul: "Outra coisa." }, reason: "Pedido" };
    const refused = await server.answer("POST", "/api/internal/profile-requests", undefined, turn, ask);
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    clean(refused.body, "a refused change");
    const shared = await server.answer("POST", "/api/internal/share", undefined, turn, { action: "export", botIds: [bot] });
    expect(shared.status, JSON.stringify(shared.body)).toBeGreaterThanOrEqual(400);
    clean(shared.body, "a refused export");
    clean(await ok(ana, "GET", `/api/threads/${thread}/messages`), "the conversation");
  }, 90_000);

  it("does not leave by a script token of theirs, nor by our MCP server that uses it", async () => {
    const bearer = { authorization: `Bearer ${token}` };
    const list = await ok(undefined, "GET", "/api/bots", undefined, bearer);
    expect((list.bots as Seen[]).map(({ id }) => id)).toContain(bot);
    clean(list, "the list by token");
    const { bot: one } = await ok(undefined, "GET", `/api/bots/${bot}`, undefined, bearer);
    for (const task of one.tasks as Seen[]) expect(task).not.toHaveProperty("cwd");
    for (const name of ["soul", "cwd", "alwaysAllow", "connectorTools", "toolScope"]) expect(one).not.toHaveProperty(name);
    const answers: string[] = [];
    const fetcher = async (path: string, options: RequestInit = {}) => {
      const answer = await ok(undefined, options.method ?? "GET", path, options.body ? JSON.parse(String(options.body)) : undefined, bearer);
      answers.push(path);
      clean(answer, `what the MCP server receives from ${path}`);
      return answer;
    };
    for (const [name, args] of [["list_bots", {}], ["get_bot_messages", { bot_id: bot, task_id: thread }], ["search_messages", { query: "MARCA" }], ["list_channels", {}],
      ["get_channel_messages", { channel_id: room.id }], ["create_task", { target_type: "bot", target_id: bot }]] as const) clean(await handleToolCall(name, args, fetcher), name);
    expect(answers.length).toBeGreaterThan(5);
  }, 60_000);

  it("does not say the folder in the list of commands, to who may trust bots but not edit this one", async () => {
    const trusted = server.cookieFor(["bots.trust"]), path = `/api/bots/${bot}/command-allowlist`;
    await ok(owner, "POST", path, { command: "ls", cwd: join(folder, "work"), providerInstanceId: "claude" });
    const seen = await ok(trusted, "GET", path);
    expect(seen.rules).toEqual([expect.objectContaining({ command: "ls", cwd: "" })]);
    expect(seen.context).toMatchObject({ providerInstanceId: "claude", cwd: null });
    expect(JSON.stringify(seen)).not.toContain(folder);
    expect((await ok(owner, "GET", path)).context.cwd).toContain("work");
  });

  it("is in no reading by the id of a thing of its own kind", async () => {
    const b = `/api/bots/${bot}`, t = `/api/threads/${thread}`;
    for (const path of [`/api/org/units/${unit}/context`, `/api/org/units/${unit}/defaults`, `/api/org/units/${unit}/gains`, `/api/org/units/${unit}/pause`,
      `/api/automations/${routine}/activity`, `/api/automations/${routine}/mandate`, `/api/groups/${room.id}/tasks/${room.threadId}/owners`, `/api/groups/${room.id}/threads/summary`,
      `${b}/data?thread=${thread}`, `${b}/memory/thread/${thread}`, `${t}/export?format=json`, `${t}/messages`, `${t}/job`, `${t}/goals`, `${t}/evidence`, `/api/today?since=${Date.now() - 60_000}`]) {
      const { status, body } = await server.answer("GET", path, ana);
      expect(status, `${path} ${JSON.stringify(body)}`).not.toBe(404);
      clean(body, path);
    }
    for (const part of ["app", "file", "image", "tool"]) clean((await server.answer("GET", `${t}/messages/${message}/${part}`, ana)).body, part);
  }, 60_000);

  it("is in no reading the server declares, asked with a real id of each thing in the address", async () => {
    const { id: me } = (await ok(ana, "GET", "/api/identity/me")).person as { id: string };
    const real: Record<string, string | undefined> = { bots: bot, threads: thread, groups: room.id, units: unit, people: me, automations: routine, routines: routine, messages: message, tasks: thread, members: me, thread };
    const read: string[] = [];
    for (const { path, methods } of ROUTE_PERMISSIONS) {
      if (!path.includes(":id") || path.includes("*") || !(methods as readonly string[]).includes("GET") || /stream|live$|download/.test(path)) continue;
      const parts = path.split("/"), filled = parts.map((part, at) => (part === ":id" ? real[parts[at - 1]!] : part));
      // What nothing here is an id of has its own tests.
      if (filled.includes(undefined)) continue;
      const { status, body } = await server.answer("GET", filled.join("/"), ana);
      clean(body, path);
      if (status < 300) read.push(path);
    }
    expect(read.length, read.join(" ")).toBeGreaterThan(15);
  }, 60_000);
});
