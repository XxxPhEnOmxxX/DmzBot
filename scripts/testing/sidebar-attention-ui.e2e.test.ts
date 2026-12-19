// The Active Threads popover stays inside the window: inside the open sidebar, ending with the header's buttons; on its
// button in the avatar column; and whole on a phone. It opens only on a server with no inbox, which the preview fixture says.
import { expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../control-dmz.ts";
import { closeBrowserSession } from "../../server/browser-engine.ts";
import { agentBrowser, ensureUiBrowser, sessionEnv } from "./control-dmz-ui.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.DMZ_UI_E2E === "1";
if (!enabled) console.log("skipping sidebar attention UI: set DMZ_UI_E2E=1 for isolated browser qualification");

const BOT = "Sidebar attention fixture";
const BUTTON = `[...document.querySelectorAll('button[aria-label]')].find((button) => button.getAttribute('aria-label').startsWith('Active Threads'))`;
// Null until the popover holds the unread thread and has stopped moving: the empty menu exists before the first read.
const MEASURE = `(async () => {
  const measure = () => {
    const title = [...document.querySelectorAll('span')].find((node) => node.textContent.trim() === 'Active Threads' && node.closest('div.absolute'));
    if (!title) return null;
    const menu = title.closest('div.absolute');
    const rows = [...menu.querySelectorAll('button')].filter((row) => (row.getAttribute('aria-label') || '').includes(${JSON.stringify(BOT)})).length;
    if (rows === 0) return null;
    const rect = menu.getBoundingClientRect(), button = ${BUTTON}.getBoundingClientRect(), sidebar = document.querySelector('[data-sidebar]').getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, rows, titleLeft: title.getBoundingClientRect().left,
      buttonLeft: button.left, buttonBottom: button.bottom, sidebarLeft: sidebar.left, sidebarWidth: sidebar.width, buttonsRight: document.querySelector('[data-sidebar-top-buttons]').getBoundingClientRect().right, viewport: innerWidth, height: innerHeight };
  };
  const before = measure();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const after = measure();
  return before && after && Math.abs(before.left - after.left) < 0.1 && Math.abs(before.top - after.top) < 0.1 && Math.abs(before.width - after.width) < 0.1 ? after : null;
})()`;

(enabled ? it : it.skip)("opens the Active Threads popover inside the window, wide and at 390px", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let close: (() => Promise<void>) | undefined;
  try {
    const tools = await ensureUiBrowser();
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    const { bot } = await api("POST", "/api/bots", { name: BOT, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
    // One turn nobody watches leaves its thread unread: the attention list's one row.
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "Reply once, then stay idle" });
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((one: { id: string }) => one.id === bot.id)
      ?.tasks.find((task: { threadId: string }) => task.threadId === bot.threadId)?.unread, { timeout: 60_000 }).toBe(true);
    preview = await mountPreview(fixture, { entry: "/scripts/testing/sidebar-attention-preview.tsx", route: "/__sidebar-attention.html", title: "Isolated sidebar attention", logLevel: "warn" });
    const browser = { home: fixture.info.dataDir, session: `dmz-attention-${process.pid}`, chrome: tools.chrome };
    const env = sessionEnv(browser);
    const run = (...args: string[]) => agentBrowser(tools.binary, env, args, 120_000);
    close = async () => { await closeBrowserSession(tools.binary, env); };
    const evaluate = async (js: string) => (await run("eval", js)).result as any;

    const open = async (width: number, height: number, density: "comfortable" | "icons") => {
      await run("set", "viewport", String(width), String(height));
      await run("open", `${preview!.previewUrl}?density=${density}`);
      await evaluate(`localStorage.setItem('dmz-advanced-mode', '1'); true`);
      await run("open", `${preview!.previewUrl}?density=${density}`);
      await expect.poll(() => evaluate(`Boolean(${BUTTON})`), { timeout: 120_000 }).toBe(true);
      await evaluate(`${BUTTON}.click(); true`);
      let measured: any = null;
      await expect.poll(async () => Boolean(measured = await evaluate(MEASURE)), { timeout: 30_000 }).toBe(true);
      expect(measured.viewport, density).toBe(width);
      expect(measured.rows, "the one unread thread").toBe(1);
      // w-72, except beside an open sidebar from md up: then it leaves 16px on each side of the sidebar's own width.
      const beside = width >= 768 && density === "comfortable";
      expect(measured.width).toBeCloseTo(beside ? Math.min(288, measured.sidebarWidth - 32) : 288, 0);
      expect(measured.left, "inside the left edge").toBeGreaterThanOrEqual(-0.5);
      expect(measured.right, "inside the right edge").toBeLessThanOrEqual(width + 0.5);
      expect(measured.bottom, "inside the bottom edge").toBeLessThanOrEqual(measured.height + 0.5);
      expect(measured.titleLeft).toBeGreaterThanOrEqual(-0.5);
      expect(measured.top, "below its button").toBeGreaterThanOrEqual(measured.buttonBottom - 0.5);
      return measured;
    };

    const wide = await open(1280, 800, "comfortable");
    expect(wide.sidebarWidth, "the open sidebar").toBeGreaterThan(200);
    expect(wide.right, "ends with the header's buttons").toBeCloseTo(wide.buttonsRight, 0);
    expect(wide.left, "inside the sidebar").toBeGreaterThanOrEqual(wide.sidebarLeft);
    expect(wide.right).toBeLessThan(wide.sidebarLeft + wide.sidebarWidth);

    const icons = await open(1280, 800, "icons");
    expect(icons.sidebarWidth).toBeCloseTo(80, 0);
    expect(icons.left, "on the button's left edge").toBeCloseTo(icons.buttonLeft, 0);
    expect(icons.top, "directly below the button").toBeCloseTo(icons.buttonBottom + 4, 0);

    await open(390, 844, "comfortable");
  } finally {
    await close?.();
    await preview?.close();
    await fixture?.close();
  }
}, 600_000);
