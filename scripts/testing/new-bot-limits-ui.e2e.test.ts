// "New bot with limits…" in the real app, as a person whose profile only lets them make bots: found in the ＋ menu, filled
// with the browser's own mouse and keys, made closed, and what was closed stays so for them. On a wide window and a phone.
// Run with DMZ_UI_E2E=1 (or with the pinned browser already installed). Screenshots go to DMZ_LIMITS_SHOTS when it is set.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { startFakeConnectedApps } from "../../server/testing/fake-connected-apps.ts";
import { FIXTURE_PUBLIC_URL } from "../../server/testing/fixture-fetch.ts";
import { startIdentityServer, type IdentityServer } from "../../server/testing/identity-server.ts";
import { devProxy } from "../dev-proxy.ts";
import { ensureUiBrowser, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import type { HeadlessPage } from "./headless-chrome.ts";
import { mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { OPEN_BOT_LIST } from "./studio-page.ts";

const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));
if (!enabled) console.info("skipping the New bot with limits UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

type Bot = { id: string; name: string } & Record<string, unknown>;
const has = (selector: string) => `Boolean(document.querySelector(${JSON.stringify(selector)}))`;
const WINDOW = "[data-new-bot-limits-window]";

(enabled ? it : it.skip)("whoever only makes bots makes one already closed, wide and on a phone", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const profile = mkdtempSync(join(tmpdir(), "dmz-limits-chrome-")), apps = await startFakeConnectedApps();
  let server: IdentityServer | undefined, preview: MountedPreview | undefined, page: HeadlessPage | undefined;
  try {
    apps.connected.slack = true;
    server = await startIdentityServer({ ...apps.env }, { mcpServers: { crm: { command: process.execPath, args: ["--version"], enabled: true } } });
    const owner = server.ownerCookie(), member = server.cookieFor(["bots.create"]);
    const api = async (who: string, method: string, path: string, body?: unknown) => {
      const { status, body: answer } = await server!.answer(method, path, who, {}, body);
      expect(status, `${method} ${path}: ${JSON.stringify(answer).slice(0, 200)}`).toBeLessThan(300);
      return answer as Record<string, any>;
    };
    await api(owner, "PUT", "/api/resource-grants/app/slack", { scope: "all" });
    await api(owner, "PUT", "/api/resource-grants/mcp/crm", { scope: "all" });
    const bots = async () => (await api(member, "GET", "/api/bots?messages=0")).bots as Bot[];
    const saved = async (name: string) => ((await api(owner, "GET", "/api/bots?messages=0")).bots as Bot[]).find((bot) => bot.name === name)!;
    for (const bot of await bots()) if (bot.defaultBot) await api(member, "PATCH", `/api/bots/${bot.id}`, { welcomed: true });

    preview = await mountPreview({ info: { url: `http://127.0.0.1:${server.port()}` } }, {
      entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "New bot with limits", logLevel: "warn",
      proxy: devProxy(`http://127.0.0.1:${server.port()}`, { publicUrl: FIXTURE_PUBLIC_URL, cookie: member }),
    });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const shot = async (name: string) => { if (process.env.DMZ_LIMITS_SHOTS) writeFileSync(join(process.env.DMZ_LIMITS_SHOTS, `${name}.png`), await capture()); };
    const open = async (width: number, height: number) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      await send("Page.navigate", { url: preview!.previewUrl });
    };
    /** The middle of what `find` gives, once it stops moving, where it is what the pointer would touch. */
    const click = async (find: string) => {
      let last = "", at: { x: number; y: number } | null = null;
      try {
      await expect.poll(async () => {
        at = await evaluate(`(() => {
          const element = ${find};
          element?.scrollIntoView({ block: "nearest" });
          const rect = element?.getBoundingClientRect();
          if (!rect) return null;
          const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
          return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
        })()`);
        const now = JSON.stringify(at), same = at !== null && now === last;
        last = now;
        return same;
      }, { timeout: 20_000, interval: 120, message: `${find} in reach of the pointer` }).toBe(true);
      } catch (cause) {
        // Says why it was out of reach: absent, off screen, covered or still moving.
        const seen = await evaluate(`(() => {
          const element = ${find}, rect = element?.getBoundingClientRect(), corner = document.querySelector("[data-phone-corner]"), list = document.querySelector("[data-sidebar]");
          const over = rect && document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return JSON.stringify({ width: innerWidth, found: !!element, at: rect && [rect.left, rect.top], over: over?.outerHTML.slice(0, 200), corner: corner && [corner.getAttribute("aria-label"), corner.getAttribute("aria-expanded")], list: list?.getBoundingClientRect().left, lang: document.documentElement.lang, buttons: [...(list?.querySelectorAll("button[aria-label]") ?? [])].slice(0, 6).map((one) => one.getAttribute("aria-label")) });
        })()`);
        throw new Error(`${find} out of reach of the pointer: ${seen}`, { cause });
      }
      for (const [type, buttons] of [["mousePressed", 1], ["mouseReleased", 0]] as const) await send("Input.dispatchMouseEvent", { type, ...at!, button: "left", clickCount: 1, buttons });
    };
    const one = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
    const labelled = (label: string, within: string) => `[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((button) => (button.getAttribute("aria-label") ?? button.textContent) === ${JSON.stringify(label)})`;
    const key = async (name: string, code: number, modifiers = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code, modifiers }); };
    const ask = async (menu = "New or share") => {
      await until(has('[data-rail="list"], [data-phone-corner]'), 300_000);
      await until(OPEN_BOT_LIST, 20_000);
      await click(one(`button[aria-label="${menu}"]`));
      await until(has("[data-new-bot-limits]"), 10_000);
    };
    const filled = async () => { await until(has("[data-limit-app=slack]"), 20_000); expect(await evaluate(`document.activeElement === ${one(`${WINDOW} input`)}`)).toBe(true); };

    await open(1440, 900);
    await ask();
    expect(await evaluate(`[...document.querySelectorAll("[data-new-bot], [data-new-bot-limits]")].map((item) => item.textContent)`)).toEqual(["New bot", "New bot with limits…"]);
    await shot("1-menu");
    await click(one("[data-new-bot-limits]"));
    await filled();
    const before = (await bots()).length;
    await shot("2-window");
    // The keyboard stays in the window: back from its first field is its last button in use.
    await key("Tab", 9, 8);
    expect(await evaluate("document.activeElement.textContent")).toBe("Cancel");
    await key("Tab", 9);
    await send("Input.insertText", { text: "Cashier" });
    await click(labelled("Off", "[data-limit-app=slack]"));
    await click(labelled("Read", "[data-limit-app=gmail]"));
    await click(labelled("Let this bot use crm", WINDOW));
    await click(labelled("Computer and browser", WINDOW));
    await shot("3-chosen");
    expect((await bots()).length, "nothing exists while it is being chosen").toBe(before);
    await click(labelled("Create bot", WINDOW));
    await until(`!${has(WINDOW)}`, 20_000);
    const cashier = await saved("Cashier");
    expect(cashier).toMatchObject({ computer: "off", mcpServers: [], connectorScopes: { apps: { gmail: "read", googlecalendar: "write", outlook: "write", email: "write" } } });
    expect(cashier.connectorScopes).not.toHaveProperty("apps.slack");
    expect((await server.answer("PATCH", `/api/bots/${cashier.id}`, member, {}, { computer: "browser" })).status).toBe(403);
    await until(`document.body.textContent.includes("Cashier")`, 20_000);
    await shot("4-made");

    // On a phone, in the language with the longest words and the light skin: the whole window is within the screen, every
    // name is read whole, and given up it leaves no bot.
    await api(member, "POST", "/api/identity/me/language", { language: "pt-br" });
    await evaluate('localStorage.setItem("dmz-skin", "daylight")');
    await open(390, 844);
    await ask("Criar ou compartilhar");
    await click(one("[data-new-bot-limits]"));
    await filled();
    await shot("5-phone");
    expect(await evaluate(`(() => { const window_ = ${one(WINDOW)}, box = window_.getBoundingClientRect(); return [box.left >= 0, box.right <= innerWidth, box.top >= 0, box.bottom <= innerHeight, [...window_.querySelectorAll("button, input")].every((control) => control.getBoundingClientRect().right <= box.right)]; })()`)).toEqual([true, true, true, true, true]);
    expect(await evaluate(`[...document.querySelectorAll("[data-limit-app] > span:not(:has(*))")].filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent)`)).toEqual([]);
    await key("Escape", 27);
    await until(`!${has(WINDOW)}`, 10_000);
    expect((await bots()).length).toBe(before + 1);
  } finally {
    page?.close();
    await page?.exited(10_000);
    await preview?.close();
    await server?.stop();
    await apps.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}, 900_000);
