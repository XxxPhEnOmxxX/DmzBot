import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { ENABLE_ADVANCED_UI, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { RELOAD_STUDIO, STUDIO_SHOWN, studioLook, studioMenu, studioMenuItem, studioNode, studioPress } from "./studio-page.ts";
import { fixtureApi } from "./preview-fixture.ts";
import { asOwner, previewOf } from "./ui-owner.ts";
import { stopAfterTest } from "./ui-launcher.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping Studio structure UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

type BotRecord = {
  id: string; name: string; title?: string; unitId?: string; threadId: string;
  modelSelection: { instanceId: string; model: string; effort?: string };
  tasks: Array<{ threadId: string; title: string; modelSelection?: unknown }>;
};

(enabled ? it : it.skip)("edits and arranges the organisation on the Studio without losing bots or conversations", async () => {
  let child: ChildProcess | undefined;
  let info: { ui: string; url: string; botId: string; logPath: string } | undefined;
  const receipts: Record<string, unknown> = { pointerInput: "synthetic DOM events; native pointer capture is not proven" };
  try {
    let stdout = "", stderr = "";
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-dmz.ts"), "ui", "launch", "--server-mode", "--studio"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    stopAfterTest(child);
    child.stdout!.on("data", (chunk: Buffer) => { stdout += String(chunk); });
    child.stderr!.on("data", (chunk: Buffer) => { stderr += String(chunk); });
    child.on("error", error => { stderr += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`UI launcher exited: ${stderr}`);
      try { info = JSON.parse(stdout); return Boolean(info?.ui); } catch { return false; }
    }, { timeout: binary ? 180_000 : 600_000, interval: 250 }).toBe(true);
    const fixture = info!;
    const api = fixtureApi(previewOf(fixture));
    const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", fixture.ui, ...args]) as Promise<Record<string, any>>;
    await ui("eval", "--js", ENABLE_ADVANCED_UI);
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const click = async (name: string, role?: string) => {
      let matches: Array<[string, { name: string; role: string }]> = [];
      await expect.poll(async () => {
        const refs = (await ui("snapshot")).refs as Record<string, { name: string; role: string }>;
        matches = Object.entries(refs).filter(([, entry]) => (role ? entry.role === role : ["button", "menuitem"].includes(entry.role)) && entry.name === name);
        return matches.length;
      }, { timeout: 10_000, message: `one ${role ?? "button/menuitem"} named ${name}` }).toBe(1);
      await ui("click", "--ref", `@${matches[0][0]}`);
    };
    const control = (...args: string[]) => runControlDmz([...args, "--url", fixture.url], { env: asOwner(fixture).env }) as Promise<any>;
    const bots = async (): Promise<BotRecord[]> => (await api("GET", "/api/bots?messages=0")).bots;
    const savedBot = async (id: string) => (await bots()).find(bot => bot.id === id)!;
    const identity = (bot: BotRecord) => ({ id: bot.id, name: bot.name, title: bot.title, threadId: bot.threadId,
      modelSelection: bot.modelSelection, tasks: bot.tasks.map(task => ({ threadId: task.threadId, title: task.title, modelSelection: task.modelSelection })) });
    const messages = async (id: string) => (await control("messages", "--bot", id, "--limit", "10")).messages;
    const present = (selector: string) => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    /** The bots in a unit, in the order drawn. */
    const order = (unitId: string) => evaluate(`[...document.querySelectorAll(${JSON.stringify(`[data-studio-node][data-kind="bot"][data-key*="/unit:${unitId}/"]`)})]
      .map(node => ({ id: node.dataset.key.split("/bot:").pop(), top: node.getBoundingClientRect().top })).sort((a, b) => a.top - b.top).map(({ id }) => id)`) as Promise<string[]>;
    const view = () => evaluate(`(() => {
      const matrix = new DOMMatrix(getComputedStyle(document.querySelector('[data-studio-world]')).transform);
      return { x: matrix.m41, y: matrix.m42, scale: matrix.m11 };
    })()`);
    const steady = async () => {
      let last = "";
      await expect.poll(async () => { const now = JSON.stringify(await view()), same = now === last; last = now; return same; }, { timeout: 10_000, interval: 150 }).toBe(true);
    };
    const wheel = (deltaY: number) => evaluate(`(() => {
      const canvas = document.querySelector('[data-studio-canvas]'), rect = canvas.getBoundingClientRect();
      return canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: ${deltaY}, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
    })()`);
    // All of it, then just close enough for the bots to show.
    const openMap = async () => {
      await expect.poll(() => evaluate(STUDIO_SHOWN), { timeout: 60_000 }).toBe(true);
      await evaluate(studioPress("Expand all"));
      await evaluate(studioPress("See everything"));
      await steady();
      await expect.poll(async () => {
        if (Number(await evaluate("document.querySelector('[data-studio-node]')?.dataset.detail")) >= 2) return true;
        await wheel(-10);
        return false;
      }, { timeout: 15_000, interval: 100 }).toBe(true);
      await steady();
    };
    const choose = async (node: string, item: string) => {
      await expect.poll(() => evaluate(studioMenu(node)), { timeout: 10_000 }).toBe(true);
      await expect.poll(() => evaluate(studioMenuItem(item)), { timeout: 10_000, message: `${item} in the menu of ${node}` }).toBe(true);
    };
    // The gesture listens on the window, so events sent to the node reach it without a native capture.
    const drag = async (from: string, to: string | { x: number; y: number }, cancel = false) => {
      await openMap();
      return evaluate(`(async () => {
        const source = document.querySelector(${JSON.stringify(from)}), target = ${typeof to === "string" ? `document.querySelector(${JSON.stringify(to)})` : "null"};
        if (!source || ${typeof to === "string"} && !target) throw new Error('Missing drag surface');
        const middle = (element) => { const rect = element.getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; };
        const start = source.matches('[data-studio-canvas]') ? (() => { const rect = source.getBoundingClientRect(); return { x: rect.left + 8, y: rect.top + 8 }; })() : middle(source);
        const end = target ? middle(target) : { x: start.x + ${typeof to === "string" ? 0 : to.x}, y: start.y + ${typeof to === "string" ? 0 : to.y} };
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const send = (type, point, buttons) => source.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons, clientX: point.x, clientY: point.y }));
        const capture = ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture'];
        capture.forEach(key => Object.defineProperty(source, key, { configurable: true, value: () => key === 'hasPointerCapture' }));
        try {
          send('pointerdown', start, 1);
          for (let step = 1; step <= 5; step++) { await frame(); send('pointermove', { x: start.x + (end.x - start.x) * step / 5, y: start.y + (end.y - start.y) * step / 5 }, 1); }
          await frame();
          if (${cancel}) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          else send('pointerup', end, 0);
          await frame();
          return { start, end };
        } finally { capture.forEach(key => { delete source[key]; }); }
      })()`);
    };

    // The owner answers for each, so a bot may be moved into any of them.
    const me = (await api("GET", "/api/identity/me")).person.id as string;
    const group = async (name: string) => {
      const id = (await api("POST", "/api/org/units", { name })).unit.id as string;
      await api("PUT", `/api/org/units/${id}/people/${me}`, { role: "responsible" });
      return id;
    };
    const engineering = await group("Engineering"), research = await group("Research"), delivery = await group("Delivery");
    const putIn = (botId: string, unitId: string) => api("PUT", `/api/bots/${botId}/unit`, { unitId });
    const create = async (name: string, title: string, instanceId: string, model: string): Promise<BotRecord> =>
      (await api("POST", "/api/bots", { name, title, modelSelection: { instanceId, model } })).bot;
    await api("PATCH", `/api/bots/${fixture.botId}`, { name: "Ada" });
    await putIn(fixture.botId, engineering);
    const ben = await create("Ben", "Build and review", "claude", "claude-sonnet-5");
    await putIn(ben.id, engineering);
    const cleo = await create("Cleo", "Research coordinator", "codex", "gpt-5.4");
    await putIn(cleo.id, research);
    const dana = await create("Dana", "Find supporting evidence", "qwen", "qwen3-coder-plus");
    await putIn(dana.id, research);
    const eli = await create("Eli", "In no group", "claude", "claude-sonnet-5");
    await api("PUT", `/api/org/units/${engineering}/coordinator`, { botId: fixture.botId });
    await api("PUT", `/api/org/units/${research}/coordinator`, { botId: cleo.id });
    await api("PUT", "/api/general-context", { text: "Keep the original General brief." });
    await control("send", "--bot", ben.id, "--text", "Remember this conversation when the team changes.");
    expect(await control("wait", "--bot", ben.id, "--timeout", "30")).toMatchObject({ status: "settled" });
    const transcript = await messages(ben.id);
    const beforeBots = await bots();
    receipts.beforeBots = beforeBots.map(identity);
    receipts.transcript = transcript;
    await evaluate(RELOAD_STUDIO);
    await openMap();
    for (const [unitId, botId] of [[engineering, fixture.botId], [engineering, ben.id], [research, cleo.id], [research, dana.id]]) {
      await expect.poll(() => present(`[data-studio-node][data-key$="/unit:${unitId}/bot:${botId}"]`), { timeout: 10_000 }).toBe(true);
    }
    expect(await present(studioNode(`unit:${delivery}`))).toBe(true);
    expect(await present(`[data-studio-node][data-key="company/bot:${eli.id}"]`)).toBe(true);

    // The full-app fixture has no Boat credentials: the form explains a paid creation, and cannot make one until connected.
    const beforeComputers = await api("GET", "/api/team-computers");
    expect(beforeComputers.configured).toBe(false);
    await evaluate(studioLook("activity"));
    await click("Desktops");
    await click("New cloud desktop");
    await expect.poll(snapshot).toContain("Connect your Boat account before creating a cloud desktop.");
    await expect.poll(snapshot).toContain("Your Boat plan and usage charges apply.");
    const inputRefs = (await ui("snapshot")).refs as Record<string, { role: string; name: string }>;
    const nameInput = Object.entries(inputRefs).filter(([, entry]) => entry.role === "textbox" && entry.name === "New cloud desktop");
    expect(nameInput).toHaveLength(1);
    await ui("type", "--ref", `@${nameInput[0][0]}`, "--text", "Fixture desktop");
    expect(await evaluate("document.querySelector('aside[aria-label=\"Desktops\"] button[type=submit]').disabled")).toBe(true);
    expect((await api("GET", "/api/team-computers")).computers).toEqual(beforeComputers.computers);
    await click("Cancel");
    await click("Close desktops");
    await expect.poll(() => present('aside[aria-label="Desktops"]')).toBe(false);
    await evaluate(studioLook("structure"));

    // A bot's card opens in its place on the map, from its menu, and "Default model" goes to that row of it.
    const card = `[data-studio-open="bot:${ben.id}"][data-studio-what=card]`;
    await choose(`bot:${ben.id}`, "Configure");
    await expect.poll(() => present(card), { timeout: 15_000 }).toBe(true);
    expect(await evaluate(STUDIO_SHOWN)).toBe(true);
    await evaluate(`document.querySelector(${JSON.stringify(`${card} button[aria-label^="Close"]`)}).click(); true`);
    await expect.poll(() => present(card)).toBe(false);
    await choose(`bot:${ben.id}`, "Default model");
    await expect.poll(() => evaluate(`Boolean(document.activeElement?.closest(${JSON.stringify(`${card} [data-card-row=model]`)}))`), { timeout: 15_000 }).toBe(true);
    await evaluate(`document.querySelector(${JSON.stringify(`${card} button[aria-label^="Close"]`)}).click(); true`);
    await expect.poll(() => present(card)).toBe(false);

    // A group's instructions, by keyboard: closing them gives the focus back to its place.
    await choose(`unit:${engineering}`, "Shared instructions");
    await expect.poll(snapshot).toContain('dialog "Engineering"');
    await ui("press", "--keys", "Escape");
    await expect.poll(() => evaluate(`document.activeElement === document.querySelector(${JSON.stringify(studioNode(`unit:${engineering}`))})`)).toBe(true);

    // Moving a bot to another group asks first, with what it changes, and keeps the bot whole.
    const benNode = studioNode(`bot:${ben.id}`);
    receipts.cancelledDrag = await drag(benNode, studioNode(`unit:${research}`), true);
    expect(await present("[data-studio-move]")).toBe(false);
    await drag(benNode, studioNode(`unit:${research}`));
    await expect.poll(snapshot).toContain('dialog "Move Ben to Research?"');
    await expect.poll(() => evaluate("document.querySelector('[data-studio-move]')?.getAttribute('aria-busy')"), { timeout: 10_000 }).toBe("false");
    receipts.preview = await evaluate("document.querySelector('[data-studio-move]').innerText");
    expect((await savedBot(ben.id)).unitId).toBe(engineering);
    await click("Cancel");
    await expect.poll(() => present("[data-studio-move]")).toBe(false);
    expect((await savedBot(ben.id)).unitId).toBe(engineering);

    const apply = async (title: string) => {
      await expect.poll(snapshot).toContain(`dialog "${title}"`);
      await expect.poll(() => evaluate("document.querySelector('[data-studio-move]')?.getAttribute('aria-busy')"), { timeout: 10_000 }).toBe("false");
      await click("Apply");
    };
    await drag(benNode, studioNode(`unit:${research}`));
    await apply("Move Ben to Research?");
    await expect.poll(async () => (await savedBot(ben.id)).unitId).toBe(research);
    await click("Undo");
    await expect.poll(async () => (await savedBot(ben.id)).unitId).toBe(engineering);
    await openMap();
    await expect.poll(() => present(`[data-studio-node][data-key$="/unit:${engineering}/bot:${ben.id}"]`), { timeout: 10_000 }).toBe(true);

    // Without the mouse, from the menu.
    for (const bot of [ben, dana]) {
      await openMap();
      await choose(`bot:${bot.id}`, "Move to…");
      await expect.poll(() => evaluate(studioMenuItem("Delivery"))).toBe(true);
      await apply(`Move ${bot.name} to Delivery?`);
      await expect.poll(async () => (await savedBot(bot.id)).unitId).toBe(delivery);
      expect(identity(await savedBot(bot.id))).toEqual(identity(beforeBots.find(one => one.id === bot.id)!));
    }
    expect(await messages(ben.id)).toEqual(transcript);

    // Let go on the company, a bot leaves its group.
    await drag(studioNode(`bot:${cleo.id}`), studioNode("company"));
    await apply("Take Cleo out of its group?");
    await expect.poll(async () => (await savedBot(cleo.id)).unitId ?? "").toBe("");

    // The order in a group is presentation, not membership.
    await openMap();
    await expect.poll(async () => (await order(delivery)).toSorted(), { timeout: 10_000 }).toEqual(expect.arrayContaining([ben.id, dana.id]));
    const beforeOrder = await bots(), original = await order(delivery), reordered = [original[1], original[0], ...original.slice(2)];
    await choose(`bot:${original[0]}`, "Move down");
    await expect.poll(() => order(delivery), { timeout: 10_000 }).toEqual(reordered);
    expect(await present("[data-studio-move]")).toBe(false);
    expect((await bots()).map(identity)).toEqual(beforeOrder.map(identity));

    await openMap();
    const beforePan = await view();
    receipts.pan = await drag("[data-studio-canvas]", { x: -60, y: 40 });
    await steady();
    const panned = await view();
    expect(panned.scale).toBeCloseTo(beforePan.scale, 4);
    expect(panned.x).not.toBeCloseTo(beforePan.x, 0);
    await wheel(-50);
    await expect.poll(async () => (await view()).scale).toBeGreaterThan(panned.scale);
    await evaluate(studioPress("See everything"));
    await steady();
    // This tree passes the screen by little where bots are drawn: it is cut at the ends, with the company on the screen,
    // the bots drawn and the minimap saying there is more (2026-12-29-31).
    expect(await evaluate(`(() => {
      const room = document.querySelector('[data-studio-canvas]').getBoundingClientRect();
      const inside = node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= room.left - 1 && rect.top >= room.top - 1 && rect.right <= room.right + 1 && rect.bottom <= room.bottom + 1;
      };
      return {
        company: inside(document.querySelector(${JSON.stringify(studioNode("company"))})),
        bots: document.querySelectorAll('[data-studio-node][data-kind="bot"]').length > 0,
        cut: ![...document.querySelectorAll('[data-studio-node]')].every(inside),
        minimap: Boolean(document.querySelector('[data-studio-minimap]')),
      };
    })()`)).toEqual({ company: true, bots: true, cut: true, minimap: true });
    // The minimap draws the whole tree, what was left out too, and dragging the map brings each of it onto the screen.
    const drawn = await evaluate(`[...document.querySelectorAll('[data-studio-minimap] path')].reduce((all, path) => all + (path.getAttribute('d').match(/M/g)?.length ?? 0), 0)`) as number;
    // Only what is near the screen is in the document: what is whole on it now, by key.
    const onScreen = () => evaluate(`(() => {
      const room = document.querySelector('[data-studio-canvas]').getBoundingClientRect();
      return [...document.querySelectorAll('[data-studio-node]')].filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= room.left - 1 && rect.top >= room.top - 1 && rect.right <= room.right + 1 && rect.bottom <= room.bottom + 1;
      }).map(node => node.dataset.key);
    })()`) as Promise<string[]>;
    const seen = new Set(await onScreen());
    expect(seen.size).toBeLessThan(drawn);
    const room = await evaluate(`(() => { const { width, height } = document.querySelector('[data-studio-canvas]').getBoundingClientRect(); return { width, height }; })()`) as { width: number; height: number };
    const steps = [-1, -0.5, 0, 0.5, 1];
    for (const across of steps) {
      for (const down of steps) {
        if (seen.size === drawn || (!across && !down)) continue;
        await drag("[data-studio-canvas]", { x: across * room.width, y: down * room.height });
        await steady();
        for (const key of await onScreen()) seen.add(key);
      }
    }
    expect(seen.size).toBe(drawn);

    // A map that fits is shown whole, with no minimap to say there is more.
    await evaluate(studioPress("Collapse all"));
    await evaluate(studioPress("See everything"));
    await steady();
    expect(await evaluate(`(() => {
      const room = document.querySelector('[data-studio-canvas]').getBoundingClientRect();
      return {
        whole: [...document.querySelectorAll('[data-studio-node]')].every(node => {
          const rect = node.getBoundingClientRect();
          return rect.left >= room.left - 1 && rect.top >= room.top - 1 && rect.right <= room.right + 1 && rect.bottom <= room.bottom + 1;
        }),
        minimap: Boolean(document.querySelector('[data-studio-minimap]')),
      };
    })()`)).toEqual({ whole: true, minimap: false });

    await evaluate(RELOAD_STUDIO);
    await openMap();
    await expect.poll(() => order(delivery), { timeout: 10_000 }).toEqual(reordered);
    expect((await savedBot(ben.id)).unitId).toBe(delivery);
    expect(await messages(ben.id)).toEqual(transcript);
    expect((await api("GET", "/api/general-context")).text).toBe("Keep the original General brief.");
    await steady();
    const screenshots: string[] = [];
    for (const skin of ["midnight", "daylight"]) {
      await evaluate(`import('/src/lib/skins.ts').then(({ applySkin }) => { applySkin(${JSON.stringify(skin)}); return document.documentElement.dataset.skin; })`);
      await evaluate("document.fonts.ready.then(() => new Promise(resolve => setTimeout(() => resolve(true), 400)))");
      const screenshot = `${fixture.logPath}.team-canvas-${skin}.png`;
      await ui("screenshot", "--out", screenshot);
      screenshots.push(screenshot);
    }
    const consoleResult = await ui("console");
    expect((consoleResult.messages ?? []).filter((message: { type: string }) => message.type === "error")).toEqual([]);
    Object.assign(receipts, { screenshots, finalBots: (await bots()).map(identity), map: await snapshot(), console: consoleResult });
  } finally {
    if (info) {
      if (!receipts.screenshots) {
        try {
          receipts.failureSnapshot = await runControlDmz(["ui", "snapshot", "--ui", info.ui]);
          receipts.failureScreenshot = await runControlDmz(["ui", "screenshot", "--ui", info.ui, "--out", `${info.logPath}.team-canvas-failure.png`]);
        } catch { /* Preserve the original failure when the browser has stopped. */ }
      }
      const evidence = `${info.logPath}.team-canvas.json`;
      writeFileSync(evidence, JSON.stringify({ fixture: info, ...receipts }, null, 2));
      console.info(JSON.stringify({ evidence }));
    }
    await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 });
  }
}, binary ? 240_000 : 720_000);
