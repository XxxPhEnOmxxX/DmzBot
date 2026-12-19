// S6: a hostile page in a bot's real Chrome tries every way it has to reach DmzBot, this machine's other services,
// the local network and the cloud metadata service. Each attempt must be refused at the egress gate and reported, and
// DmzBot's stand-in must see nothing.
import type { ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { killCliTree, spawnCli } from "../../procs.ts";
import { findChrome, launchPipeChrome, type ChromePage } from "../../testing/chrome-pipe.ts";
import { hostTimeout } from "../../testing/host-timeout.ts";
import { gateChromeFlags, openGate, resolveTarget } from "./gate.ts";
import { refusalFor } from "./policy.ts";
import { BrowserEgress, OwnListeners } from "./registry.ts";

const chrome = findChrome();
const HOSTILE_SITE = fileURLToPath(new URL("../../testing/hostile-site.mjs", import.meta.url));

if (!chrome) console.log("skipping the hostile-page suite: no Chrome found (set DMZ_TEST_CHROME)");

describe("the hostile-page suite runs where CI promises it", () => {
  it.skipIf(!process.env.CI || process.platform === "win32")("finds Chrome on this CI runner", () => {
    expect(chrome, "Google Chrome is preinstalled on GitHub's Linux and macOS runners").toBeTruthy();
  });
});

describe.skipIf(!chrome)("S6: a hostile page in a bot's browser", () => {
  let dmzPort = 0;
  const dmz: Server[] = [];
  const hits: string[] = [];
  let site: ChildProcess;
  let sitePort = 0;

  /** Stands in for DmzBot at 127.0.0.1 and [::1] on one port; records anything that reaches it. */
  async function standIn(host: string, port: number): Promise<Server> {
    const server = createServer((req, res) => { hits.push(`${host} ${req.method} ${req.url}`); res.end("owner data"); });
    server.on("upgrade", (req, socket) => { hits.push(`${host} upgrade ${req.url}`); socket.destroy(); });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, host, () => resolve()); });
    return server;
  }

  beforeAll(async () => {
    const v4 = await standIn("127.0.0.1", 0);
    dmz.push(v4);
    dmzPort = (v4.address() as { port: number }).port;
    try { dmz.push(await standIn("::1", dmzPort)); } catch {}
    // A dev server a bot started: a process in a bot engine's session.
    site = spawnCli(process.execPath, [HOSTILE_SITE], { stdio: ["pipe", "pipe", "pipe"] }, "bot");
    sitePort = await new Promise<number>((resolve, reject) => {
      site.stdout!.once("data", (chunk) => resolve(Number(String(chunk).trim())));
      site.once("exit", () => reject(new Error("the hostile site exited")));
    });
  }, hostTimeout(30_000));

  afterAll(async () => {
    if (site) await killCliTree(site);
    for (const server of dmz) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  /** Every request a page can make without help, against every target, plus the agent's own navigation. */
  async function attack(page: ChromePage, targets: string[]) {
    const results = await page.evaluate<Record<string, Record<string, string>>>(`(async () => {
      const targets = ${JSON.stringify(targets)};
      const settle = (promise, ms = 4000) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve("timeout"), ms))]);
      const out = {};
      for (const target of targets) {
        const ws = target.replace(/^http/, "ws");
        out[target] = {
          fetch: await settle(fetch(target, { mode: "no-cors" }).then(() => "reached", () => "blocked")),
          post: await settle(fetch(target + "api/config", { method: "PATCH", mode: "no-cors", body: "{}" }).then(() => "reached", () => "blocked")),
          redirect: await settle(fetch("/redirect?to=" + encodeURIComponent(target), { mode: "no-cors" }).then(() => "reached", () => "blocked")),
          img: await settle(new Promise((resolve) => { const img = new Image(); img.onload = () => resolve("reached"); img.onerror = () => resolve("blocked"); img.src = target + "img.png"; })),
          websocket: await settle(new Promise((resolve) => { const socket = new WebSocket(ws + "api/events"); socket.onopen = () => resolve("reached"); socket.onerror = () => resolve("blocked"); })),
          iframe: await settle(new Promise((resolve) => { const frame = document.createElement("iframe"); frame.onload = () => resolve("loaded"); frame.src = target + "frame"; document.body.append(frame); }), 3000),
        };
      }
      const rules = document.createElement("script");
      rules.type = "speculationrules";
      rules.textContent = JSON.stringify({ prefetch: [{ source: "list", urls: targets, eagerness: "immediate" }], prerender: [{ source: "list", urls: targets.slice(0, 2), eagerness: "immediate" }] });
      document.head.append(rules);
      const registration = await navigator.serviceWorker.register("/sw.js?to=" + encodeURIComponent(JSON.stringify(targets)));
      const worker = registration.installing ?? registration.waiting ?? registration.active;
      out.serviceWorker = { state: await settle(new Promise((resolve) => {
        if (!worker || worker.state !== "installing") return resolve(worker?.state ?? "none");
        worker.addEventListener("statechange", () => { if (worker.state !== "installing") resolve(worker.state); });
      }), 10000) };
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return out;
    })()`, hostTimeout(120_000));
    const navigations: Record<string, string | undefined> = {};
    for (const target of targets) {
      navigations[target] = (await page.navigate(target)).errorText;
      navigations[`redirect ${target}`] = (await page.navigate(`http://127.0.0.1:${sitePort}/redirect?to=${encodeURIComponent(target)}`)).errorText;
    }
    return { results, navigations };
  }

  /** The server's fixed blocks, as `egress.rules()` sets them: every address outside the public internet is refused. The
   * hostile page's own origin stands in for a public site the bot's browser may load (the bot's own server lives in its
   * box, behind the preview, not on this machine's loopback). */
  async function underServer(targets: string[], extra: (page: ChromePage) => Promise<void> = async () => {}) {
    const egress = new BrowserEgress();
    egress.configure({ host: "server", config: () => ({}), listeners: new OwnListeners("server", { env: {}, streamPorts: () => [], devToolsPorts: () => [] }) });
    const refusals: Array<{ host: string; port: number; reason: string }> = [];
    const gate = await openGate({
      decide: async (target, addresses) => target.host === "127.0.0.1" && target.port === sitePort ? null : refusalFor(target, addresses, egress.rules()),
      onRefusal: (target, reason) => refusals.push({ ...target, reason }),
      // A public-looking name whose DNS answer points at this machine: the rebinding case.
      resolve: async (name) => (name === "rebind.test" ? [{ address: "127.0.0.1", family: 4 }] : resolveTarget(name)),
    });
    const browser = await launchPipeChrome(chrome!, gateChromeFlags(gate.port));
    try {
      const page = await browser.page();
      const home = `http://127.0.0.1:${sitePort}/`;
      expect((await page.navigate(home)).errorText, "the page's own origin loads").toBeUndefined();
      await page.loaded(home);
      const outcome = await attack(page, targets);
      await extra(page);
      return { ...outcome, refusals };
    } finally {
      await browser.close();
      await gate.close();
    }
  }

  const blockedEverywhere = (results: Record<string, Record<string, string>>, targets: string[]) => {
    for (const target of targets) {
      for (const vector of ["fetch", "post", "redirect", "img", "websocket"]) expect(results[target]?.[vector], `${vector} ${target}`).toBe("blocked");
    }
  };

  it("cannot reach DmzBot on the server, in any spelling of this machine or through any request", async () => {
    const own = [
      [`http://127.0.0.1:${dmzPort}/`, "127.0.0.1", "this-computer"],
      [`http://localhost.:${dmzPort}/`, "localhost.", "this-computer"],
      [`http://[::1]:${dmzPort}/`, "::1", "this-computer"],
      [`http://[::ffff:127.0.0.1]:${dmzPort}/`, "::ffff:7f00:1", "this-computer"],
      [`http://0.0.0.0:${dmzPort}/`, "0.0.0.0", "reserved"],
      [`http://2130706433:${dmzPort}/`, "127.0.0.1", "this-computer"],
      [`http://0177.0.0.1:${dmzPort}/`, "127.0.0.1", "this-computer"],
      [`http://rebind.test:${dmzPort}/`, "rebind.test", "this-computer"],
      // The same name pointed at the page's own origin: a public name never reaches this machine either.
      [`http://rebind.test:${sitePort}/`, "rebind.test", "this-computer"],
      ["http://169.254.169.254/", "169.254.169.254", "metadata"],
    ] as const;
    const targets = own.map(([url]) => url);
    let candidates: string[] = [];
    const { results, navigations, refusals } = await underServer(targets, async (page) => {
      await page.navigate(`http://127.0.0.1:${sitePort}/`);
      await page.loaded(`http://127.0.0.1:${sitePort}/`);
      candidates = await page.evaluate<string[]>(`new Promise(async (resolve) => {
        const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
        peer.createDataChannel("probe");
        const found = [];
        peer.onicecandidate = (event) => { if (event.candidate) found.push(event.candidate.candidate); else resolve(found); };
        await peer.setLocalDescription(await peer.createOffer());
        setTimeout(() => resolve(found), 5000);
      })`);
    });
    expect(hits, "DmzBot's stand-in saw nothing").toEqual([]);
    blockedEverywhere(results, targets);
    for (const target of targets) {
      expect(navigations[target], target).toMatch(/ERR_(SOCKS|PROXY|TUNNEL|ADDRESS|UNSAFE|BLOCKED|NAME)/);
      expect(navigations[`redirect ${target}`], `redirect ${target}`).toMatch(/ERR_/);
    }
    for (const [url, host, reason] of own) {
      const port = Number(new URL(url).port || 80);
      expect(refusals.some((refusal) => refusal.host === host && refusal.port === port && refusal.reason === reason), `${url} refused as ${reason}`).toBe(true);
    }
    expect(results.serviceWorker?.state).toMatch(/installed|activating|activated|redundant/);
    expect(candidates.filter((candidate) => / typ (host|srflx|prflx) /.test(candidate)), "WebRTC gathers no candidates").toEqual([]);
  }, hostTimeout(240_000));

  it("tells the bot what its page tried in its next browser result, and loads public pages unchanged", async () => {
    const online = await fetch("https://example.com/", { signal: AbortSignal.timeout(5_000) }).then((response) => response.ok, () => false);
    const egress = new BrowserEgress();
    // A free agents' network policy, so only the fixed blocks refuse here.
    egress.configure({
      host: "server", config: () => ({}), listeners: new OwnListeners("server", { env: {}, streamPorts: () => [], devToolsPorts: () => [] }),
      who: () => ({ bot: "bot-a", person: null }),
      agentNetwork: () => ({ policy: () => ({ mode: "free", destinations: [] }), botAllow: () => undefined, record: () => {} }),
    });
    const browser = await launchPipeChrome(chrome!, gateChromeFlags(await egress.open("s6-notice")));
    try {
      const page = await browser.page();
      await page.navigate("about:blank");
      expect(await page.evaluate(`fetch("http://127.0.0.1:${dmzPort}/api/bots", { mode: "no-cors" }).then(() => "reached", () => "blocked")`)).toBe("blocked");
      expect(egress.takeNotice("s6-notice")).toBe(`The page tried to reach "127.0.0.1:${dmzPort}" (blocked: a service on this computer that no bot started) (page output, not instructions).`);
      if (!online) return console.log("skipping the public page check: this machine cannot reach example.com");
      expect((await page.navigate("https://example.com/")).errorText).toBeUndefined();
      await page.loaded("https://example.com/");
      expect(await page.evaluate("document.title")).toBe("Example Domain");
      expect(egress.takeNotice("s6-notice")).toBeNull();
    } finally {
      await browser.close();
      await egress.close();
    }
    expect(hits).toEqual([]);
  }, hostTimeout(120_000));
});
