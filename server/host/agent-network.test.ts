import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkAgentConnection, type AgentNetwork } from "../agent-network/policy.ts";
import { openBoxEgressGate } from "../bot-box/egress-gate.ts";
import { TurnResources } from "../turn-resources.ts";
import { createAgentNetworkHost } from "./agent-network.ts";
import { createTurnActors } from "./turn-actor.ts";

const ANA = `p_${"a".repeat(22)}`;
const TOKEN = `dmz_t0_${"a1".repeat(24)}`;
const NOW = new Date("2026-12-14T12:00:00Z");

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dmz-agent-network-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A server with bot-a in a turn Ana asked for, on thread-1, holding browser session-a. */
function serverWith(options: { policy?: AgentNetwork; networkAllow?: string[] } = {}) {
  const dataDir = tempDir();
  const actors = createTurnActors({ lines: () => [{ id: "m1", role: "user", sender: { id: ANA } }], root: () => undefined, handedFor: () => undefined });
  actors.directTurn("thread-1", "gen-1", { generations: new Set(), messageId: "m1" }, {});
  const active = new Map([["thread-1", "gen-1"]]);
  const resources = new TurnResources();
  expect(resources.claim("browser:session-a", { threadId: "thread-1", generation: "gen-1" })).toBe(true);
  const host = createAgentNetworkHost({
    dataDir, now: () => NOW,
    config: () => (options.policy ? { agentNetwork: options.policy } : {}),
    bot: (id) => (id === "bot-a" ? { networkAllow: options.networkAllow } : undefined),
    actorOf: (threadId, generation) => actors.turnActorOf(threadId, generation),
    activeGeneration: (threadId) => active.get(threadId),
    holder: (session) => resources.holder(`browser:${session}`),
    botOfTurn: (turn) => (turn.threadId === "thread-1" ? "bot-a" : null),
  });
  if (!host) throw new Error("no agent network host in server mode");
  return { host, dataDir, resources, active };
}

/** The box's egress gate as botBox opens it in server mode, the process token of bot-a's thread-1 known to the broker. */
async function boxGate(network: NonNullable<ReturnType<typeof createAgentNetworkHost>>["box"]) {
  const upstream = createServer((socket) => { socket.on("error", () => {}); });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise<void>((resolve) => upstream.close(() => resolve())));
  const socketPath = process.platform === "win32" ? `\\\\.\\pipe\\dmz-agent-network-${process.pid}-${Math.random().toString(36).slice(2)}` : join(tempDir(), "e.sock");
  const opened = await openBoxEgressGate({
    socketPath, fixedBlocks: true, blocked: (address) => address !== "127.0.0.1", decide: async () => null,
    resolve: async () => [{ address: "127.0.0.1", family: 4 }],
    identify: (token) => (token === TOKEN ? { botId: "bot-a", threadId: "thread-1" } : null),
    agentNetwork: () => network,
  });
  cleanup.push(() => opened.close());
  const port = (upstream.address() as AddressInfo).port;
  const connectTo = (host: string) => new Promise<{ status: string; blocked: string | null }>((resolve, reject) => {
    const auth = `Basic ${Buffer.from(`dmz:${TOKEN}`).toString("base64")}`;
    const socket = connect(opened.socketPath, () => socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\nProxy-Authorization: ${auth}\r\n\r\n`));
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      if (!buffer.includes("\r\n\r\n")) return;
      socket.destroy();
      resolve({ status: /^HTTP\/1\.1 (\d{3})/.exec(buffer)?.[1] ?? "malformed", blocked: /X-Dmz-Blocked: (\S+)/.exec(buffer)?.[1] ?? null });
    });
    socket.once("error", reject);
  });
  return { port, connectTo };
}

/** What BrowserEgress asks at each new connection of a session in server mode (registry.ts `admit`). */
function browserConnects(browser: NonNullable<ReturnType<typeof createAgentNetworkHost>>["browser"], session: string, target: { host: string; port: number }) {
  return checkAgentConnection(target, browser.who?.(session) ?? null, browser.agentNetwork?.() ?? null);
}

describe("the agents' network wiring in server mode (2026-12-13-05's minimal wiring)", () => {
  it("Livre by default: a box connection and a browser connection of a bot in a turn pass, recorded with the bot and who asked", async () => {
    const { host } = serverWith();
    const box = await boxGate(host.box);
    expect(await box.connectTo("api.exemplo.com")).toEqual({ status: "200", blocked: null });
    const browser = browserConnects(host.browser, "session-a", { host: "www.exemplo.com", port: 443 });
    expect(browser.allow).toBe(true);
    if (browser.allow) browser.reached();
    await expect.poll(async () => (await host.log.list({ limit: 10 })).destinations.map(({ host: name, port, bot, person }) => ({ host: name, port, bot, person })).sort((a, b) => a.host.localeCompare(b.host))).toEqual([
      { host: "api.exemplo.com", port: box.port, bot: "bot-a", person: ANA },
      { host: "www.exemplo.com", port: 443, bot: "bot-a", person: ANA },
    ]);
  });

  it("with the policy as a list, a destination outside it is refused in the box and in the browser, and nothing is recorded", async () => {
    const { host } = serverWith({ policy: { mode: "allowlist", destinations: ["api.exemplo.com"] } });
    const box = await boxGate(host.box);
    expect(await box.connectTo("other.exemplo.com")).toEqual({ status: "403", blocked: "outside-policy" });
    expect(browserConnects(host.browser, "session-a", { host: "other.exemplo.com", port: 443 })).toEqual({ allow: false, reason: "outside-policy" });
    expect((await box.connectTo("api.exemplo.com")).status).toBe("200");
    expect((await host.log.list({ limit: 10 })).destinations).toEqual([]);
  });

  it("the bot's own list narrows Livre for its box and its browser", async () => {
    const { host } = serverWith({ networkAllow: ["api.exemplo.com"] });
    const box = await boxGate(host.box);
    expect(await box.connectTo("other.exemplo.com")).toEqual({ status: "403", blocked: "outside-bot-list" });
    expect(browserConnects(host.browser, "session-a", { host: "other.exemplo.com", port: 443 })).toEqual({ allow: false, reason: "outside-bot-list" });
  });

  it("reads the policy at each new connection", async () => {
    let policy: AgentNetwork | undefined;
    const resources = new TurnResources();
    resources.claim("browser:session-a", { threadId: "thread-1", generation: "gen-1" });
    const reread = createAgentNetworkHost({
      ...baseDeps(tempDir()), config: () => (policy ? { agentNetwork: policy } : {}),
      holder: (session) => resources.holder(`browser:${session}`), botOfTurn: () => "bot-a",
    })!;
    expect(browserConnects(reread.browser, "session-a", { host: "other.exemplo.com", port: 443 }).allow).toBe(true);
    policy = { mode: "allowlist", destinations: [] };
    expect(browserConnects(reread.browser, "session-a", { host: "other.exemplo.com", port: 443 })).toEqual({ allow: false, reason: "outside-policy" });
  });

  it("a process between turns, or a browser no turn holds now, is still its bot's, with nobody as who asked", async () => {
    const { host, resources, active } = serverWith();
    expect(host.browser.who?.("session-a")).toEqual({ bot: "bot-a", person: ANA, threadId: "thread-1" });
    expect(host.box.personOf("thread-1")).toBe(ANA);
    resources.release({ threadId: "thread-1", generation: "gen-1" });
    active.delete("thread-1");
    expect(host.browser.who?.("session-a")).toEqual({ bot: "bot-a", person: null, threadId: "thread-1" });
    expect(host.box.personOf("thread-1")).toBeNull();
    expect(host.browser.who?.("session-never-held")).toBeNull();
    resources.claim("browser:session-a", { threadId: "thread-unknown", generation: "gen-9" });
    expect(host.browser.who?.("session-a"), "a turn of no known bot holds it").toBeNull();
  });

  it("keeps the destinations log in the data folder and prunes it at start", () => {
    const dataDir = tempDir();
    const folder = join(dataDir, "agent-network-destinations");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "2026-01.ndjson"), "");
    writeFileSync(join(folder, "2026-12.ndjson"), "");
    createAgentNetworkHost({ ...baseDeps(dataDir) });
    expect(readdirSync(folder).sort()).toEqual(["2026-12.ndjson"]);
  });
});

describe("a denial reaches the Audit log (2026-12-14-28)", () => {
  function audited(options: { networkAllow?: string[]; policy?: AgentNetwork } = {}) {
    const record = vi.fn();
    const host = createAgentNetworkHost({
      ...baseDeps(tempDir()), record, config: () => (options.policy ? { agentNetwork: options.policy } : {}),
      bot: () => ({ name: "Scout", networkAllow: options.networkAllow }), personId: (key) => (key === ANA ? "u-ana" : null),
    });
    const connect = (hostName: string, person: string | null = ANA) => checkAgentConnection({ host: hostName, port: 443 }, { bot: "bot-a", person }, host.box.source);
    return { host, record, connect };
  }

  it("one line per bot, person, destination and reason, with how many times, after the window", () => {
    vi.useFakeTimers();
    cleanup.push(() => { vi.useRealTimers(); });
    const { record, connect } = audited({ policy: { mode: "allowlist", destinations: ["ok.example.com"] } });
    for (let i = 0; i < 3; i += 1) connect("evil.example.com");
    connect("other.example.com", null);
    expect(record).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(record.mock.calls.map(([entry]) => entry)).toEqual([
      { actor: "u-ana", event: "agents.network-denied", details: { bot: "Scout", botId: "bot-a", host: "evil.example.com", port: 443, reason: "outside-policy", count: 3 } },
      { actor: "system", event: "agents.network-denied", details: { bot: "Scout", botId: "bot-a", host: "other.example.com", port: 443, reason: "outside-policy", count: 1 } },
    ]);
    connect("evil.example.com");
    vi.advanceTimersByTime(60_000);
    expect(record).toHaveBeenCalledTimes(3);
    expect(record.mock.lastCall![0].details.count).toBe(1);
  });

  it("the bot's own list is a reason too, and flush writes what is waiting once", () => {
    const { host, record, connect } = audited({ networkAllow: ["ok.example.com"] });
    connect("evil.example.com");
    host.flush();
    host.flush();
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.lastCall![0].details).toMatchObject({ reason: "outside-bot-list", count: 1 });
  });

  it("records nothing for what passes", () => {
    const { host, record, connect } = audited();
    connect("ok.example.com");
    host.flush();
    expect(record).not.toHaveBeenCalled();
  });
});

function baseDeps(dataDir: string) {
  return {
    dataDir, now: () => NOW, config: () => ({}), bot: () => undefined, actorOf: () => null,
    activeGeneration: () => undefined, holder: () => undefined, botOfTurn: () => null,
  };
}
