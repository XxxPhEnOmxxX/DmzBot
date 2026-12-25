// Ana's own connections never serve a request of Bia's: through the connect card, the e-mailed code and a room's work
// handed to a private chat.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Audience } from "../audience.ts";
import type { AppConfig } from "../config.ts";
import type { EmailCodeAsk } from "../login-fill.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKeyOf } from "../person-key.ts";
import { memberComposioUser } from "../team-connections.ts";
import { startFakeConnectedApps, type FakeConnectedApps } from "../testing/fake-connected-apps.ts";
import { createConnectorCards } from "./connector-cards.ts";
import { createLoginMailCodes } from "./login-mail-codes.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";

const ANA = personKeyOf("ana"), BIA = personKeyOf("bia");
const HERS = memberComposioUser("in_0123", ANA), BIAS = memberComposioUser("in_0123", BIA);
const AUDIENCES: Record<string, Audience> = { "ana-chat": `member:${ANA}`, "bia-chat": `member:${BIA}`, room: "room:launch" };
const OWNERS: Record<string, string> = { anas: ANA, bias: BIA };
const NOW = 1_700_000_000_000, CODE = "483920";

let fake: FakeConnectedApps | null = null;
afterEach(async () => { await fake?.close(); fake = null; });

async function setup() {
  fake = await startFakeConnectedApps();
  fake.connected.gmail = true;
  fake.emails = [{
    messageId: "m1", threadId: "t", messageTimestamp: new Date(NOW + 2_000).toISOString(), sender: "Acme <no-reply@acme.test>", subject: "Your code",
    payload: { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: Buffer.from(`Your verification code is ${CODE}`).toString("base64url") } }] },
  }];
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-ana-bia-"));
  const cfg = { composio: { apiKey: "ak_company", userId: "company" }, mcpServers: {} } as unknown as AppConfig;
  /** Who is acting in each conversation. */
  const requester: Record<string, string> = { "ana-chat": ANA, "bia-chat": BIA, room: BIA };
  const disabled = new Set<string>();
  /** The Composio user of every call to the connected apps. */
  const used: string[] = [];
  const as = (made: AppConfig) => (made.composio as { userId: string }).userId;
  const composio = {
    configured: () => true,
    mcpIntegration: vi.fn(async (made: AppConfig) => ({ command: "node", args: ["bridge"], env: { AS: as(made) } })),
    connectedServices: vi.fn(async (made: AppConfig) => { used.push(as(made)); return { gmail: { connected: true, accounts: [] } }; }),
    connectionStatus: vi.fn(async (made: AppConfig) => { used.push(as(made)); return {}; }),
    verifiedConnectedServiceSlugs: vi.fn(async () => [] as readonly string[]),
    listToolkits: vi.fn(async () => ({ cards: [], source: "api" as const })),
    prepareConnectionAuthConfigs: vi.fn(async () => undefined),
    toolkitCard: vi.fn(async (_cfg: AppConfig, slug: string) => ({ label: slug })),
    relayMcp: async (made: AppConfig, payload: unknown, session?: string) => {
      used.push(as(made));
      const response = await fetch(`${fake!.url}/v1/mcp`, { method: "POST", body: JSON.stringify(payload), headers: { "content-type": "application/json", ...(session ? { "mcp-session-id": session } : {}) } });
      const transportSessionId = response.headers.get("mcp-session-id") ?? undefined;
      return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()), contentType: "application/json", ...(transportSessionId ? { transportSessionId } : {}) };
    },
    authorizeService: vi.fn(),
    removeService: vi.fn(),
  };
  const host = createTeamConnectionsHost({
    team: { id: "in_0123", name: "this server" },
    server: {
      available: () => true, manages: () => false, active: (person) => !disabled.has(person), mayConnect: () => true, canChat: () => true,
      granted: () => true, botOwner: (botId) => OWNERS[botId] ?? null, bots: () => [],
    },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", requester: (threadId) => requester[threadId] ?? null,
    personName: (person) => (person === ANA ? "Ana" : "Bia"),
    mint: () => "tok", mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }), botMcp: () => ({}), isOwnerLive: () => true,
    composio: composio as never,
  });
  await host.people.ensureAppsAccess(ANA, "ana@acme.test");

  const messages: unknown[] = [];
  const cards = createConnectorCards({
    cfg: () => cfg, composio: composio as never,
    store: { messagesFor: () => [], appendMessage: (_thread: string, message: unknown) => { messages.push(message); return { id: "c1" }; } } as never,
    connectorThread: (botId) => ({ bot: { id: botId, name: botId, color: "blue" } }),
    refusal: (capability, slugs) => host.cardRefusal(capability, slugs),
    released: () => true, decide: () => {}, language: () => undefined, maybeResume: () => {},
  });
  const card = (botId: string, threadId: string) =>
    cards.request({ botId, threadId, generation: "g" } as never, { botId, threadId, resumeKey: "resume-key-1", items: ["gmail"] }, () => {});

  const codes = createLoginMailCodes({
    dataDir, cfg: () => cfg, composio: composio as never, personApps: () => host.personApps(),
    turnPerson: (threadId, generation, botId) => host.turnPerson(threadId, generation, botId), appsAccess: (person) => host.people.appsAccess(person),
    appAllowed: (slug) => slug === "gmail", imapAccounts: () => [], imapGuard: async (at) => ({ host: at.host }), unattended: () => false,
    connectCard: async (turn, input) => cards.request(turn, input, () => {}),
  });
  let clock = NOW;
  const ask: EmailCodeAsk = { site: "acme.test", boxes: 1, askedAt: NOW, via: "email", now: () => clock, sleep: async (ms) => { clock += ms; } };
  const code = (botId: string, threadId: string) => codes.find({ id: botId, name: botId }, { botId, threadId, generation: "g" }, ask, () => true);
  return { host, requester, disabled, used, messages, composio, card, code, offer: (botId: string, threadId: string) => codes.offerConnect({ id: botId, name: botId }, { botId, threadId, generation: "g" }) };
}

/** Bia, in every place she can ask from, and nobody at all. */
const NOT_ANA: Array<[string, string, string, string | null]> = [
  ["on Ana's bot, in Bia's own chat", "anas", "bia-chat", null],
  ["on Bia's own bot", "bias", "bia-chat", null],
  ["inside Ana's private chat", "anas", "ana-chat", BIA],
  ["in a room", "anas", "room", null],
  ["in Ana's chat with nobody behind the turn", "anas", "ana-chat", ""],
];

describe("the connect card", () => {
  it.each(NOT_ANA)("is not shown for Bia and reads nothing of Ana's: %s", async (_where, botId, threadId, acting) => {
    const { card, requester, used, messages, host } = await setup();
    if (acting !== null) requester[threadId] = acting;
    host.people.setBot(ANA, "anas", ANA, true);
    const answer = await card(botId, threadId);
    expect(answer.status).toBe(409);
    expect(JSON.stringify(answer.body)).not.toMatch(/Ana|ana@/);
    expect(messages).toEqual([]);
    expect(used).toEqual([]);
  });
});

describe("the e-mailed code", () => {
  it("is read from Ana's Gmail for Ana", async () => {
    const { code, used } = await setup();
    expect(await code("anas", "ana-chat")).toMatchObject({ kind: "code", code: CODE });
    expect(new Set(used)).toEqual(new Set([HERS]));
  });

  it.each(NOT_ANA)("is never read from Ana's Gmail for Bia: %s", async (_where, botId, threadId, acting) => {
    const { code, offer, requester, used } = await setup();
    if (acting !== null) requester[threadId] = acting;
    expect(await code(botId, threadId)).not.toMatchObject({ kind: "code" });
    await offer(botId, threadId);
    expect(used).not.toContain(HERS);
    expect(used).not.toContain("company");
  });

  it("is read on Bia's bot only for Ana, and only after she releases it", async () => {
    const { code, host, used } = await setup();
    expect(await code("bias", "ana-chat")).not.toMatchObject({ kind: "code" });
    expect(used).toEqual([]);
    host.people.setBot(ANA, "bias", BIA, true);
    expect(await code("bias", "bia-chat")).not.toMatchObject({ kind: "code" });
    expect(used).toEqual([]);
    expect(await code("bias", "ana-chat")).toMatchObject({ kind: "code", code: CODE });
  });
});

describe("a room's work handed to a private chat", () => {
  it("goes to whoever asked: Bia's request never reaches Ana's chat or her connections", async () => {
    const { host, requester } = await setup();
    expect(host.handOnFor("room", "g"), "Bia has connected nothing").toBeNull();
    await host.people.ensureAppsAccess(BIA, "bia@acme.test");
    expect(host.handOnFor("room", "g")).toBe(BIA);
    const bridge = async (threadId: string) => (await host.appsIntegrations({ id: "anas", name: "anas" }, threadId, "g")).composioOwn?.env;
    host.people.setBot(BIA, "anas", ANA, true);
    expect(await bridge("bia-chat")).toMatchObject({ AS: BIAS });
    requester["ana-chat"] = BIA;
    expect(await bridge("ana-chat"), "Bia inside Ana's private chat").toBeUndefined();
    requester.room = ANA;
    expect(host.handOnFor("room", "g")).toBe(ANA);
  });

  it("goes to nobody who was deactivated", async () => {
    const { host, disabled } = await setup();
    await host.people.ensureAppsAccess(BIA, "bia@acme.test");
    disabled.add(BIA);
    expect(host.handOnFor("room", "g")).toBeNull();
  });
});

describe("whether an engine started ahead may carry a person's own apps", () => {
  it("answers as a turn of theirs would mount them: Ana yes on her bot, Bia no until she has apps and allows it, nobody once deactivated", async () => {
    const { host, disabled } = await setup();
    const turnMounts = async (botId: string, threadId: string) => Boolean((await host.appsIntegrations({ id: botId, name: botId }, threadId, "g")).composioOwn);
    expect(host.ownAppsServe(ANA, "anas")).toBe(true);
    expect(await turnMounts("anas", "ana-chat")).toBe(true);
    expect(host.ownAppsServe(BIA, "bias"), "Bia has connected nothing").toBe(false);
    expect(host.ownAppsServe(BIA, "anas"), "nor does Ana's bot serve her").toBe(false);
    await host.people.ensureAppsAccess(BIA, "bia@acme.test");
    expect(host.ownAppsServe(BIA, "anas"), "Ana's bot is not Bia's until Bia allows it").toBe(false);
    host.people.setBot(BIA, "anas", ANA, true);
    expect(host.ownAppsServe(BIA, "anas")).toBe(true);
    host.people.setBot(ANA, "anas", ANA, false);
    expect(host.ownAppsServe(ANA, "anas"), "Ana took her own bot away").toBe(false);
    expect(await turnMounts("anas", "ana-chat")).toBe(false);
    host.people.setBot(ANA, "anas", ANA, true);
    disabled.add(ANA);
    expect(host.ownAppsServe(ANA, "anas"), "deactivated").toBe(false);
    expect(await turnMounts("anas", "ana-chat")).toBe(false);
  });
});
