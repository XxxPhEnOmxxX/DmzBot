import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { Audience } from "../audience.ts";
import type { AppConfig } from "../config.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKey } from "../person-key.ts";
import { providerResolvedToolAllowKey } from "../provider-tool-allow.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";
import { createToolGrants, type ToolGrantAsk } from "./tool-grants.ts";
import { ownerTestSession } from "../testing/session.ts";

const ADA = personKey({ id: "", email: "ada@acme.test" });
const BEN = personKey({ id: "", email: "ben@acme.test" });
const AUDIENCES: Record<string, Audience> = { "ada-chat": `member:${ADA}`, "ben-chat": `member:${BEN}`, "room-chat": "room:launch" };
const NOTES = { type: "http", url: "https://notes.example/mcp", headers: {}, enabled: true };
const TOOL = { server: "notes", tool: "read" };

function setup() {
  const active = new Set([ADA, BEN]);
  const chatters = new Map<string, Set<string>>([[ADA, new Set(["shared"])], [BEN, new Set(["shared"])]]);
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-tool-grants-"));
  const requester: Record<string, string> = { "ada-chat": ADA, "ben-chat": BEN, "room-chat": ADA };
  const cfg = { mcpServers: { notes: NOTES } as Record<string, unknown> } as unknown as AppConfig;
  const connections = createTeamConnectionsHost({
    team: { id: "team-acme-1", name: "Acme" },
    dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team",
    requester: (threadId) => requester[threadId] ?? null,
    server: {
      available: () => true, manages: () => false, active: (person) => active.has(person), mayConnect: () => true, canChat: (person, botId) => chatters.get(person)?.has(botId) === true,
      granted: () => true, botOwner: () => ADA, bots: () => [],
    },
    mint: () => "token", mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }),
    botMcp: () => ({}), isOwnerLive: () => true, composio: {} as never,
  });
  connections.scopes.set("mcp", "notes", "person");
  for (const [person, email] of [[ADA, "ada@acme.test"], [BEN, "ben@acme.test"]] as const) {
    connections.people.putKey(person, email, "notes", { url: NOTES.url, header: "Authorization", value: `Bearer ${email}-key` });
    connections.people.setBot(person, "shared", ADA, true);
  }
  const grants = createToolGrants({ connections, stored: (name) => cfg.mcpServers?.[name], mounted: () => ({ notes: NOTES, crm: { ...NOTES, url: "https://crm.example/mcp" } }) });
  return { connections, grants, cfg, active, chatters };
}

const ask = (threadId: string, over: Partial<ToolGrantAsk> = {}): ToolGrantAsk => ({
  botId: "shared", threadId, generation: "g", instanceId: "claude", tool: TOOL, name: "mcp__notes__read", configured: {}, lists: [], ...over,
});

describe("always allow for a server each person connects", () => {
  it("never counts a grant saved on the bot under Hermes, which would answer for everyone", () => {
    const { grants } = setup();
    const botWide = providerResolvedToolAllowKey("hermes", TOOL, "mcp__notes__read", { engineOwn: "hermesAgent", server: "notes" })!;
    const bens = grants.ask(ask("ben-chat", { instanceId: "hermes", provider: "hermesAgent", lists: [[botWide]] }));
    expect(bens.allowed).toBe(false);
  });

  const session = (email: string) => ({ kind: "session", session: { id: "", email } }) as unknown as RequestAuth;
  /** What the card offers in this person's chat, saved as that person presses it. */
  const remember = (grants: ReturnType<typeof setup>["grants"], threadId: string, email: string) => {
    const { key } = grants.ask(ask(threadId));
    expect(grants.save(session(email), "shared", key!)).toEqual({ status: 200 });
    return key!;
  };

  it("answers a call no turn makes with the same grants: the person's own, never another's, and the bot's for its own server", () => {
    const { grants } = setup();
    remember(grants, "ada-chat", "ada@acme.test");
    const saved = (server: string, person: string | null, lists: string[][] = []) => grants.saved({ botId: "shared", instanceId: "claude", tool: { server, tool: "read" }, person, configured: { crm: NOTES }, lists });
    expect([saved("notes", ADA), saved("notes", BEN), saved("notes", null)]).toEqual([true, false, false]);
    const { key } = grants.ask(ask("ada-chat", { tool: { server: "crm", tool: "read" }, name: "mcp__crm__read", configured: { crm: NOTES } }));
    expect([saved("crm", null, [[key!]]), saved("crm", null), saved("notes", null, [[key!]])]).toEqual([true, false, false]);
  });

  it("neither counts nor offers the bot's grants while the turn is held, and keeps the person's own", () => {
    const { grants } = setup();
    const crm = { tool: { server: "crm", tool: "read" }, name: "mcp__crm__read", configured: { crm: NOTES } };
    const { key } = grants.ask(ask("ada-chat", crm));
    expect(grants.ask(ask("ada-chat", { ...crm, lists: [[key!]], botGrantsOff: true }))).toEqual({ key: null, allowed: false });
    const own = remember(grants, "ada-chat", "ada@acme.test");
    expect(grants.ask(ask("ada-chat", { botGrantsOff: true }))).toEqual({ key: own, allowed: true });
  });

  it("stops asking only the person who gave it", () => {
    const { grants } = setup();
    const adas = remember(grants, "ada-chat", "ada@acme.test");
    expect(grants.ask(ask("ada-chat"))).toEqual({ key: adas, allowed: true });
    const bens = grants.ask(ask("ben-chat"));
    expect(bens.allowed).toBe(false);
    expect(bens.key).not.toBe(adas);
    expect(grants.ask(ask("ben-chat", { lists: [[adas]] })).allowed).toBe(false);
  });

  it("is saved only by the person it names", () => {
    const { grants } = setup();
    const { key } = grants.ask(ask("ada-chat"));
    expect(grants.save(session("ben@acme.test"), "shared", key!)).toEqual({ status: 403 });
    expect(grants.save(ownerTestSession(), "shared", key!)).toEqual({ status: 403 });
    expect(grants.ask(ask("ada-chat")).allowed).toBe(false);
  });

  it("leaves a key of the bot's own to the route that always saved it", () => {
    const { grants } = setup();
    expect(grants.save(session("ada@acme.test"), "shared", "provider-tool:claude:other:read:0123456789abcdef")).toBeNull();
  });

  it("offers nothing where the turn acts for no one person", () => {
    const { grants } = setup();
    expect(grants.ask(ask("room-chat"))).toEqual({ key: null, allowed: false });
  });

  it("keeps the company's server of the same name apart, both ways", () => {
    const { grants, connections } = setup();
    const own = remember(grants, "ada-chat", "ada@acme.test");
    connections.scopes.set("mcp", "notes", "team");
    const company = grants.ask(ask("ada-chat", { configured: { notes: { type: "http", url: NOTES.url, headers: {} } } }));
    expect(company.key).toMatch(/^provider-tool:/);
    expect(company.allowed).toBe(false);
    connections.scopes.set("mcp", "notes", "person");
    expect(grants.ask(ask("ada-chat", { lists: [[company.key!]] }))).toEqual({ key: own, allowed: true });
  });

  it("names the bot's servers that are each person's, for the preview", () => {
    const { grants } = setup();
    expect(grants.ownOf({ id: "shared", name: "Shared" })).toEqual(["notes"]);
  });

  it("finds the server a flattened tool name stands for", () => {
    const { grants } = setup();
    expect(Object.keys(grants.named())).toEqual(["notes"]);
  });

  it.each([
    ["she disconnects it", (c: ReturnType<typeof setup>["connections"]) => c.people.dropToolGrants("notes", ADA)],
    ["the server stops being each person's", (c: ReturnType<typeof setup>["connections"]) => c.people.dropToolGrants("notes")],
    ["the server is removed", (c: ReturnType<typeof setup>["connections"]) => c.forgetServer("notes")],
    ["she is gone", (c: ReturnType<typeof setup>["connections"]) => c.forgetPerson(ADA)],
  ])("is forgotten once %s", async (_when, gone) => {
    const { grants, connections } = setup();
    remember(grants, "ada-chat", "ada@acme.test");
    remember(grants, "ben-chat", "ben@acme.test");
    await gone(connections);
    if (connections.personMcp().includes("notes")) expect(grants.ask(ask("ada-chat")).allowed).toBe(false);
    expect(connections.people.toolGrants(ADA, "shared")).toEqual([]);
  });

  it.each([
    ["the server is the company's for this bot", ({ connections }: ReturnType<typeof setup>) => connections.scopes.set("mcp", "notes", "team")],
    ["she has no connection to it", ({ connections }: ReturnType<typeof setup>) => connections.people.deleteKey(ADA, "notes")],
    ["she is deactivated", ({ active }: ReturnType<typeof setup>) => active.delete(ADA)],
    ["she can no longer chat with the bot", ({ chatters }: ReturnType<typeof setup>) => chatters.get(ADA)!.delete("shared")],
    ["she took the bot away from her connections", ({ connections }: ReturnType<typeof setup>) => connections.people.setBot(ADA, "shared", ADA, false)],
  ])("saves nothing, and says no, when %s", (_why, change) => {
    const everything = setup();
    const { key } = everything.grants.ask(ask("ada-chat"));
    change(everything);
    expect(everything.grants.save(session("ada@acme.test"), "shared", key!)).toEqual({ status: 403 });
    expect(everything.connections.people.toolGrants(ADA, "shared")).toEqual([]);
  });

  it("keeps only a hash of how the server is set up, in a file nobody else reads", () => {
    const { grants, connections, cfg } = setup();
    cfg.mcpServers!.notes = { ...NOTES, headers: { Authorization: "Bearer not-to-be-kept" } };
    remember(grants, "ada-chat", "ada@acme.test");
    const file = join(connections.people.dir, "tool-grants.json");
    expect(readFileSync(file, "utf8")).not.toContain("not-to-be-kept");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(connections.people.held()).toContain(ADA);
  });
});
