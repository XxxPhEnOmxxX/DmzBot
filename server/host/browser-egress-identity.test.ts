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

/** What the gate answers a SOCKS5 CONNECT to 93.184.216.34:80: 0 let through, 2 refused by rule. */
async function connectThrough(port: number): Promise<number> {
  const socket = connect(port, "127.0.0.1");
  try {
    await once(socket, "connect");
    socket.write(Buffer.from([5, 1, 0]));
    await once(socket, "data");
    socket.write(Buffer.from([5, 1, 0, 1, 93, 184, 216, 34, 0, 80]));
    const [reply] = await once(socket, "data") as [Buffer];
    return reply[1]!;
  } finally {
    socket.destroy();
  }
}

describe("a bot's browser on the built-in engine, in server mode", () => {
  it("lets through the connections of the turn that holds it, as its bot's and its person's", async () => {
    vi.stubEnv("DMZ_MODE", "server");
    vi.spyOn(ChromeLauncher.prototype, "binary").mockResolvedValue({ path: "/fake/chrome", identity: FAKE_IDENTITY, product: FAKE_IDENTITY.product, source: "named" } as never);
    const page = createServer((_req, res) => res.end("ok"));
    await once(page.listen(0, "127.0.0.1"), "listening");
    cleanups.push(() => new Promise((done) => page.close(done)));
    const site = await openPublicSite((page.address() as AddressInfo).port);
    cleanups.push(() => site.close());
    const dataDir = mkdtempSync(join(tmpdir(), "egress-identity-"));
    cleanups.push(() => removeTempDir(dataDir));

    const cfg = { features: { browser: true }, browserEngine: { engine: "chrome", egress: { proxy: site.proxy } } } as unknown as AppConfig;
    const bot = { id: "scout", name: "scout", browser: true };
    const turn = { threadId: "thread-1", generation: "gen-1" };
    const resources = new TurnResources();
    const active = new Map([[turn.threadId, turn.generation]]);
    // Wired as server/index.ts wires it.
    const agentNetwork = createAgentNetworkHost({
      serverMode: true, dataDir, config: () => cfg, bot: () => bot as never, actorOf: () => "p_ana",
      activeGeneration: (threadId) => active.get(threadId), holder: (session) => resources.holder(`browser:${session}`), botOfTurn: () => bot.id,
    })!;
    const host = createBrowserHost({
      cfg, store: () => ({ bots: [bot], bot: () => bot, botByThread: () => bot }) as unknown as Pick<Store, "bots" | "bot" | "botByThread">,
      turnResources: resources, activeInternalGenerationByThread: active, mintInternalCapability: () => "capability-token",
      DESKTOP_MANAGED: false, PORT: 4100, agentNetwork: agentNetwork.browser,
    });
    cleanups.push(() => host.browserRuntime.closeAll());

    const browser = (await host.browserIntegration(bot.id, undefined, turn))!;
    await host.browserRuntime.agentRpc(browser.session, browser.spec, "tools/call", { name: "agent_browser_status", arguments: {} }, () => {
      expect(resources.claim(`browser:${browser.session}`, turn)).toBe(true);
    });
    expect(gates).toHaveLength(1);
    expect(await connectThrough(gates[0]!)).toBe(0);
  });
});
