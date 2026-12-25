import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { Audience } from "../audience.ts";
import type { AppConfig } from "../config.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { personKey } from "../person-key.ts";
import { createPersonMcp, type HeldMcp } from "./person-mcp-view.ts";
import { createTeamConnectionsHost } from "./team-connections-host.ts";

const ADA = personKey({ id: "", email: "ada@acme.test" });
const BEN = personKey({ id: "", email: "ben@acme.test" });
const AUDIENCES: Record<string, Audience> = { "ada-chat": `member:${ADA}`, "ben-chat": `member:${BEN}`, "room-chat": "room:launch" };
const URL_NOTES = "https://notes.example/mcp";
const BOT = { id: "shared", name: "Shared" };

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-person-mcp-"));
  const cfg = { mcpServers: { notes: { type: "http", url: URL_NOTES, headers: { Authorization: "" }, enabled: true } } as Record<string, unknown> } as unknown as AppConfig;
  const active = new Set([ADA, BEN]);
  const owners = new Set([ADA, BEN]);
  const onBot: Record<string, unknown> = { notes: { type: "http", url: URL_NOTES } };
  const requester: Record<string, string> = { "ada-chat": ADA, "ben-chat": BEN };
  const connections = createTeamConnectionsHost({
    team: { id: "team-acme-1", name: "Acme" }, dataDir, cfg: () => cfg, adminOrigin: null, harnessUrl: "http://127.0.0.1:1",
    audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", requester: (threadId) => requester[threadId] ?? null,
    server: {
      available: () => true, manages: () => false, active: (person) => active.has(person), mayConnect: (person) => owners.has(person), canChat: () => true, granted: () => true, botOwner: () => ADA, bots: () => [],
    },
    mint: () => "token", mcpOAuth: new McpOAuthManager({ file: join(dataDir, "mcp-oauth.json") }),
    botMcp: () => ({ notes: { type: "http", url: URL_NOTES, headers: { Authorization: "Bearer the-company's-own" } } }), isOwnerLive: () => true, composio: {} as never,
  });
  connections.scopes.set("mcp", "notes", "person");
  for (const [person, email] of [[ADA, "ada@acme.test"], [BEN, "ben@acme.test"]] as const) {
    connections.people.putKey(person, email, "notes", { url: URL_NOTES, header: "Authorization", value: `Bearer ${email}-key` });
    connections.people.setBot(person, "shared", ADA, true);
  }
  const view = createPersonMcp({ connections, audienceOf: (threadId) => AUDIENCES[threadId] ?? "team", stored: (name) => cfg.mcpServers?.[name], onlyHers: () => true, mounted: () => onBot });
  return { connections, view, cfg, active, owners, onBot };
}

const held = (answer: HeldMcp | { refused: string }): HeldMcp => { if ("refused" in answer) throw new Error(`refused: ${answer.refused}`); return answer; };
const headersOf = (answer: HeldMcp) => ("headers" in answer.spec ? answer.spec.headers : {});

describe("a server each person connects, from where no turn of theirs is running", () => {
  it("is hers alone: her own key in her own chat, never the company's, and Ben's chat is his", async () => {
    const { view } = setup();
    const adas = held(await view.forViewer(BOT, "ada-chat", ADA, "notes"));
    expect(headersOf(adas)).toEqual({ Authorization: "Bearer ada@acme.test-key" });
    expect(adas.holds()).toBe(true);
    const bens = held(await view.forViewer(BOT, "ben-chat", BEN, "notes"));
    expect(headersOf(bens)).toEqual({ Authorization: "Bearer ben@acme.test-key" });
  });

  it("refuses another person, a room and no one, whoever asks", async () => {
    const { view } = setup();
    expect(await view.forViewer(BOT, "ada-chat", BEN, "notes")).toEqual({ refused: "not-yours" });
    expect(await view.forViewer(BOT, "ben-chat", ADA, "notes")).toEqual({ refused: "not-yours" });
    expect(await view.forViewer(BOT, "room-chat", ADA, "notes")).toEqual({ refused: "not-yours" });
    expect(await view.forViewer(BOT, "ada-chat", null, "notes")).toEqual({ refused: "not-yours" });
  });

  it("closes once she disconnects it, even in the middle of a click", async () => {
    const { view, connections } = setup();
    const adas = held(await view.forViewer(BOT, "ada-chat", ADA, "notes"));
    connections.people.deleteKey(ADA, "notes");
    expect(adas.holds()).toBe(false);
    expect(await view.forViewer(BOT, "ada-chat", ADA, "notes")).toEqual({ refused: "disconnected" });
    expect(held(await view.forViewer(BOT, "ben-chat", BEN, "notes")).holds()).toBe(true);
  });

  it.each([
    ["she is deactivated", ({ active }: ReturnType<typeof setup>) => active.delete(ADA)],
    ["the server is the company's again", ({ connections }: ReturnType<typeof setup>) => connections.scopes.set("mcp", "notes", "team")],
    ["she lost the permission to have connections of her own", ({ owners }: ReturnType<typeof setup>) => owners.delete(ADA)],
    ["the bot's owner took the server off the bot", ({ onBot }: ReturnType<typeof setup>) => delete onBot.notes],
    ["she took the bot away from her connections", ({ connections }: ReturnType<typeof setup>) => connections.people.setBot(ADA, "shared", ADA, false)],
  ])("closes once %s", async (_why, change) => {
    const everything = setup();
    const adas = held(await everything.view.forViewer(BOT, "ada-chat", ADA, "notes"));
    change(everything);
    expect(adas.holds()).toBe(false);
    expect(await everything.view.forViewer(BOT, "ada-chat", ADA, "notes")).toEqual({ refused: "no-access" });
  });

  it("has no row for a server that was never on the bot", async () => {
    const { view } = setup();
    expect(await view.forViewer(BOT, "ada-chat", ADA, "crm")).toEqual({ refused: "no-access" });
  });

  it("does not send her key to an address it was not saved for", async () => {
    const { view, cfg } = setup();
    const adas = held(await view.forViewer(BOT, "ada-chat", ADA, "notes"));
    cfg.mcpServers!.notes = { type: "http", url: "https://elsewhere.example/mcp", headers: { Authorization: "" }, enabled: true };
    expect(adas.holds()).toBe(false);
    expect(await view.forViewer(BOT, "ada-chat", ADA, "notes")).toEqual({ refused: "disconnected" });
  });

  it("gives a turn of hers the server it was mounted with, and a turn of no one's nothing", async () => {
    const { view } = setup();
    const turn = await view.forTurn(BOT, "ada-chat", "g", "notes");
    expect(turn?.person).toBe(ADA);
    expect(turn && "headers" in turn.spec ? turn.spec.headers : {}).toEqual({ Authorization: "Bearer ada@acme.test-key" });
    expect(turn?.holds()).toBe(true);
    expect(await view.forTurn(BOT, "room-chat", "g", "notes")).toBeNull();
  });
});
