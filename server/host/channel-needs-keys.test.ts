// A key kept in a linked password manager is read only when a turn or a Test is about to use it, and is forgotten after a
// while. An entry channel asks what a bot has between turns, so "not read yet" must not read as "not there".
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import { providerToolAllowKey } from "../provider-tool-allow.ts";
import { VaultStore } from "../vault-store.ts";
import { createMcpKeys, vaultPointer } from "../vault/mcp-keys.ts";
import { createChannelNeeds } from "./channel-needs.ts";
import { createChannelMcp } from "./event-channel-mcp.ts";
import { createChannelReadiness } from "./event-channel-readiness.ts";
import { EVERY_SERVER_RELEASED } from "../testing/mcp-release.ts";
import { createMcpServersHost } from "./mcp-servers-host.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const LINKED = `linked-${"a".repeat(32)}`;
const STORED = { command: "orders-mcp", args: [], env: { KEY: vaultPointer(LINKED) } };
const BOT = { id: "ana", name: "Ana", modelSelection: { instanceId: "main" }, alwaysAllow: [providerToolAllowKey("main", "mcp__orders__read", STORED)!] };
const channel = { id: "ch_1", author: "p_1", flow: { nodes: [{ id: "w", type: "wake", needs: ["mcp:orders"], to: [{ slot: "main" }] }] }, slots: { main: { bots: ["ana"] } } } as never;

function world() {
  const data = mkdtempSync(join(tmpdir(), "dmz-channel-keys-"));
  dirs.push(data);
  const vault = new VaultStore({ dataDir: data });
  vault.grantMcpKeys("orders", [LINKED]);
  const cfg = { mcpServers: { orders: { ...STORED, enabled: true } } } as unknown as AppConfig;
  const read = vi.fn(async () => "fake-linked-value");
  const item = { bots: "all" as "all" | string[] };
  const clock = { at: 0 };
  /** One run of the server: what it has read of the linked manager lives only as long as it does. */
  function run() {
    const keys = createMcpKeys({ store: vault, linked: { fresh: async () => {}, byId: () => ({ bots: item.bots, read }) }, now: () => clock.at });
    const host = createMcpServersHost({ grants: EVERY_SERVER_RELEASED, dataDir: data, cfg: () => cfg, persist: () => {}, bots: () => [BOT], startsServers: () => true, boxed: () => false, tell: () => {}, keys, start: async () => ({ ok: true }) });
    const servers = () => host.grantSpecs(host.declared(BOT));
    const need = createChannelNeeds({ bot: () => BOT, servers, ownOf: () => [], mode: () => "ask" });
    const mcp = createChannelMcp({ bot: () => BOT as never, servers, ownOf: () => [], full: () => false, saved: () => true, prepare: async () => {}, open: () => { throw new Error("not asked here"); }, decide: () => {} });
    const { takes } = createChannelReadiness({ channels: { secret: () => "s", callSecret: () => null }, people: { permissionsOf: () => new Set() }, level: () => "chat", bot: () => ({ ready: true, owner: null }), need, tool: mcp.state, members: () => [], units: () => new Map(), respondsFor: () => false });
    return { host, need: () => need(BOT.id, "mcp:orders"), tool: () => mcp.state(BOT.id, "orders", "read"), takes: () => takes(BOT.id, channel, "main") };
  }
  return { run, read, item, clock, vault, cfg };
}

it("has the server before any turn read its key, as after a restart, and never reads the key to say so", () => {
  const one = world().run();
  expect([one.need(), one.tool(), one.takes()]).toEqual(["allowed", "allowed", true]);
});

it("keeps having it once a value a turn read is forgotten", async () => {
  const all = world(), one = all.run();
  await one.host.prepare(BOT);
  expect(all.read).toHaveBeenCalledTimes(1);
  all.clock.at += 16 * 60_000;
  expect([one.need(), one.tool(), one.takes()]).toEqual(["allowed", "allowed", true]);
  expect(one.host.mounted(BOT), "a turn still gets it only with its key read").toEqual({});
  expect(all.read).toHaveBeenCalledTimes(1);
});

it("does not have a server whose key is kept to other bots, or is no longer the server's", () => {
  const all = world(), one = all.run();
  all.item.bots = ["scout"];
  expect([one.need(), one.takes()]).toEqual(["missing", false]);
  all.item.bots = "all";
  all.vault.forgetMcpServer("orders");
  expect(one.need()).toBe("missing");
  expect(all.read).not.toHaveBeenCalled();
});
