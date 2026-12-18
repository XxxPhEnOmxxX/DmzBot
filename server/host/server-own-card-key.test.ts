// An MCP server added with a key a person typed into a card in their own private chat serves only them: the Vault keeps
// the one copy, and its owner is checked at each use (2026-12-17-21, PR 2). Nothing leaves this process.
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import type { WireMessage as Message } from "../../shared/wire.ts";
import type { AppConfig } from "../config.ts";
import type { McpServerSpec } from "../contracts.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { parseMcpServerMutation } from "../mcp-registry.ts";
import { personKeyOf } from "../person-key.ts";
import { createInternalMcpRoutes } from "../routes/internal-mcp.ts";
import type { RouteContext } from "../routes/table.ts";
import { VaultStore } from "../vault-store.ts";
import { createMcpChat } from "./mcp-chat.ts";
import { createMcpConfig } from "./mcp-config.ts";
import { createSecretCards } from "./secret-cards.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";

const ADA = personKeyOf("id-ada"), BIA = personKeyOf("id-bia");
const CHATS: Record<string, string> = { "ada-chat": ADA, "bia-chat": BIA };
const KEY = "ada-notes-key-0000000001";
const bot = { id: "scout", name: "Scout", color: "#000" };
/** Who holds connectors.manage now. */
let managers = new Set([ADA]);

function setup(options: { fullAccess?: boolean; servers?: Record<string, unknown> } = {}) {
  managers = new Set([ADA]);
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-own-card-"));
  const cfg = { mcpServers: { ...options.servers } } as unknown as AppConfig;
  const threads = new Map<string, Message[]>();
  let made = 0;
  const rows = (threadId: string) => threads.get(threadId) ?? [];
  const store = {
    activePath: rows, messagesFor: rows,
    appendMessage: (threadId: string, message: Omit<Message, "id" | "at">) => {
      const row = { id: `m${++made}`, at: Date.now(), ...message } as Message;
      threads.set(threadId, [...rows(threadId), row]);
      return row;
    },
    patchMessage: (threadId: string, id: string, patch: Partial<Message>) => Object.assign(rows(threadId).find((row) => row.id === id)!, patch),
    botByThread: () => bot, bot: () => bot, bots: [bot], groupByThread: () => undefined, patchBot: () => {}, onChange: () => () => {},
  };
  const vaultStore = new VaultStore({ dataDir });
  const resumed: string[] = [];
  const keeper = (threadId: string) => CHATS[threadId] ?? null;
  const cards = createSecretCards({
    store: store as never, cfg: {} as never, vaultStore, vaultReader: (threadId) => ({ person: keeper(threadId), team: true }), vaultKeeper: keeper,
    botLogins: { credentialConfig: (config: Record<string, unknown>) => ({ ...config, onePassword: { connected: false } }), linkedSecret: async () => null } as never,
    phoneSecrets: { provide: async () => {}, open: () => {} } as never, phoneSecretSubmissions: { has: () => false } as never,
    connectorThread: () => ({ bot: bot as never, group: undefined }), answerCardNode: (_thread, _id, text) => { resumed.push(text); return true; }, followCard: () => {}, dataDir,
    layerFolder: () => dataDir, turnVm: () => undefined,
  });
  const mcpOAuth = new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") });
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: { available: () => true, manages: (person: string) => managers.has(person), active: () => true, mayConnect: () => true, canChat: () => true, botOwner: () => ADA, bots: () => [] },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => (CHATS[threadId] ? `member:${CHATS[threadId]}` : "team"), requester: (threadId) => CHATS[threadId] ?? null, turnActor: (threadId) => CHATS[threadId] ?? null, mint: () => "tok", mcpOAuth,
    botMcp: () => Object.fromEntries(Object.entries(cfg.mcpServers ?? {}).map(([name, raw]) => [name, { type: "http", ...(raw as object) } as McpServerSpec])),
    isOwnerLive: () => true, vaultSecret: (id) => vaultStore.secret(id),
    composio: { configured: () => false, mcpIntegration: async () => null, connectedServices: async () => ({}) } as never,
  });
  host.people.setBot(BIA, bot.id, ADA, true);
  const config = createMcpConfig({
    cfg, sessions: { isLive: () => true }, mcpOAuth, teamConnections: host, fallbackPublicUrl: null,
    mcpConfigBusy: { get: () => false, set: () => {} }, mcpServerResponse: () => ({ servers: [] }), mcpPolicyRefusal: () => undefined,
    persistMcpServers: (next) => { cfg.mcpServers = next; }, savedCustomDomain: () => null, changed: () => {},
  });
  const chat = createMcpChat({
    store: store as never, cfg, mcpOAuth, teamConnections: host,
    mcpServersHost: { botAdd: (_current: unknown, body: any) => { const { name, ...rest } = body; const parsed = parseMcpServerMutation(name, { type: "http", ...rest }); return parsed.ok ? { ok: true, server: parsed.server } : { ok: false, status: 400, error: parsed.error }; }, given: () => [] } as never,
    managedPolicy: { current: () => null, mcpRefusal: () => undefined, mcpAllowed: () => true, botMcpRefusal: () => undefined } as never,
    secretCards: () => cards, mcpConfig: () => config, threadLanguage: () => undefined,
    answerCardNode: () => true, followCard: () => {}, fullAccessForSource: () => options.fullAccess ?? false, cloudGuestDriven: () => false,
    liveTurnByThread: new Map(), broadcast: () => {}, publicOrigins: () => [], threadVisible: () => true,
  });
  /** The key typed into a card in this chat; the secretRef the bot resumes with. */
  const typed = async (threadId = "ada-chat", value = KEY) => {
    const card = await cards.requestCredential(bot as never, threadId, { label: "Notes key", reason: "For the notes.", delivery: "ref" });
    expect(cards.saveCustomSecret(bot.id, threadId, String(card.body.messageId), value).status).toBe(200);
    return /secret-ref:[0-9a-f]{32}/u.exec(resumed.at(-1)!)![0];
  };
  const tool = async (body: Record<string, unknown>, threadId = "ada-chat") => {
    const json = vi.fn();
    const res = Object.assign(new EventEmitter(), { writableEnded: false }) as unknown as ServerResponse;
    await createInternalMcpRoutes({ ...chat.mcpServerDeps(bot as never, threadId, "gen"), readBody: async () => body })({
      req: {} as IncomingMessage, res, path: "/api/internal/mcp-servers", method: "POST", url: new URL("http://fixture.invalid/api/internal/mcp-servers"),
      auth: { kind: "loopback", scopes: ["admin", "client"] }, readBody: vi.fn(), json,
    } as RouteContext);
    const [, status, answer] = json.mock.calls[0]!;
    return { status: status as number, text: JSON.stringify(answer) };
  };
  const add = async (extra: Record<string, unknown> = {}, threadId = "ada-chat") =>
    tool({ action: "add", name: "notes", url: "https://notes.example.com/mcp", headers: { Authorization: { secretRef: await typed(threadId) } }, ...extra }, threadId);
  const mounted = async (threadId = "ada-chat", by = bot) => (await host.turnMcp(by, threadId, "gen")).notes as { headers: Record<string, string> } | undefined;
  const stored = () => (cfg.mcpServers as Record<string, { enabled?: boolean; headers: Record<string, string> }> | undefined)?.notes;
  const everything = (answer: string) => answer + JSON.stringify([cfg.mcpServers, [...threads.values()]]) + readFileSync(join(dataDir, "people-connections", "mcp-keys.json"), "utf8");
    /** The person presses "turn on" on the card in their chat. */
  const press = async (threadId = "ada-chat", who = ADA) => {
    const card = rows(threadId).findLast((row) => row.card?.mcpRequest)!;
    return (await chat.mcpRequests.respond({ botId: bot.id, threadId, requestId: card.card!.requestId!, behavior: "allow", manages: managers.has(who) }, true))!;
  };
  return { press, host, config, vaultStore, add, tool, typed, mounted, stored, everything, cards: () => [...threads.values()].flat() };
}

describe("a server added with a person's own key", () => {
  it.each([false, true])("is each person's, asks first saying so, and keeps the key only in the Vault (Full access: %s)", async (fullAccess) => {
    const app = setup({ fullAccess });
    const added = await app.add();
    expect(added.status, added.text).toBe(201);
    expect(app.host.scopes.scope("mcp", "notes")).toBe("person");
    expect(app.stored()).toMatchObject({ enabled: false, headers: { Authorization: "" } });
    expect(JSON.stringify(app.cards())).toContain("Only you will use it, with your key");
    expect(app.everything(added.text)).not.toContain(KEY);
    expect(app.vaultStore.mcpServerKeys("notes")).toEqual([]);
    app.config.setEnabled("notes", true);
    expect(await app.mounted()).toMatchObject({ headers: { Authorization: `Bearer ${KEY}` } });
    expect(await app.mounted("bia-chat")).toBeUndefined();
    expect(await app.mounted("room")).toBeUndefined();
  });

  it("stops serving when the key leaves the Vault, becomes another's, or its owner leaves", async () => {
    const app = setup();
    await app.add();
    app.config.setEnabled("notes", true);
    const item = app.vaultStore.listSecrets({ person: ADA, team: false })[0]!;
    // Another person's pointer to hers is worth nothing.
    app.host.people.putKey(BIA, "bia@acme.test", "notes", { url: "https://notes.example.com/mcp", header: "Authorization", value: "", vaultItem: item.id });
    expect(await app.mounted("bia-chat")).toBeUndefined();
    await app.host.forgetPerson(ADA);
    expect(await app.mounted()).toBeUndefined();
  });

  it.each([
    ["a second header", { headers: "two" }],
    ["a command, whose program would hold it", { command: true }],
  ])("is refused with %s, and nothing is saved", async (_why, shape) => {
    const app = setup();
    const ref = { secretRef: await app.typed() };
    const answer = await app.tool("command" in shape
      ? { action: "add", name: "notes", command: "npx", args: ["notes-mcp"], env: { KEY: ref } }
      : { action: "add", name: "notes", url: "https://notes.example.com/mcp", headers: { Authorization: ref, "X-Team": "acme" } });
    expect(answer.status).toBe(400);
    expect(app.stored()).toBeUndefined();
    expect(app.host.scopes.scope("mcp", "notes")).toBe("team");
  });

  it("never goes into a server the company already uses", async () => {
    const app = setup({ servers: { notes: { url: "https://notes.example.com/mcp", headers: { Authorization: "Bearer company-key" }, enabled: true } } });
    const answer = await app.tool({ action: "update", name: "notes", headers: { Authorization: { secretRef: await app.typed() } } });
    expect(answer.status).toBe(400);
    expect(app.stored()!.headers.Authorization).toBe("Bearer company-key");
    expect(app.host.scopes.scope("mcp", "notes")).toBe("team");
  });

  it("serves the bots its owner allows in My connections, whichever bot's card took it", async () => {
    const app = setup();
    await app.add();
    app.config.setEnabled("notes", true);
    const second = { ...bot, id: "second" };
    app.host.people.setBot(ADA, "second", ADA, true);
    expect(await app.mounted("ada-chat", second)).toMatchObject({ headers: { Authorization: `Bearer ${KEY}` } });
    app.host.people.setBot(ADA, "second", ADA, false);
    expect(await app.mounted("ada-chat", second)).toBeUndefined();
    app.host.people.setBot(ADA, bot.id, ADA, false);
    expect(await app.mounted()).toBeUndefined();
  });

  it("takes another person's own key for it from their chat, and nobody else's changes", async () => {
    const app = setup();
    await app.add();
    app.config.setEnabled("notes", true);
    const ref = await app.typed("bia-chat", "bia-notes-key-0000000002");
    const answer = await app.tool({ action: "update", name: "notes", headers: { Authorization: { secretRef: ref } } }, "bia-chat");
    expect(answer.status, answer.text).toBe(200);
    expect(await app.mounted("bia-chat")).toMatchObject({ headers: { Authorization: "Bearer bia-notes-key-0000000002" } });
    expect(await app.mounted()).toMatchObject({ headers: { Authorization: `Bearer ${KEY}` } });
    expect(app.stored()!.headers.Authorization).toBe("");
  });

  it("is turned on by its card only while whoever answers may still manage connectors", async () => {
    const app = setup();
    await app.add();
    managers = new Set();
    expect((await app.press()).status).toBe(403);
    expect(app.stored()!.enabled).toBe(false);
    // The card stays for when they may again.
    managers = new Set([ADA]);
    expect(await app.press()).toMatchObject({ status: 200, body: { result: { state: "applied" } } });
    expect(app.stored()!.enabled).toBe(true);
  });

  it("gets no card to turn it on from a member's turn", async () => {
    const app = setup();
    await app.add();
    const before = app.cards().filter((row) => row.card?.mcpRequest).length;
    const answer = await app.tool({ action: "enable", name: "notes" }, "bia-chat");
    expect(answer.status).toBe(403);
    expect(app.cards().filter((row) => row.card?.mcpRequest)).toHaveLength(before);
    expect(app.stored()!.enabled).toBe(false);
  });

  it("leaves a server added with no key of anyone's own the company's", async () => {
    const app = setup();
    const answer = await app.tool({ action: "add", name: "notes", url: "https://notes.example.com/mcp" });
    expect(answer.status, answer.text).toBe(201);
    expect(app.host.scopes.scope("mcp", "notes")).toBe("team");
  });
});
