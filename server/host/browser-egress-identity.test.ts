// Server mode: the gate of a bot's browser must know whose each connection is. Real pieces from the host down to the
// gate (createBrowserHost, ChromeEngine, LocalBackend, browserEgress, createAgentNetworkHost, TurnResources); only the
// Chrome process is a stand-in, and the page is a local server reached as a public address through the upstream proxy.
import { once } from "node:events";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChromeLauncher } from "../browser/chrome/launcher.ts";
import { FAKE_IDENTITY, FakeChrome } from "../browser/testing/fake-chrome.ts";
import type { AppConfig } from "../config.ts";
import type { Store } from "../store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { openPublicSite } from "../testing/public-site.ts";
import { memberAudience } from "../audience.ts";
import { TurnResources } from "../turn-resources.ts";
import { createAgentNetworkHost } from "./agent-network.ts";
import { createBrowserHost } from "./browser.ts";

/** The gate port each Chrome was started behind. */
const gates = vi.hoisted(() => [] as number[]);
vi.mock("../browser/chrome/launch.ts", async (original) => ({
  ...await original<typeof import("../browser/chrome/launch.ts")>(),
  launchChrome: async (options: { egressPort: number }) => {
    gates.push(options.egressPort);
    const exit = { code: 0, signal: null };
    return {
      pid: 999_999, argv: [], transport: new FakeChrome(), version: { product: FAKE_IDENTITY.product },
      exited: new Promise(() => {}), output: () => "", close: async () => exit, kill: async () => exit,
    };
  },
}));

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** What the gate answers a SOCKS5 CONNECT: 0 let through, 2 refused by rule. */
async function connectThrough(port: number, ip = "93.184.216.34"): Promise<number> {
  const socket = connect(port, "127.0.0.1");
  try {
    await once(socket, "connect");
    socket.write(Buffer.from([5, 1, 0]));
    await once(socket, "data");
    socket.write(Buffer.from([5, 1, 0, 1, ...ip.split(".").map(Number), 0, 80]));
    const [reply] = await once(socket, "data") as [Buffer];
    return reply[1]!;
  } finally {
    socket.destroy();
  }
}

type Host = ReturnType<typeof createBrowserHost>;
type Browser = NonNullable<Awaited<ReturnType<Host["browserIntegration"]>>>;

async function world() {
  vi.stubEnv("DMZ_MODE", "server");
  vi.spyOn(ChromeLauncher.prototype, "binary").mockResolvedValue({ path: "/fake/chrome", identity: FAKE_IDENTITY, product: FAKE_IDENTITY.product, source: "named" } as never);
  gates.length = 0;
  const page = createServer((_req, res) => res.end("ok"));
  await once(page.listen(0, "127.0.0.1"), "listening");
  cleanups.push(() => new Promise((done) => page.close(done)));
  const site = await openPublicSite((page.address() as AddressInfo).port);
  cleanups.push(() => site.close());
  const dataDir = mkdtempSync(join(tmpdir(), "egress-identity-"));
  cleanups.push(() => removeTempDir(dataDir));

  const cfg = {
    features: { browser: true }, browserEngine: { engine: "chrome", egress: { proxy: site.proxy } },
    browserProfiles: [{ id: "work", name: "Work" }],
  } as unknown as AppConfig;
  const bots = ["scout", "clerk"].map((id) => ({ id, name: id, browser: true }));
  const bot = (id: string) => bots.find((one) => one.id === id);
  const resources = new TurnResources();
  const active = new Map<string, string>();
  const actors = new Map<string, string>();
  const botOf = new Map<string, string>();
  const allowed = new Set<string>();
  // Wired as server/index.ts wires it.
  const agentNetwork = createAgentNetworkHost({
    serverMode: true, dataDir, config: () => cfg, bot: (id) => bot(id) as never, actorOf: (threadId) => actors.get(threadId) ?? null,
    activeGeneration: (threadId) => active.get(threadId), holder: (session) => resources.holder(`browser:${session}`),
    botOfTurn: (turn) => botOf.get(turn.threadId) ?? null, mayDrive: (person, id) => allowed.has(`${person} ${id}`),
  })!;
  const host = createBrowserHost({
    cfg, store: () => ({ bots, bot, botByThread: () => bots[0] }) as unknown as Pick<Store, "bots" | "bot" | "botByThread">,
    turnResources: resources, activeInternalGenerationByThread: active, mintInternalCapability: () => "capability-token",
    DESKTOP_MANAGED: false, PORT: 4100, agentNetwork: agentNetwork.browser,
  });
  cleanups.push(() => host.browserRuntime.closeAll());

  /** A turn of `person` with `botId` that holds the browser and uses it; the gate its Chrome went behind. */
  async function turn(person: string, botId: string, options: { profile?: string; private?: boolean; thread?: string } = {}) {
    const threadId = options.thread ?? `${person}-${botId}`;
    const owner = { threadId, generation: `${threadId}-gen` };
    active.set(threadId, owner.generation);
    actors.set(threadId, person);
    botOf.set(threadId, botId);
    const browser = (await host.browserIntegration(botId, options.profile, owner, options.private ? memberAudience(person) : undefined))!;
    const started = gates.length;
    await use(browser, () => expect(resources.claim(`browser:${browser.session}`, owner)).toBe(true));
    return { browser, gate: gates[started] ?? gates.at(-1)!, end: () => { resources.release(owner); active.delete(threadId); } };
  }
  const use = (browser: Browser, claim: () => void = () => {}) =>
    host.browserRuntime.agentRpc(browser.session, browser.spec, "tools/call", { name: "agent_browser_status", arguments: {} }, claim);

  /** A person's live view of a bot's browser, over HTTP as the app opens it. */
  async function view(person: string, botId: string, browser: Browser) {
    let ready: (id: string) => void;
    const viewerId = new Promise<string>((done) => { ready = done; });
    const server = createServer((_req, res) => {
      const write = res.write.bind(res);
      res.write = ((chunk: unknown, ...rest: never[]) => {
        const id = /"viewerId":"([^"]+)"/.exec(String(chunk))?.[1];
        if (id) ready(id);
        return write(chunk as string, ...rest);
      }) as typeof res.write;
      void host.browserLive.open({ botId, session: browser.session, spec: browser.spec, owner: person, person, isCurrent: () => true, res, resume: null, size: null, drawsSelects: false });
    });
    await once(server.listen(0, "127.0.0.1"), "listening");
    const abort = new AbortController();
    cleanups.push(() => new Promise((done) => { abort.abort(); server.closeAllConnections(); server.close(done); }));
    void fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { signal: abort.signal }).then((answer) => answer.text()).catch(() => undefined);
    const id = await viewerId;
    return (type: "take" | "release") => host.browserLive.action({ viewerId: id, botId, owner: person, body: { type, viewerId: id } });
  }
  const reached = () => agentNetwork.log.list({ limit: 50 }).destinations.map((entry) => `${entry.bot} ${entry.person}`).sort();
  return { host, turn, view, use, reached, allowed, resources };
}

/** The gate refuses this machine and the cloud's metadata whoever asks. */
async function neverLocal(gate: number) {
  expect(await connectThrough(gate, "127.0.0.1")).toBe(2);
  expect(await connectThrough(gate, "169.254.169.254")).toBe(2);
}

describe("a bot's browser on the built-in engine, in server mode", () => {
  it("lets through the connections of the turn that holds it, as its bot's and its person's", async () => {
    const { turn, reached } = await world();
    const ana = await turn("p_ana", "scout");
    expect(await connectThrough(ana.gate)).toBe(0);
    await neverLocal(ana.gate);
    expect(reached()).toEqual(["scout p_ana"]);
  });

  it("keeps two people's private conversations with one bot on separate browsers, each recorded as its own", async () => {
    const { turn, reached } = await world();
    const ana = await turn("p_ana", "scout", { private: true });
    const bia = await turn("p_bia", "scout", { private: true });
    expect(ana.browser.session).not.toBe(bia.browser.session);
    expect(ana.gate).not.toBe(bia.gate);
    expect(await connectThrough(ana.gate)).toBe(0);
    ana.end();
    expect(await connectThrough(bia.gate)).toBe(0);
    expect(reached()).toEqual(["scout p_ana", "scout p_bia"]);
    await neverLocal(ana.gate);
    await neverLocal(bia.gate);
  });

  it("answers for a profile two bots share with the bot whose turn holds it", async () => {
    const { turn, reached } = await world();
    const first = await turn("p_ana", "scout", { profile: "work" });
    expect(first.browser.spec.args?.[0]).toMatch(/^shared:/);
    expect(await connectThrough(first.gate)).toBe(0);
    first.end();
    const second = await turn("p_bia", "clerk", { profile: "work" });
    expect(second.browser.session).toBe(first.browser.session);
    expect(await connectThrough(second.gate)).toBe(0);
    expect(reached()).toEqual(["clerk p_bia", "scout p_ana"]);
    await neverLocal(second.gate);
  });

  it("lets a person who took control browse as themselves, only while they hold it and may use the bot", async () => {
    const { host, view, use, reached, allowed } = await world();
    allowed.add("p_bia clerk");
    // A browser no turn ever held: the panel opens it, on a profile both bots share.
    const browser = (await host.browserIntegration("clerk", "work", undefined))!;
    const act = await view("p_bia", "clerk", browser);
    const gate = gates.at(-1)!;
    expect(await connectThrough(gate)).toBe(2);
    await act("take");
    expect(await connectThrough(gate)).toBe(0);
    expect(reached()).toEqual(["clerk p_bia"]);
    await neverLocal(gate);
    allowed.clear();
    expect(await connectThrough(gate)).toBe(2);
    allowed.add("p_bia clerk");
    expect(await connectThrough(gate)).toBe(0);
    await act("release");
    expect(await connectThrough(gate)).toBe(2);
    await use(browser);
  });

  it("puts a turn holding the browser ahead of the person's hold, and keeps the turn's bot once both are gone", async () => {
    const { turn, view, reached, allowed } = await world();
    const ana = await turn("p_ana", "scout");
    expect(await connectThrough(ana.gate)).toBe(0);
    ana.end();
    expect(await connectThrough(ana.gate)).toBe(0);
    const act = await view("p_bia", "scout", ana.browser);
    await act("take");
    // Holding it without the right to use the bot is refused, not handed to the last turn's bot.
    expect(await connectThrough(ana.gate)).toBe(2);
    allowed.add("p_bia scout");
    expect(await connectThrough(ana.gate)).toBe(0);
    await act("release");
    expect(await connectThrough(ana.gate)).toBe(0);
    expect(reached()).toEqual(["scout null", "scout p_ana", "scout p_bia"]);
  });

  it("gives every bot, person, room and profile one session for one browser, so a gate never stands for two", async () => {
    const { host } = await world();
    const bots = ["scout", "clerk", "0b7d3f52-9a51-4c3e-8a1e-2f6f0f4d9c11"];
    const audiences = [undefined, memberAudience("p_ana"), memberAudience("p_bia"), "room:design" as const];
    const sessionKeys = new Map<string, string>();
    const keySessions = new Map<string, string>();
    for (const id of bots.slice(0, 2)) {
      for (const profile of [undefined, "work", "guest"]) {
        for (const audience of audiences) {
          const browser = (await host.browserIntegration(id, profile, undefined, audience))!;
          const key = browser.spec.args![0]!;
          expect(sessionKeys.get(browser.session) ?? key).toBe(key);
          expect(keySessions.get(key) ?? browser.session).toBe(browser.session);
          sessionKeys.set(browser.session, key);
          keySessions.set(key, browser.session);
        }
      }
    }
    // Two bots by four audiences on their own and temporary browsers, and four audiences of the one shared profile.
    expect(sessionKeys.size).toBe(2 * 4 * 2 + 4);
  });
});
