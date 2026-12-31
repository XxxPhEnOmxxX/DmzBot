// Measures the Studio's map (docs/verification/studio.md, "Frames"): how long a bot's card takes to open with 300 nodes,
// and how the map moves with ten of them open. A production build of /studio-preview.html in a headless Chrome. It is run
// by hand, asserts nothing and is no part of the tests: the numbers mean something only on an idle machine. Linux only,
// for the CPU of Chrome's processes comes from /proc.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, preview, type InlineConfig } from "vite";
import { openHeadlessChrome, type HeadlessPage } from "./headless-chrome.ts";

const ROUNDS = 3, OPENS = 7, FRAMES = 240;
const root = fileURLToPath(new URL("../..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "dmz-studio-frames-"));
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
// Its own config, not the app's: only the preview's page is built.
const config: InlineConfig = {
  configFile: false, root, logLevel: "warn",
  resolve: { alias: { "@": join(root, "src") } },
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { outDir: join(scratch, "dist"), emptyOutDir: true, rollupOptions: { input: join(root, "studio-preview.html") } },
};

const load = () => loadavg().map((n) => n.toFixed(1)).join(" ");
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
/** CPU of all of Chrome's processes so far, in ms (ticks of 10 ms). */
const cpu = () => new Map(readdirSync("/proc").filter((one) => /^\d+$/.test(one)).flatMap((pid): [string, number][] => {
  try {
    if (!readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(scratch)) return [];
    const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").at(-1)!.split(" ");
    return [[pid, (Number(fields[11]) + Number(fields[12])) * 10]];
  } catch { return []; }
}));
const since = (before: Map<string, number>) => [...cpu()].reduce((sum, [pid, ms]) => sum + ms - (before.get(pid) ?? 0), 0);

/** From the click on "Configurar" in the bot's menu to the frame that painted the card's content. */
const OPEN = `(async () => {
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const node = [...document.querySelectorAll("[data-studio-node][data-kind=bot]")].find((one) => { const b = one.getBoundingClientRect(); return b.left > 0 && b.top > 0 && b.right < innerWidth && b.bottom < innerHeight; });
  if (!node) throw new Error("no bot on screen");
  const box = node.getBoundingClientRect();
  node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 8, clientY: box.top + 8 }));
  let item;
  // The preview writes this label itself, in every language.
  for (let i = 0; i < 120 && !item; i++) { await frame(); item = [...document.querySelectorAll("[role=menuitem]")].find((one) => one.textContent.trim() === "Configurar"); }
  if (!item) throw new Error("no Configurar in the menu");
  const start = performance.now();
  item.click();
  for (let i = 0; ; i++) {
    const inside = document.querySelector("[data-studio-open-content]");
    if (inside && inside.offsetHeight > 100 && inside.textContent.length > 20) break;
    if (i > 600) throw new Error("the card never drew");
    await frame();
  }
  await frame();
  await new Promise((r) => { const channel = new MessageChannel(); channel.port1.onmessage = r; channel.port2.postMessage(0); });
  return performance.now() - start;
})()`;

/** One wheel step a frame on a fixed path, there and back: a path that lasted a set time would go further when faster. */
const MOVE = `(async () => {
  const canvas = document.querySelector("[data-studio-canvas]"), box = canvas.getBoundingClientRect();
  const gaps = [];
  let last = await new Promise((r) => requestAnimationFrame(r));
  const start = last, from = JSON.stringify(window.studioCamera.get());
  let far = from;
  for (let step = 0; step < ${FRAMES}; step++) {
    const side = step % 120 < 60 ? 1 : -1, up = step % 60 < 30 ? 1 : -1;
    canvas.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: box.right - 40, clientY: box.bottom - 40, deltaX: 24 * side, deltaY: 16 * up }));
    const now = await new Promise((r) => requestAnimationFrame(r));
    gaps.push(now - last);
    last = now;
    if (step === 59) far = JSON.stringify(window.studioCamera.get());
  }
  gaps.sort((a, b) => a - b);
  return { fps: ${FRAMES} / ((last - start) / 1000), p95: gaps[Math.floor(gaps.length * 0.95)], worst: gaps.at(-1), moved: far !== from, open: window.studioConfig.nodes.all().size, drawn: document.querySelectorAll("[data-studio-open]").length, nodes: document.querySelectorAll("[data-studio-node]").length };
})()`;

/** Puts b0's card at one place before the map moves, so every run crosses the same part of it: a camera over an empty
 * part of the map gives frames a second that say nothing. */
const CENTRE = `(() => {
  const card = document.querySelector('[data-studio-open="bot:b0"]');
  if (!card) throw new Error("b0's card is not drawn");
  const box = card.firstElementChild.getBoundingClientRect(), view = window.studioCamera.get();
  window.studioCamera.set({ ...view, x: view.x + 480 - box.left, y: view.y + 160 - box.top });
})()`;
/** The cards on screen, to tell that two runs looked at the same scene. */
const SCENE = `JSON.stringify([...document.querySelectorAll("[data-studio-open]")].filter((one) => { const b = one.firstElementChild.getBoundingClientRect(); return b.right > 0 && b.bottom > 0 && b.left < innerWidth && b.top < innerHeight; }).map((one) => one.dataset.studioOpen.slice(4)))`;

const open = (bots: string[]) => `&open=${bots.map((bot) => `${bot}:card`).join(",")}`;
const spread = open(Array.from({ length: 10 }, (_, at) => `b${at}`));
const together = open(Array.from({ length: 10 }, (_, at) => `b${at * 25}`));
// `at` centres the map on a bot: without it the cards opened may all be off screen.
const near = "scale=0.85&at=company/unit:u0/bot:b0";
const CASES = [
  { name: "none open, 1440x900", width: 1440, height: 900, query: near },
  { name: "10 open, spread, 1440x900", width: 1440, height: 900, query: near + spread },
  { name: "10 open, same sector, 1440x900", width: 1440, height: 900, query: near + together },
  { name: "none open, 3840x2160", width: 3840, height: 2160, query: near },
  { name: "10 open, same sector, 3840x2160", width: 3840, height: 2160, query: near + together },
];

let page: HeadlessPage | undefined;
let server: Awaited<ReturnType<typeof preview>> | undefined;
try {
  await build(config);
  server = await preview({ ...config, preview: { port: 0, host: "127.0.0.1" } });
  const base = server.resolvedUrls!.local[0]!;
  page = await openHeadlessChrome(join(scratch, "chrome"));
  const { send, until } = page;
  // The page's own error, not a number that reads NaN.
  const evaluate = async (expression: string) => {
    const reply = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
    return reply.result?.value;
  };
  const size = (width: number, height: number) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const go = async (query: string, settle: number) => {
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: `${base}studio-preview.html?size=300&lang=en&${query}` });
    await until("Boolean(document.querySelector('[data-studio-canvas] [data-studio-node]'))", 60_000);
    await sleep(settle);
  };

  console.log("load", load(), (await send("Browser.getVersion")).product);
  const all: number[] = [];
  for (let round = 1; round <= ROUNDS; round++) {
    console.log(`--- round ${round}, load ${load()}`);
    await size(1440, 900);
    const opens: number[] = [];
    for (let turn = 0; turn < OPENS; turn++) {
      await go("scale=1&at=company/unit:u0/bot:b0", 1500);
      opens.push(Math.round(await evaluate(OPEN)));
    }
    all.push(...opens);
    console.log("open (ms)", opens.join(" "), "median", median(opens), "worst", Math.max(...opens));
    for (const one of CASES) {
      await size(one.width, one.height);
      await go(one.query, 4000);
      if (one.query.includes("open=")) {
        await evaluate(CENTRE);
        await sleep(2000);
        console.log("cards on screen", await evaluate(SCENE), "load", load());
      }
      const before = cpu();
      const got = await evaluate(MOVE);
      const spent = since(before) / FRAMES;
      console.log(`${one.name}: ${got.fps.toFixed(1)} fps, p95 ${got.p95.toFixed(0)} ms, worst ${got.worst.toFixed(0)} ms, CPU/frame ${spent.toFixed(0)} ms, open ${got.open} (${got.drawn} drawn), nodes ${got.nodes}, moved ${got.moved}`);
    }
  }
  console.log(`open, ${ROUNDS} rounds: median ${median(all)}, worst ${Math.max(...all)}; load ${load()}`);
} finally {
  page?.close();
  await page?.exited(10_000);
  await server?.close();
  rmSync(scratch, { recursive: true, force: true });
}
