// A poll's call to one of its bot's MCP servers, through the real connections: a server started by a command, and one at
// an address.
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ToolScope } from "../../shared/tool-scope.ts";
import { createChatAppsMcp, type ChatAppsMcpOAuth, type ChatAppsMcpStore } from "../chat-apps-mcp.ts";
import { createChatApps } from "../chat-apps.ts";
import type { McpServerSpec } from "../contracts.ts";
import { MAX_POLL_BYTES } from "../event-channels/poll-run.ts";
import { usePlainFetchInTests } from "../safe-fetch.ts";
import type { BotRecord } from "../store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { type FakeHttpMcpOptions, startFakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { createChannelMcp } from "./event-channel-mcp.ts";

usePlainFetchInTests();
const FAKE_APP = join(import.meta.dirname, "..", "testing", "fake-stdio-app-server.ts");
const cleanup: (() => unknown)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const undo of cleanup.splice(0).reverse()) await undo(); });

const LIST = { name: "list_orders", inputSchema: { type: "object" } };
const WORD = "palavra-sintetica";

async function world(options: FakeHttpMcpOptions = {}, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-mcp-")), pid = join(dir, "pid");
  cleanup.push(() => removeTempDir(dir));
  const fake = await startFakeHttpMcp({ tools: [LIST], callResult: () => ({ content: [], structuredContent: { data: [{ id: 1 }] } }), ...options });
  cleanup.push(() => fake.close());
  const at = {
    scope: undefined as ToolScope | undefined, full: true, saved: [] as string[], own: [] as string[], enabled: true, token: null as string | null, prepared: 0,
    /** What a key kept in the Vault adds, once the servers were prepared. */
    key: undefined as string | undefined,
  };
  const bot = () => ({ id: "b", name: "Bia", threadId: "t", ...(at.scope ? { toolScope: at.scope } : {}) }) as unknown as BotRecord;
  const stored = (): Record<string, Record<string, unknown>> => ({
    orders: { url: fake.url, enabled: at.enabled },
    board: { command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_APP], env: { FAKE_APP_CARDS: "1", FAKE_APP_PID: pid, ...env }, enabled: true },
  });
  const mounted = (): Record<string, McpServerSpec> => Object.fromEntries(Object.entries(stored()).filter(([, one]) => one.enabled).map(([name, { enabled: _enabled, ...spec }]) =>
    [name, ("url" in spec ? { type: "http", ...spec, headers: at.key && at.prepared ? { "x-key": at.key } : {} } : spec) as unknown as McpServerSpec]));
  const store = { bot: (id: string) => (id === "b" ? bot() : undefined), botByThread: () => bot(), groupByThread: () => undefined, messagesFor: () => [], projectBotForTask: () => bot() } as unknown as ChatAppsMcpStore;
  const apps = createChatApps({ store: store as never, dataDir: dir, sweeps: false, references: () => [] });
  const oauth: ChatAppsMcpOAuth = { authState: () => (at.token ? "signed-in" : "none"), accessToken: async () => at.token, requireSignIn: () => {} };
  const mcp = createChatAppsMcp({ store, apps, storedServers: stored, mountedServers: mounted, oauth, startupProbes: false, log: () => {} });
  cleanup.push(() => { mcp.close(); apps.close(); });
  const rows: { tool?: string; summary?: string; decision: string }[] = [];
  const channelMcp = createChannelMcp({
    bot: (id) => store.bot(id), servers: mounted, ownOf: () => at.own, full: () => at.full, saved: (_bot, server, tool) => at.saved.includes(`${server}:${tool}`),
    prepare: async () => { at.prepared++; }, open: mcp.openServerAlone, decide: (row) => { rows.push(row); },
  });
  const ask = (call: { server: string; tool: string; args?: object } = { server: "orders", tool: "list_orders" }, signal = new AbortController().signal) => channelMcp.ask("ch_1", "b", { kind: "mcp", ...call }, "2026-12-23", signal);
  const alive = () => { try { process.kill(Number(readFileSync(pid, "utf8")), 0); return true; } catch { return false; } };
  return { at, fake, mcp, channelMcp, ask, rows, alive, started: () => existsSync(pid) };
}
const BOARD = { server: "board", tool: "list_cards" };

describe("a poll that calls an MCP server of its bot", () => {
  it("hands over what the tool answers, structured or as JSON text, with the cursor in its arguments", async () => {
    const one = await world();
    expect(await one.ask({ server: "orders", tool: "list_orders", args: { since: "@cursor", limit: 5 } })).toEqual({ data: [{ id: 1 }] });
    expect(one.fake.calls).toEqual([{ name: "list_orders", arguments: { since: "2026-12-23", limit: 5 } }]);
    const text = await world({ callResult: () => ({ content: [{ type: "text", text: "[{\"id\":2}]" }] }) });
    expect(await text.ask()).toEqual([{ id: 2 }]);
    const prose = await world({ callResult: () => ({ content: [{ type: "text", text: `Two orders, ${WORD}` }] }) });
    await expect(prose.ask()).rejects.toMatchObject({ why: "not-json" });
  });

  it("uses the key of the Vault, read before each round, and the company's sign-in", async () => {
    const keyed = await world({ requireHeader: { name: "x-key", value: "vault-key" } });
    keyed.at.key = "vault-key";
    expect(await keyed.ask()).toEqual({ data: [{ id: 1 }] });
    expect(keyed.at.prepared).toBe(1);
    const signed = await world({ acceptBearer: (sent) => sent === "Bearer company-token" });
    await expect(signed.ask()).rejects.toMatchObject({ why: "denied" });
    signed.at.token = "company-token";
    expect(await signed.ask()).toEqual({ data: [{ id: 1 }] });
  });

  it("calls nothing the bot could not use by itself, says which in the decisions, and starts no server for it", async () => {
    const one = await world(), refused = async (why = "call-refused") => { await expect(one.ask()).rejects.toMatchObject({ why }); };
    one.at.scope = { allow: ["mcp:orders:get_order"] } as ToolScope;
    await refused();
    one.at.scope = undefined;
    one.at.full = false;
    await refused();
    one.at.saved = ["orders:another"];
    await refused();
    one.at.full = true;
    one.at.own = ["orders"];
    await refused();
    one.at.own = [];
    one.at.enabled = false;
    await refused();
    one.at.enabled = true;
    await expect(one.ask({ server: "orders", tool: "delete_order" })).rejects.toMatchObject({ why: "call-refused" });
    expect([one.fake.calls, one.fake.seenHeaders]).toEqual([[], []]);
    expect(one.rows).toHaveLength(6);
    expect(one.rows.every(({ decision, tool }) => decision === "auto-denied" && (tool === "list_orders" || tool === "delete_order"))).toBe(true);
    one.at.full = false;
    one.at.saved = ["orders:list_orders"];
    expect(await one.ask()).toEqual({ data: [{ id: 1 }] });
    expect(one.rows).toHaveLength(6);
  });

  it("stops at the next round once \"Always allow\" is taken back, or while its answer is on the way to be asked for", async () => {
    const one = await world();
    one.at.full = false;
    one.at.saved = ["orders:list_orders"];
    await one.ask();
    one.at.saved = [];
    await expect(one.ask()).rejects.toMatchObject({ why: "call-refused" });
    expect(one.fake.calls).toHaveLength(1);
    const late = await world({ toolsDelayMs: 300 }), asking = late.ask().then(() => null, (error: unknown) => error);
    await vi.waitFor(() => { expect(late.fake.seenHeaders.length).toBeGreaterThan(0); });
    late.at.full = false;
    expect(await asking).toMatchObject({ why: "call-refused" });
    expect(late.fake.calls).toEqual([]);
  });

  it("takes the server's own word that a tool changes something, and needs none that it reads", async () => {
    for (const annotations of [{ readOnlyHint: false }, { readOnlyHint: true, destructiveHint: true }]) {
      const one = await world({ tools: [{ ...LIST, annotations }] as FakeHttpMcpOptions["tools"] });
      await expect(one.ask()).rejects.toMatchObject({ why: "call-refused" });
      expect(one.fake.calls).toEqual([]);
    }
    const missing = await world({ tools: [{ ...LIST, name: "get_order" }] });
    await expect(missing.ask()).rejects.toMatchObject({ why: "call-refused" });
  });

  it("keeps nothing a server says when it fails, and takes no part of an answer that is too large", async () => {
    const logged = (["log", "info", "warn", "error"] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    const cases: [FakeHttpMcpOptions, string][] = [
      [{ callError: () => ({ code: -32000, message: WORD }) }, "call-refused"], [{ callResult: () => ({ isError: true, content: [{ type: "text", text: WORD }] }) }, "call-refused"],
      [{ callResult: () => ({ content: [], structuredContent: { data: WORD + "x".repeat(MAX_POLL_BYTES) } }) }, "too-large"],
    ];
    for (const [options, why] of cases) {
      const one = await world(options), failed = await one.ask().then(() => null, (error: unknown) => error as Error & { why: string });
      expect(failed?.why).toBe(why);
      expect(String(failed?.stack) + JSON.stringify(one.rows)).not.toContain(WORD);
    }
    expect(JSON.stringify(logged.map((one) => one.mock.calls))).not.toContain(WORD);
    const gone = await world();
    await gone.fake.close();
    await expect(gone.ask()).rejects.toMatchObject({ why: "unreachable" });
  });

  it("ends the server it started when the round ends: answered, refused or out of time", async () => {
    const answered = await world({}, {});
    await expect(answered.ask(BOARD)).rejects.toMatchObject({ why: "not-json" });
    expect(answered.started()).toBe(true);
    await vi.waitFor(() => { expect(answered.alive()).toBe(false); }, { timeout: 10_000 });
    expect(answered.mcp.connections.size).toBe(0);

    const stuck = await world({}, { FAKE_APP_HANG: "1" }), late = new AbortController(), asking = stuck.ask(BOARD, late.signal).then(() => null, (error: unknown) => error);
    await vi.waitFor(() => { expect(stuck.alive()).toBe(true); }, { timeout: 20_000 });
    late.abort();
    expect(await asking).not.toBeNull();
    await vi.waitFor(() => { expect(stuck.alive()).toBe(false); }, { timeout: 10_000 });
  }, 60_000);
});

describe("what a channel is told of a server before it is on", () => {
  it("is whether its bot may use the tool, and whether it has to be started", async () => {
    const one = await world(), state = () => one.channelMcp.state("b", "orders", "list_orders");
    expect(state()).toBe("by-trust");
    one.at.full = false;
    expect(state()).toBe("asks");
    one.at.saved = ["orders:list_orders"];
    expect(state()).toBe("allowed");
    one.at.own = ["orders"];
    expect(state()).toBe("missing");
    expect([one.channelMcp.starts("b", "board"), one.channelMcp.starts("b", "orders"), one.channelMcp.starts("b", "gone"), one.channelMcp.starts("gone", "board")]).toEqual([true, false, false, false]);
    expect(one.started()).toBe(false);
  });
});
