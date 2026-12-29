// An agent from outside on the real server (2026-12-14-28): who registers it, whom the work it hands on acts for, and
// what stops when its responsible loses the bot.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { linkRecord } from "../agent-links/fixtures.ts";
import { agentLinkStore } from "./agent-links.ts";
import { createPeopleDirectory } from "./people-directory.ts";
import { personKeyOf } from "../person-key.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-external-agents-"));
const dump = join(folder, "spawn.json");
const KEY = "external-agents-e2e-key-0123456789abcdef";
const agent = { authorization: `Bearer ${KEY}` };
let server: IdentityServer;
let owner: string, ana: string, bia: string, anaKey: string, biaKey: string;
let rootId: string, firstThread: string;
let desk: string, peer: string;
let agentId: string;

const data = () => dirname(server.dumpPath);
type AuditLine = { event: string; details: Record<string, unknown> };
const audit = async () => (await server.answer("GET", "/api/identity/audit?type=agents", owner)).body.events as AuditLine[];
const inbox = async () => JSON.stringify((await server.answer("GET", "/api/inbox", ana)).body);
const sharing = (everyone: "view" | "chat") => server.answer("PUT", `/api/bots/${desk}/access`, owner, {}, { everyone, people: {} });

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang" });
  owner = server.ownerCookie();
  ana = server.cookieFor(["routines.create"]);
  const bot = async (name: string) => ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name, visibility: "everyone" }, "teamwork", "pages"))).body.bot as { id: string }).id;
  desk = await bot("Desk");
  peer = await bot("Peer");
  expect((await sharing("chat")).status).toBe(200);
  bia = server.cookieFor(["routines.create"]);
  const keyOf = async (who: string) => personKeyOf(((await server.answer("GET", "/api/identity/me", who)).body.person as { id: string }).id);
  [anaKey, biaKey] = [await keyOf(ana), await keyOf(bia)];
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("an agent from outside", () => {
  it("is registered only by who manages the server, and its key never comes back", async () => {
    const body = { botId: desk, name: "Help desk", key: KEY, responsible: anaKey };
    for (const [method, path, sent] of [["GET", "/api/external-agents", undefined], ["POST", "/api/external-agents", body], ["DELETE", "/api/external-agents/xa_x", undefined]] as const) {
      expect((await server.answer(method, path, ana, {}, sent)).status, `${method} ${path}`).toBe(403);
    }
    const made = await server.answer("POST", "/api/external-agents", owner, {}, body);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    agentId = made.body.id as string;
    const listed = await server.answer("GET", "/api/external-agents", owner);
    expect(listed.body.agents).toMatchObject([{ id: agentId, botId: desk, responsible: { key: anaKey } }]);
    for (const seen of [made.body, listed.body, await audit()]) expect(JSON.stringify(seen)).not.toContain(KEY);
    expect(readFileSync(join(data(), "external-agents.json"), "utf8")).not.toContain(KEY);
    expect((await audit()).map((line) => line.event)).toContain("agents.external-registered");
    expect(server.output()).not.toContain(KEY);
    // The conversation it works in is its responsible's alone: who registered it does not read it.
    firstThread = made.body.threadId as string;
    expect((await server.answer("GET", `/api/threads/${firstThread}/messages`, ana)).status).toBe(200);
    expect((await server.answer("GET", `/api/threads/${firstThread}/messages`, owner)).status).not.toBe(200);
  }, 60_000);

  it("is listed to its responsible alone, who needs no server permission, for their mandate", async () => {
    expect((await server.answer("GET", "/api/automations/external-agents", ana)).body).toEqual({ agents: [{ id: agentId, name: "Help desk", botId: desk }] });
    expect((await server.answer("GET", "/api/automations/external-agents", owner)).body).toEqual({ agents: [] });
    expect((await server.answer("GET", "/api/automations/external-agents", bia)).body).toEqual({ agents: [] });
  }, 30_000);

  it("appears in the network to who manages the bot, with the Bot API, and nothing of the key or the conversation", async () => {
    const outside = async (who: string) => (await server.answer("GET", "/api/agent-links", who)).body;
    const agentEntry = { kind: "agent", botId: desk, bot: "Desk", name: "Help desk", responsible: expect.any(String) };
    expect((await outside(owner)).outside).toEqual([agentEntry]);
    // Its responsible does not manage the bot.
    expect((await outside(ana)).outside).toBeUndefined();
    const on = await server.answer("POST", `/api/bots/${peer}/bot-api`, owner, {}, { enabled: true });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    const seen = await outside(owner);
    expect(seen.outside).toEqual(expect.arrayContaining([agentEntry, { kind: "api", botId: peer, bot: "Peer" }]));
    for (const secret of [KEY, firstThread, String(on.body.key), "tokenHash"]) expect(JSON.stringify(seen)).not.toContain(secret);
    expect((await server.answer("POST", `/api/bots/${peer}/bot-api`, owner, {}, { enabled: false })).status).toBe(200);
    expect((await outside(owner)).outside).toEqual([agentEntry]);
  }, 60_000);

  it("takes its mandate from its responsible alone, within what they may give", async () => {
    const path = `/api/automations/${agentId}/mandate`;
    const none = { classes: [], native: "refused", outside: "refuse" };
    expect((await server.answer("PUT", path, bia, {}, none)).status).toBe(404);
    expect((await server.answer("PUT", path, owner, {}, none)).status).not.toBe(200);
    // Ana holds routines.create alone: marking a class takes bots.trust.
    expect((await server.answer("PUT", path, ana, {}, { ...none, classes: ["write"] })).status).toBe(403);
    expect((await server.answer("PUT", path, ana, {}, none)).status).toBe(200);
    expect((await server.answer("GET", path, ana)).body).toMatchObject({ mandate: none, responsible: { you: true } });
  }, 30_000);

  it("hands work on as unattended work of its responsible, which the mandate decides", async () => {
    expect((await server.answer("GET", "/api/internal/agents", undefined, agent)).status).toBe(200);
    expect((await server.answer("GET", `/api/automations/${agentId}/mandate`, ana)).status).toBe(200);
    rmSync(dump, { force: true });
    const handed = await server.answer("POST", "/api/internal/coordinate-bots", undefined, agent, { botIds: [peer], message: "count the chairs" });
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    rootId = handed.body.rootId as string;
    let token = "", threadId = "";
    await vi.waitFor(() => {
      const raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
      expect(raw).toContain("count the chairs");
      expect(raw).toContain("DMZ_COMMS_TOKEN");
      const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
      token = seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
      threadId = seen.cwd.split("/").pop()!;
    }, { timeout: 30_000, interval: 100 });
    // Ana holds routines.create alone: what takes publish.create is refused as unattended work of this agent.
    expect((await server.answer("POST", "/api/internal/pages/publish", undefined, { authorization: `Bearer ${token}` }, { botId: peer, threadId })).status).toBe(403);
    await server.answer("POST", `/api/bots/${peer}/interrupt`, ana, {}, { threadId });
    await vi.waitFor(async () => expect(await inbox()).toContain("action(s) refused"), { timeout: 30_000, interval: 100 });
    const refused = (await audit()).find((line) => line.event === "agents.denied");
    expect(refused?.details).toMatchObject({ permission: "publish.create" });
    expect((refused as AuditLine & { actor: string }).actor).not.toBe("system");
  }, 90_000);

  it("gives no authority on a teammate its responsible can't reach", async () => {
    const hidden = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Vault keeper", visibility: "everyone" }, "teamwork", "pages"))).body.bot as { id: string }).id;
    // Bots of one audience hand work to each other; Ana chats with the agent's bot and only sees this one.
    expect((await server.answer("PUT", `/api/bots/${desk}/access`, owner, {}, { everyone: "view", people: { [anaKey]: "chat" } })).status).toBe(200);
    expect((await server.answer("PUT", `/api/bots/${hidden}/access`, owner, {}, { everyone: "view", people: {} })).status).toBe(200);
    rmSync(dump, { force: true });
    const handed = await server.answer("POST", "/api/internal/coordinate-bots", undefined, agent, { botIds: [hidden], message: "count the keys" });
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    let token = "", threadId = "";
    await vi.waitFor(() => {
      const raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
      expect(raw).toContain("count the keys");
      expect(raw).toContain("DMZ_COMMS_TOKEN");
      const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
      token = seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
      threadId = seen.cwd.split("/").pop()!;
    }, { timeout: 30_000, interval: 100 });
    expect((await server.answer("POST", "/api/internal/pages/publish", undefined, { authorization: `Bearer ${token}` }, { botId: hidden, threadId })).status).toBe(403);
    // Only who chats with a bot stops its turn: give that back to end it, which is when the refusal is written down.
    expect((await server.answer("PUT", `/api/bots/${hidden}/access`, owner, {}, { everyone: "view", people: { [anaKey]: "chat" } })).status).toBe(200);
    expect((await server.answer("POST", `/api/bots/${hidden}/interrupt`, ana, {}, { threadId })).status).toBe(200);
    await vi.waitFor(async () => {
      const line = (await audit()).find((one) => one.event === "agents.denied" && one.details.bot === hidden) as (AuditLine & { actor: string }) | undefined;
      expect(line?.actor).toBe("system");
    }, { timeout: 30_000, interval: 100 });
  }, 90_000);

  it("stops while its responsible can't reach the bot, tells once, and comes back", async () => {
    expect((await sharing("view")).status).toBe(200);
    for (let call = 0; call < 2; call += 1) expect((await server.answer("GET", "/api/internal/agents", undefined, agent)).status).toBe(403);
    await vi.waitFor(async () => expect((await inbox()).match(/Help desk/g)).toHaveLength(1), { timeout: 30_000, interval: 100 });
    expect((await server.answer("GET", "/api/external-agents", owner)).body.agents).toMatchObject([{ pausedReason: "author-lacks-access" }]);
    expect((await sharing("chat")).status).toBe(200);
    expect((await server.answer("GET", "/api/internal/agents", undefined, agent)).status).toBe(200);
  }, 60_000);

  it("starts over in another conversation when another person takes it, without the earlier work", async () => {
    expect((await server.answer("GET", `/api/internal/assignment-status?id=${rootId}`, undefined, agent)).status).toBe(200);
    const moved = await server.answer("PATCH", `/api/external-agents/${agentId}`, owner, {}, { responsible: biaKey });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(moved.body.threadId).not.toBe(firstThread);
    expect((await server.answer("GET", `/api/threads/${moved.body.threadId as string}/messages`, ana)).status).not.toBe(200);
    expect((await server.answer("GET", `/api/threads/${firstThread}/messages`, bia)).status).not.toBe(200);
    expect((await server.answer("GET", `/api/internal/assignment-status?id=${rootId}`, undefined, agent)).status).not.toBe(200);
    expect((await server.answer("GET", "/api/internal/assignment-status", undefined, agent)).body.outstanding).toEqual([]);
  }, 60_000);

  it("only leaves messages while nobody is responsible for it, as one of the operator's file does", async () => {
    const legacy = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Legacy gateway", visibility: "everyone" }, "teamwork", "pages"))).body.bot as { id: string; threadId: string };
    const key = "operator-file-key-0123456789abcdefgh";
    await server.restart((dataDir) => writeFileSync(join(dataDir, "external-runtimes.json"), JSON.stringify({ [legacy.id]: { token: key, threadId: legacy.threadId } }), { mode: 0o600 }));
    const file = { authorization: `Bearer ${key}` };
    expect((await server.answer("GET", "/api/internal/agents", undefined, file)).status).toBe(200);
    for (const who of [owner, ana]) expect((await server.answer("GET", "/api/automations/external-agents", who)).body).toEqual({ agents: [] });
    rmSync(dump, { force: true });
    const handed = await server.answer("POST", "/api/internal/coordinate-bots", undefined, file, { botIds: [peer], message: "count the lamps" });
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    let token = "", threadId = "";
    await vi.waitFor(() => {
      const raw = existsSync(dump) ? readFileSync(dump, "utf8") : "";
      expect(raw).toContain("count the lamps");
      expect(raw).toContain("DMZ_COMMS_TOKEN");
      const seen = JSON.parse(raw) as { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
      token = seen.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN;
      threadId = seen.cwd.split("/").pop()!;
    }, { timeout: 30_000, interval: 100 });
    expect((await server.answer("POST", "/api/internal/pages/publish", undefined, { authorization: `Bearer ${token}` }, { botId: peer, threadId })).status).toBe(403);
    await server.answer("POST", `/api/bots/${peer}/interrupt`, owner, {}, { threadId });
  }, 120_000);

  it("is gone once revoked", async () => {
    expect((await server.answer("DELETE", `/api/external-agents/${agentId}`, owner)).status).toBe(200);
    expect((await server.answer("GET", "/api/internal/agents", undefined, agent)).status).toBe(401);
    // The operator's file agent stays, with nobody responsible; the revoked one does not.
    expect((await server.answer("GET", "/api/agent-links", owner)).body.outside).toMatchObject([{ kind: "agent", name: "Legacy gateway", responsible: null }]);
  });
  it("asks another agent through a link only when its mandate names that agent", async () => {
    const stock = ((await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Stock", visibility: { people: [] } }, "teamwork", "pages"))).body.bot as { id: string }).id;
    const first = "clerk-agent-key-0123456789abcdefghij";
    const clerk = await server.answer("POST", "/api/external-agents", owner, {}, { botId: desk, name: "Clerk", key: first, responsible: biaKey });
    expect(clerk.status, JSON.stringify(clerk.body)).toBe(201);
    const agentId = clerk.body.id as string;
    const ask = () => server.answer("POST", "/api/internal/coordinate-bots", undefined, { authorization: `Bearer ${first}` }, { botIds: [stock], message: "count the crates", consult: true });
    const notices = async (who: string) => JSON.stringify((await server.answer("GET", "/api/inbox", who)).body).split("could not ask").length - 1;
    const told = await notices(bia);
    // No link yet: refused, noted on the agent from outside, and its responsible told.
    expect((await ask()).status).toBeGreaterThanOrEqual(400);
    expect((await server.answer("GET", `/api/automations/${agentId}/activity`, bia)).body.events).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "outside-link", source: "Stock" }));
    expect(await notices(bia)).toBe(told + 1);
    server.database((db) => { const by = createPeopleDirectory(db).everyone()[0]!.id; agentLinkStore(db).insert(linkRecord({ id: "desk-stock", from: { kind: "bot", id: desk }, to: { kind: "bot", id: stock }, requestedBy: by, grantedBy: by })); });
    const refused = await ask();
    expect(refused.status, JSON.stringify(refused.body)).toBeGreaterThanOrEqual(400);
    const path = `/api/automations/${agentId}/mandate`, none = { classes: [], native: "refused", outside: "refuse" };
    // Ana may name it once she may let this run alone.
    await server.answer("PUT", `/api/bots/${desk}/access`, owner, {}, { everyone: "chat", people: {} });
    expect((await server.answer("PUT", path, bia, {}, { ...none, mayAsk: [{ kind: "bot", id: stock }] })).status).toBe(403);
    expect((await server.answer("GET", path, bia)).body.able).toMatchObject({ peers: [{ id: stock, name: "Stock" }] });
    const events = async (who: string, id: string) => (await server.answer("GET", `/api/automations/${id}/activity`, who)).body.events as object[];
    expect(await events(bia, agentId)).toContainEqual(expect.objectContaining({ type: "mandate-refused", reason: "outside-mandate", source: "Stock" }));

    const marta = server.cookieFor(["routines.create", "bots.trust"]), second = "second-agent-key-0123456789abcdefghij";
    const martaKey = personKeyOf(((await server.answer("GET", "/api/identity/me", marta)).body.person as { id: string }).id);
    const made = await server.answer("POST", "/api/external-agents", owner, {}, { botId: desk, name: "Warehouse", key: second, responsible: martaKey });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.id as string;
    expect((await server.answer("PUT", `/api/automations/${id}/mandate`, marta, {}, { ...none, mayAsk: [{ kind: "bot", id: stock }] })).status).toBe(200);
    const handed = await server.answer("POST", "/api/internal/coordinate-bots", undefined, { authorization: `Bearer ${second}` }, { botIds: [stock], message: "count the crates", consult: true });
    expect(handed.status, JSON.stringify(handed.body)).toBe(200);
    expect(await events(marta, id)).toContainEqual(expect.objectContaining({ type: "peer-asked", source: "Stock" }));
    expect((await server.answer("DELETE", `/api/external-agents/${id}`, owner)).status).toBe(200);
  }, 90_000);
});
