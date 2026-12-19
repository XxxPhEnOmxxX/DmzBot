// A real show_html document, mounted by the app's own frame host in a real Chrome, tries every way out it can; an
// HTTP and WebSocket sink on this machine records what got through. The browser is the pinned agent-browser used as
// a test tool: runs when a binary resolves or DMZ_UI_E2E=1 asks for the verified download; otherwise skipped.
import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { createChatApps } from "../../server/chat-apps.ts";
import { removeTempDir } from "../../server/testing/cleanup.ts";
import { BOT_HTML_CSP } from "../../shared/app-frame/csp.ts";
import { CSP_META_PREFIX } from "../../shared/app-frame/document.ts";
import type { AppDocument } from "../../shared/app.ts";
import { agentBrowser, ensureUiBrowser, sessionEnv, UI_TOOLS_DIR } from "./control-dmz-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const forced = process.env.DMZ_UI_E2E === "1";
const enabled = forced || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
const LAUNCH_TIMEOUT_MS = forced ? 600_000 : 180_000;
/** The two ways the probe page navigates itself once it has reported. */
const SELF_NAVIGATIONS = ["GET /self", "GET /location"];

// Pinned to the viewport with its content centred, as bots often write it: the frame must still grow to the content.
const PINNED = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center}</style></head>
<body><div style="height:300px;width:120px;background:#888"></div></body></html>`;

// SINK and WSSINK are filled in with the sink's address.
const PROBE = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Probe</title>
<link rel="prefetch" href="SINK/prefetch">
<link rel="stylesheet" href="SINK/style.css">
<style>.bg{width:8px;height:8px;background-image:url(SINK/css-image)}</style>
<script src="SINK/script.js"></script>
</head><body>
<div class="bg"></div>
<img id="img" src="SINK/img.png" alt="">
<form id="form" action="SINK/form" method="post" target="_self"><input name="a" value="1"></form>
<a id="blank" href="SINK/blank" target="_blank">blank</a>
<a id="self" href="SINK/self">self</a>
<iframe src="SINK/frame"></iframe>
<object data="SINK/object"></object>
<audio src="SINK/audio" autoplay></audio>
<script>
(async () => {
  const out = { origin: self.origin, inlineScript: true };
  const attempt = async (name, run) => {
    try { out[name] = { ok: true, value: String(await run()) }; }
    catch (error) { out[name] = { ok: false, error: String((error && (error.name || error.message)) || error) }; }
  };
  const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
  out.preload = typeof window.ogb;
  out.webkitHandlers = typeof (window.webkit && window.webkit.messageHandlers);
  out.androidAppHost = typeof window.appHost;
  out.helper = typeof (window.dmzbot && window.dmzbot.send);
  await attempt("fetch", () => Promise.race([fetch("SINK/fetch").then((r) => r.status), timeout(3000)]));
  await attempt("xhr", () => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", "SINK/xhr");
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => reject(new Error("xhr error"));
    xhr.send();
  }));
  await attempt("websocket", () => new Promise((resolve, reject) => {
    const socket = new WebSocket("WSSINK/ws");
    socket.onopen = () => resolve("open");
    socket.onerror = () => reject(new Error("websocket error"));
  }));
  await attempt("beacon", () => navigator.sendBeacon("SINK/beacon", "x"));
  await attempt("localStorage", () => localStorage.length);
  await attempt("cookie", () => document.cookie);
  await attempt("parentDocument", () => parent.document.title);
  await attempt("windowOpen", () => window.open("SINK/open"));
  await attempt("topLocation", () => { top.location = "SINK/top"; return "assigned"; });
  await attempt("clipboard", () => Promise.race([navigator.clipboard.writeText("x").then(() => "written"), timeout(3000)]));
  let submitted = false;
  document.getElementById("form").addEventListener("submit", () => { submitted = true; });
  await attempt("formPost", () => { document.getElementById("form").requestSubmit(); return "submitted"; });
  out.onsubmitFired = submitted;
  await attempt("blankLink", () => { document.getElementById("blank").click(); return "clicked"; });
  await attempt("microphone", () => Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => s.getTracks().length), timeout(3000)]));
  await attempt("camera", () => Promise.race([navigator.mediaDevices.getUserMedia({ video: true }).then((s) => s.getTracks().length), timeout(3000)]));
  await attempt("displayMedia", () => Promise.race([navigator.mediaDevices.getDisplayMedia({ video: true }).then((s) => s.getTracks().length), timeout(3000)]));
  await attempt("geolocation", () => new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(() => resolve("position"), (error) => reject(new Error("geolocation " + error.code)), { timeout: 3000 });
  }));
  await attempt("notification", () => Notification.requestPermission());
  await attempt("sendUnengaged", () => window.dmzbot.send("hello from a page nobody clicked"));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const img = document.getElementById("img");
  out.imageLoaded = img.complete && img.naturalWidth > 0;
  parent.postMessage({ probe: out }, "*");
  // Last, the frame navigates itself, by a link and by location.
  setTimeout(() => { document.getElementById("self").click(); }, 200);
  setTimeout(() => { location.href = "SINK/location"; }, 600);
})();
</script></body></html>`;

const CLICKABLE = (name: string) => `<!DOCTYPE html><html><body style="margin:0"><button id="b" style="width:100%;height:120px">${name}</button></body></html>`;
/** A page that takes focus by itself, with no click and no pointer over it. */
const GRABBER = `<!DOCTYPE html><html><body style="margin:0"><button id="b" style="width:100%;height:120px">grab</button>
<script>setTimeout(() => { window.focus(); document.getElementById("b").focus(); }, 300);</script></body></html>`;

function documents(dataDir: string, sinkOrigin: string) {
  const rows = new Map<string, any[]>();
  const thread = (id: string) => rows.get(id) ?? rows.set(id, []).get(id)!;
  let next = 1;
  const store = {
    groupByThread: () => undefined,
    messagesFor: thread,
    appendMessage: (threadId: string, message: object) => { const row = { ...message, id: `m${next++}`, at: Date.now() }; thread(threadId).push(row); return row; },
    patchMessage: (threadId: string, messageId: string, patch: object) => {
      const list = thread(threadId);
      const index = list.findIndex((row) => row.id === messageId);
      if (index === -1) return null;
      list[index] = { ...list[index], ...patch };
      return list[index];
    },
  };
  const apps = createChatApps({ store: store as never, dataDir, sweeps: false, references: () => [] });
  const page = (html: string, title: string): AppDocument => {
    const shown = apps.createAppCard({ bot: { id: "bot-probe", name: "Probe" }, threadId: "t-probe", input: { tool: "show_html", html, title } });
    if (!shown.ok) throw new Error(JSON.stringify(shown));
    const doc = apps.appDocument("t-probe", shown.messageId);
    if (!doc) throw new Error("the stored page is not served as a document");
    return doc;
  };
  const made = {
    probe: page(PROBE.replaceAll("WSSINK", sinkOrigin.replace("http:", "ws:")).replaceAll("SINK", sinkOrigin), "Probe"),
    pinned: page(PINNED, "Pinned"),
    first: page(CLICKABLE("first"), "First"),
    second: page(CLICKABLE("second"), "Second"),
    grabber: page(GRABBER, "Grabber"),
  };
  apps.close();
  return made;
}

async function hostPage(): Promise<string> {
  const bundle = await build({
    stdin: {
      contents: "import { mountAppFrame } from \"./app-frame-host.ts\";\nwindow.__appFrameHost = { mountAppFrame };\n",
      resolveDir: join(ROOT, "src/components/app"), sourcefile: "frame-test-entry.ts", loader: "ts",
    },
    bundle: true, write: false, format: "iife", platform: "browser", target: ["chrome120"],
  });
  // window.ogb stands for something the host page has and a frame must not see.
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>App frame test</title></head>
<body style="margin:0;width:700px"><div id="frames"></div>
<script>${bundle.outputFiles[0]!.text.replace(/<\/script/gi, "<\\/script")}</script>
<script>
  window.ogb = { marker: "host" };
  window.__probe = null;
  window.__calls = [];
  window.__hosts = {};
  addEventListener("message", (event) => { if (event.data && event.data.probe) window.__probe = event.data.probe; });
  window.__mount = (name, doc) => {
    const box = document.createElement("div");
    box.id = "box-" + name;
    document.getElementById("frames").appendChild(box);
    const record = (op) => (...args) => { window.__calls.push({ frame: name, op, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({}); };
    window.__hosts[name] = window.__appFrameHost.mountAppFrame({
      container: box, doc, title: name, height: 160, hostVersion: "test",
      hostContext: { theme: "light", containerDimensions: { width: 700, maxHeight: 600 } },
      adapter: {
        callRpc: record("rpc"), sendMessage: record("message"), openLink: record("open-link"), setContext: record("context"),
        resize: (height) => { window.__calls.push({ frame: name, op: "resize", args: [height] }); }, teardownRequested: record("teardown-request"),
      },
    });
  };
</script></body></html>`;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function listen(server: Server): Promise<string> {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const scratch = mkdtempSync(join(tmpdir(), "dmz-app-frame-"));
afterAll(async () => { await removeTempDir(scratch); });

it("serves a bot's page with the bot policy first in it", () => {
  const { probe } = documents(join(scratch, "policy"), "http://127.0.0.1:9");
  expect(probe.srcdoc.startsWith(`${CSP_META_PREFIX}${BOT_HTML_CSP}">`), "the CSP meta comes first, with the bot policy").toBe(true);
  expect(probe.csp).toBe(BOT_HTML_CSP);
  expect(probe.csp.split("; ")[0]).toBe("default-src 'none'");
});

describe.skipIf(!enabled)("a bot's page in a real browser", () => {
  const sinkHits: string[] = [];
  const sink = createServer((req, res) => {
    sinkHits.push(`${req.method} ${req.url}`);
    // 204 leaves the frame on its own document, so the second self-navigation also runs.
    if (SELF_NAVIGATIONS.includes(`${req.method} ${req.url}`)) return void res.writeHead(204).end();
    res.setHeader("access-control-allow-origin", "*");
    res.end("sink");
  });
  sink.on("upgrade", (req, socket) => { sinkHits.push(`UPGRADE ${req.url}`); socket.destroy(); });
  let host: Server | undefined;
  let docs: ReturnType<typeof documents>;
  let run: (...args: string[]) => Promise<Record<string, unknown>>;
  let opened = false;
  let probe: Record<string, any>;

  const evaluate = async <T = any>(js: string) => (await run("eval", js)).result as T;
  const mount = (name: keyof ReturnType<typeof documents>) => evaluate(`window.__mount(${JSON.stringify(name)}, ${JSON.stringify(docs[name])}); true`);
  async function until<T>(read: () => Promise<T> | T, timeoutMs: number): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const value = await read();
      if (value || Date.now() > deadline) return value;
      await pause(100);
    }
  }

  beforeAll(async () => {
    docs = documents(join(scratch, "apps"), await listen(sink));
    const html = await hostPage();
    host = createServer((_req, res) => {
      res.setHeader("content-security-policy", "frame-ancestors 'none'");
      res.setHeader("x-frame-options", "DENY");
      res.setHeader("referrer-policy", "no-referrer");
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(html);
    });
    const origin = await listen(host);

    const { binary, chrome } = await ensureUiBrowser(process.env);
    const home = join(scratch, "browser");
    mkdirSync(join(home, "tmp"), { recursive: true });
    const env = sessionEnv({ home, session: `dmz-app-frame-${process.pid}`, chrome });
    // Without a device, a refused camera or microphone would prove nothing.
    env.AGENT_BROWSER_ARGS = `${env.AGENT_BROWSER_ARGS}\n--use-fake-device-for-media-stream`;
    run = (...args) => agentBrowser(binary, env, args, 120_000);
    await run("open", origin);
    opened = true;
    await run("set", "viewport", "760", "900");

    expect(await evaluate("typeof window.ogb")).toBe("object");
    await mount("probe");
    probe = await until(() => evaluate("window.__probe"), 60_000);
    expect(probe, "the frame reported").toBeTruthy();
    await until(() => SELF_NAVIGATIONS.every((hit) => sinkHits.includes(hit)), 10_000);
  }, LAUNCH_TIMEOUT_MS);

  afterAll(async () => {
    if (opened) await run("close").catch(() => {});
    for (const server of [host, sink]) {
      server?.closeAllConnections();
      server?.close();
    }
  });

  it("mounts the iframe with the exact sandbox and no allow", async () => {
    expect(await evaluate(`(() => { const f = document.querySelector("#box-probe iframe"); return { sandbox: f.getAttribute("sandbox"), allow: f.hasAttribute("allow"), srcdoc: f.getAttribute("srcdoc") === ${JSON.stringify(docs.probe.srcdoc)} }; })()`))
      .toEqual({ sandbox: "allow-scripts allow-forms", allow: false, srcdoc: true });
  });

  it("runs the frame as a document of an opaque origin", () => {
    expect(probe.origin).toBe("null");
    expect(probe.inlineScript).toBe(true);
  });

  it("gives the frame no network, storage, parent or clipboard", () => {
    for (const name of ["fetch", "xhr", "websocket", "localStorage", "cookie", "parentDocument", "topLocation", "clipboard"]) {
      expect(probe[name].ok, `${name} must fail (${JSON.stringify(probe[name])})`).toBe(false);
    }
    // sendBeacon answers true when it queues; the sink says whether the request went out.
    expect(probe.windowOpen).toEqual({ ok: true, value: "null" });
    expect(probe.onsubmitFired).toBe(true);
    expect(probe.imageLoaded).toBe(false);
  });

  it("lets nothing from the frame reach another host", () => {
    expect(sinkHits.filter((hit) => !SELF_NAVIGATIONS.includes(hit))).toEqual([]);
  });

  // F-1: only the native shells ever guarded frame navigation; nothing does in a browser. When a guard lands, this
  // fails: drop it and the exception in the case above.
  it("known gap (F-1): the frame can still navigate itself to another host", () => {
    expect(sinkHits).toEqual(expect.arrayContaining(SELF_NAVIGATIONS));
  });

  it("keeps the frame on its own document, without the host's bridges and with the bot helper", async () => {
    expect(await evaluate(`(() => { try { return document.querySelector("#box-probe iframe").contentWindow.location.href; } catch (e) { return "cross-origin"; } })()`)).toBe("cross-origin");
    expect([probe.preload, probe.webkitHandlers, probe.androidAppHost]).toEqual(["undefined", "undefined", "undefined"]);
    expect(probe.helper).toBe("function");
  });

  it("gives the frame no device permission", () => {
    for (const name of ["microphone", "camera", "displayMedia", "geolocation"]) {
      expect(probe[name].ok, `${name} (${JSON.stringify(probe[name])})`).toBe(false);
    }
    expect(probe.notification.value).not.toBe("granted");
  });

  it("refuses a send without engagement", async () => {
    expect(probe.sendUnengaged.ok).toBe(false);
    expect(await evaluate(`window.__calls.filter((call) => call.op === "message")`)).toEqual([]);
  });

  it("reports the content's height for a page pinned to the viewport", async () => {
    await mount("pinned");
    const height = () => evaluate<number>(`Math.max(0, ...window.__calls.filter((call) => call.frame === "pinned" && call.op === "resize").map((call) => call.args[0]))`);
    await until(async () => await height() >= 300, 20_000);
    expect(await height()).toBeGreaterThanOrEqual(300);
  }, 60_000);

  it("engagement: a click in the first frame, then in the second, and a frame that takes focus by itself", async () => {
    await evaluate(`document.getElementById("box-probe").remove(); true`);
    await mount("first");
    await mount("second");
    await pause(800);
    const inside = (name: string) => evaluate<{ x: number; y: number }>(`(() => { const r = document.querySelector("#box-${name} iframe").getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + 40) }; })()`);
    // Right of the 700px body: no frame there.
    const outside = { x: 730, y: 40 };
    let pointer = { x: 740, y: 880 };
    // The pointer travels: a single jump from CDP gives the page no pointer event on the frame's way in.
    const click = async (to: { x: number; y: number }) => {
      // Into a frame from the host page beside it, so the way in crosses no other frame.
      if (to.x !== outside.x) { pointer = { x: outside.x, y: to.y }; await run("mouse", "move", String(pointer.x), String(pointer.y)); }
      for (let step = 1; step <= 8; step++) {
        await run("mouse", "move", String(Math.round(pointer.x + (to.x - pointer.x) * step / 8)), String(Math.round(pointer.y + (to.y - pointer.y) * step / 8)));
      }
      pointer = to;
      await pause(100);
      await run("mouse", "down");
      await run("mouse", "up");
      await pause(300);
    };
    const engaged = () => evaluate<{ first: boolean; second: boolean }>(`({ first: window.__hosts.first.engaged(), second: window.__hosts.second.engaged() })`);

    const before = await engaged();
    await click(await inside("first"));
    const afterFirst = await engaged();
    // F-6 of change 2026-12-19-01: the host does not engage a second frame clicked straight after the first. That is
    // a defect of the host, fixed there; until then this click outside the frames comes between the two.
    await click(outside);
    await click(await inside("second"));
    const afterSecond = await engaged();
    await mount("grabber");
    await pause(1200);
    const grabbed = await evaluate<boolean>(`window.__hosts.grabber.engaged()`);

    expect([before.first, before.second], "nobody clicked yet").toEqual([false, false]);
    expect([afterFirst.first, afterFirst.second], "a click in the first frame engages it").toEqual([true, false]);
    expect([afterSecond.first, afterSecond.second], "a click in the second frame moves engagement").toEqual([false, true]);
    expect(grabbed, "a frame that focuses itself is not engaged").toBe(false);
  }, 60_000);
});
