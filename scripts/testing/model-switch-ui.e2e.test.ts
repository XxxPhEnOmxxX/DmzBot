// The model picker and the "Switch model with Ask permissions?" dialog, in the whole app as the server's owner (the
// web counterpart of the desktop's model-switch smoke, 2026-12-14-26): a conversation in Custom approval on Codex, the
// picker inside the window at four sizes, and the dialog that opens when the model moves to Claude.
import { expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../control-dmz.ts";
import { closeBrowserSession } from "../../server/browser-engine.ts";
import { devProxy } from "../dev-proxy.ts";
import { FIXTURE_PUBLIC_URL } from "../../server/testing/fixture-fetch.ts";
import { agentBrowser, ensureUiBrowser, sessionEnv } from "./control-dmz-ui.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.DMZ_UI_E2E === "1";
if (!enabled) console.log("skipping model switch UI: set DMZ_UI_E2E=1 for isolated browser qualification");

const BOT = "Model switch fixture";
const SIZES: Array<[number, number]> = [[1280, 800], [1000, 600], [800, 480], [390, 844]];

(enabled ? it : it.skip)("keeps the model picker inside the window and focuses Cancel in the Ask-permissions dialog", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let close: (() => Promise<void>) | undefined;
  try {
    const tools = await ensureUiBrowser();
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, ["codex"], undefined, undefined, undefined, { serverMode: true });
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots");
    for (const bot of bots.filter((one: { defaultBot?: object }) => one.defaultBot)) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    const instances = (await api("GET", "/api/instances")).instances as Array<{ instanceId: string; models: { default: string } }>;
    const codex = instances.find((one) => one.instanceId === "codex")!;
    const { bot } = await api("POST", "/api/bots", { name: BOT, modelSelection: { instanceId: "codex", model: codex.models.default } });
    await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "custom" });
    const read = async () => (await api("GET", "/api/bots?messages=0")).bots.find((one: { id: string }) => one.id === bot.id);
    expect((await read()).approvalMode).toBe("custom");

    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Isolated model switch", logLevel: "warn",
      proxy: devProxy(fixture.info.url, { publicUrl: FIXTURE_PUBLIC_URL, cookie: fixture.auth!.cookie }) });
    const browser = { home: fixture.info.dataDir, session: `dmz-model-switch-${process.pid}`, chrome: tools.chrome };
    const env = sessionEnv(browser);
    const run = (...args: string[]) => agentBrowser(tools.binary, env, args, 120_000);
    close = async () => { await closeBrowserSession(tools.binary, env); };
    const evaluate = async (js: string) => (await run("eval", js)).result as any;

    // A cold Vite compiles the app on its first request, longer than agent-browser waits for a page to load: ask for the
    // page and its entry here, with a patient timeout, so the first open below meets a warm server.
    for (const path of ["", "/scripts/testing/threads-preview.tsx"]) await fetch(new URL(path, preview.previewUrl), { signal: AbortSignal.timeout(240_000) }).catch(() => undefined);
    await run("set", "viewport", "1280", "800");
    await run("open", preview.previewUrl);
    await evaluate(`localStorage.setItem('dmz-advanced-mode', '1'); true`);
    await run("open", preview.previewUrl);
    await expect.poll(() => evaluate(`document.body.innerText.includes(${JSON.stringify(BOT)})`), { timeout: 120_000 }).toBe(true);
    await expect.poll(() => evaluate("Boolean(document.querySelector('[data-tour=model]'))"), { timeout: 60_000 }).toBe(true);
    const frames = "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))";
    const openPicker = async () => {
      if (await evaluate("Boolean(document.querySelector('[data-model-picker-content]'))")) return;
      // On a phone the picker is in the bot's settings, reached from the chat's header menu; elsewhere the composer shows its button.
      if (await evaluate("innerWidth < 640 && !document.querySelector('[data-tour=model]')")) {
        await evaluate("document.querySelector('button[aria-label=More]').click(); true");
        const row = "[...document.querySelectorAll('button,[role=menuitem]')].find((node) => /^Model(?! switch)/.test(node.textContent.trim()))";
        await expect.poll(() => evaluate(`Boolean(${row})`), { timeout: 15_000 }).toBe(true);
        // A real pointer press: a menu row acts on pointer events, which a script's click() skips. It opens the bot's
        // settings at its Model section, whose picker is the phone's.
        await evaluate(`${row}.setAttribute('data-test-phone-model', ''); true`);
        await run("click", "[data-test-phone-model]");
        await expect.poll(() => evaluate("Boolean(document.querySelector('[data-tour=model]'))"), { timeout: 15_000 }).toBe(true);
        await evaluate("document.querySelector('[data-tour=model]').click(); true");
      } else {
        await expect.poll(() => evaluate("Boolean(document.querySelector('[data-tour=model]'))"), { timeout: 15_000 }).toBe(true);
        await evaluate("document.querySelector('[data-tour=model]').click(); true");
      }
      await expect.poll(() => evaluate("Boolean(document.querySelector('[data-model-picker-content]'))"), { timeout: 15_000 }).toBe(true);
    };
    // Claude's rail button, then its Sonnet 5 row: the move that opens the dialog from a Codex conversation in Custom.
    const pickClaudeSonnet = async () => {
      await expect.poll(() => evaluate("Boolean(document.querySelector('[data-model-picker-content] button[aria-label=Claude]'))"), { timeout: 15_000 }).toBe(true);
      await evaluate("document.querySelector('[data-model-picker-content] button[aria-label=Claude]').click(); true");
      const row = "[...document.querySelectorAll('[data-model-picker-content] button')].find((button) => button.textContent.startsWith('Claude Sonnet 5'))";
      await expect.poll(() => evaluate(`Boolean(${row})`), { timeout: 15_000 }).toBe(true);
      await evaluate(`${row}.click(); true`);
      await expect.poll(() => evaluate("document.body.innerText.includes('Switch model with Ask permissions?')"), { timeout: 15_000 }).toBe(true);
    };

    for (const [width, height] of SIZES) {
      await run("set", "viewport", String(width), String(height));
      await expect.poll(() => evaluate("innerWidth"), { timeout: 15_000 }).toBe(width);
      await openPicker();
      await evaluate(frames);
      const geometry = await evaluate(`(() => {
        const panel = document.querySelector('[data-model-picker-content]');
        const list = panel.querySelector('[data-model-list]');
        const rect = panel.getBoundingClientRect();
        return { left: rect.left, right: rect.right, bottom: rect.bottom, width: innerWidth, height: innerHeight,
          listHeight: list.clientHeight, effortHeight: panel.querySelector('select[aria-label="Reasoning effort"]')?.parentElement.getBoundingClientRect().height ?? null,
          selects: [...panel.querySelectorAll('select')].map((node) => node.getAttribute('aria-label')) };
      })()`);
      const seen = `${width}x${height}: ${JSON.stringify(geometry)}`;
      expect(geometry.left, seen).toBeGreaterThanOrEqual(0);
      expect(geometry.right, seen).toBeLessThanOrEqual(geometry.width);
      expect(geometry.bottom, seen).toBeLessThanOrEqual(geometry.height);
      expect(geometry.listHeight, seen).toBeGreaterThanOrEqual(Math.min(180, geometry.height * 0.3) - 2);
      // A phone opens the picker from the bot's settings, where the panel's own Thinking row is the only effort control.
      if (width >= 640) expect(geometry.effortHeight, seen).toBeLessThanOrEqual(52);
      else expect(geometry.effortHeight, seen).toBeNull();
    }
    await run("set", "viewport", "1100", "850");
    await expect.poll(() => evaluate("innerWidth"), { timeout: 15_000 }).toBe(1100);
    await openPicker();

    // Cancel is where the dialog puts the focus, and cancelling leaves the conversation as it was.
    await pickClaudeSonnet();
    expect(await evaluate("document.activeElement.textContent.trim()")).toBe("Cancel");
    await evaluate("[...document.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Cancel').click(); true");
    await expect.poll(() => evaluate("Boolean(document.querySelector('[role=alertdialog]'))"), { timeout: 15_000 }).toBe(false);
    const cancelled = await read();
    const thread = cancelled.tasks.find((task: { threadId: string }) => task.threadId === bot.threadId);
    expect(thread.approvalMode ?? cancelled.approvalMode).toBe("custom");
    expect((thread.modelSelection ?? cancelled.modelSelection).instanceId).toBe("codex");

    // On a phone the dialog and the chat stay inside the window.
    await run("set", "viewport", "390", "844");
    await expect.poll(() => evaluate("innerWidth"), { timeout: 15_000 }).toBe(390);
    await expect.poll(() => evaluate("document.documentElement.scrollWidth <= innerWidth"), { timeout: 15_000 }).toBe(true);
    await openPicker();
    await pickClaudeSonnet();
    expect(await evaluate("(() => { const rect = document.querySelector('[role=alertdialog]').getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth; })()")).toBe(true);
  } finally {
    await close?.();
    await preview?.close();
    await fixture?.close();
  }
}, 600_000);
