import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { ENABLE_ADVANCED_UI, OPEN_SIDEBAR_TOOLS, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { fixtureApi } from "./preview-fixture.ts";
import { asOwner, previewOf } from "./ui-owner.ts";
import { stopAfterTest } from "./ui-launcher.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping team canvas UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

type BotRecord = {
  id: string; name: string; title?: string; unitId?: string; threadId: string;
  modelSelection: { instanceId: string; model: string; effort?: string };
  tasks: Array<{ threadId: string; title: string; modelSelection?: unknown }>;
};

(enabled ? it : it.skip)("edits and arranges the team canvas without losing bots or conversations", async () => {
  let child: ChildProcess | undefined;
  let info: { ui: string; url: string; botId: string; logPath: string } | undefined;
  const receipts: Record<string, unknown> = { pointerInput: "synthetic DOM events; native pointer capture is not proven" };
  try {
    let stdout = "", stderr = "";
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-dmz.ts"), "ui", "launch", "--server-mode"], {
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
    const focused = () => evaluate("document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim()");
    const tabTo = async (name: string) => {
      for (let step = 0; step < 16; step++) {
        if (await focused() === name) return;
        await ui("press", "--keys", "Tab");
      }
      throw new Error(`Keyboard focus did not reach ${name}; focused ${await focused()}`);
    };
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
    const teamSelector = (name: string) => `[data-team-key=${JSON.stringify(name)}]`;
    const cardOrder = (name: string) => evaluate(`[...document.querySelectorAll(${JSON.stringify(`${teamSelector(name)} [data-bot-id]`)})].map(card => card.dataset.botId)`);
    const messages = async (id: string) => (await control("messages", "--bot", id, "--limit", "10")).messages;
    const openMap = async () => {
      await evaluate(OPEN_SIDEBAR_TOOLS);
      await click("Team map");
      await expect.poll(() => evaluate("Boolean(document.querySelector('[data-team-canvas]'))"), { timeout: 10_000 }).toBe(true);
    };
    const teamPosition = (name: string) => evaluate(`(() => {
      const team = document.querySelector(${JSON.stringify(teamSelector(name))});
      return { x: parseFloat(team.style.left), y: parseFloat(team.style.top) };
    })()`);
    const view = () => evaluate(`(() => {
      const canvas = document.querySelector('[data-team-canvas]');
      const world = canvas.querySelector('[data-canvas-world]');
      if (!world) throw new Error('Missing transformed canvas world');
      const matrix = new DOMMatrix(getComputedStyle(world).transform);
      return { x: matrix.m41, y: matrix.m42, scale: matrix.m11 };
    })()`);
    const drag = (selector: string, delta: { x: number; y: number }, destination?: string, cancel = false) => evaluate(`(async () => {
      const source = document.querySelector(${JSON.stringify(selector)});
      const canvas = document.querySelector('[data-team-canvas]');
      if (!source || !canvas) throw new Error('Missing drag surface');
      const rect = source.getBoundingClientRect();
      const from = source === canvas ? { x: rect.left + 8, y: rect.top + 8 }
        : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const target = ${JSON.stringify(destination ?? null)};
      const targetRect = target ? document.querySelector(target)?.getBoundingClientRect() : null;
      if (target && !targetRect) throw new Error('Missing drop target');
      const to = targetRect ? { x: targetRect.left + targetRect.width / 2 + ${delta.x}, y: targetRect.top + targetRect.height / 2 + ${delta.y} }
        : { x: from.x + ${delta.x}, y: from.y + ${delta.y} };
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      // Synthetic pointer IDs cannot acquire native capture. Deliver events
      // to the source as capture would, and restore the fixture DOM methods.
      const patched = [...new Set([source, canvas])].flatMap(element =>
        ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture'].map(key => {
          const descriptor = Object.getOwnPropertyDescriptor(element, key);
          Object.defineProperty(element, key, { configurable: true, value: () => key === 'hasPointerCapture' });
          return () => descriptor ? Object.defineProperty(element, key, descriptor) : delete element[key];
        }));
      const dispatch = (type, point, buttons) => source.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
        button: 0, buttons, clientX: point.x, clientY: point.y,
      }));
      try {
        dispatch('pointerdown', from, 1);
        await frame();
        for (let step = 1; step <= 5; step++) {
          dispatch('pointermove', { x: from.x + (to.x - from.x) * step / 5, y: from.y + (to.y - from.y) * step / 5 }, 1);
          await frame();
        }
        if (${cancel}) canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        else dispatch('pointerup', to, 0);
        source.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: to.x, clientY: to.y }));
        await frame();
        return { from, to };
      } finally { patched.forEach(restore => restore()); }
    })()`);

    // The cards are the groups; the owner answers for each, so a bot may be moved into any of them.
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
    await create("Eli", "In no group", "claude", "claude-sonnet-5");
    await api("PUT", `/api/org/units/${engineering}/coordinator`, { botId: fixture.botId });
    await api("PUT", `/api/org/units/${research}/coordinator`, { botId: cleo.id });
    await api("PUT", "/api/general-context", { text: "Keep the original General brief." });
    await control("send", "--bot", ben.id, "--text", "Remember this conversation when the team changes.");
    expect(await control("wait", "--bot", ben.id, "--timeout", "30")).toMatchObject({ status: "settled" });
    const transcript = await messages(ben.id);
    const beforeBots = await bots();
    receipts.beforeBots = beforeBots.map(identity);
    receipts.transcript = transcript;
    await evaluate("location.reload(); true");
    await expect.poll(snapshot, { timeout: 15_000 }).toContain("Actions for Ada");
    await openMap();
    await expect.poll(() => evaluate("[...document.querySelectorAll('[data-team-key]')].map(team => team.dataset.teamKey)"))
      .toEqual(expect.arrayContaining([engineering, research, delivery, ""]));
    expect(await snapshot()).toContain('region "Team canvas"');
    for (const name of ["Ada", "Ben", "Cleo", "Dana"]) expect(await snapshot()).toContain(`Change default model for ${name}`);
    expect(await evaluate("[...document.querySelectorAll('[data-team-key] article span')].some(span => span.textContent.trim() === 'Ready')")).toBe(false);
    expect(await evaluate("document.querySelectorAll('[data-team-canvas] [aria-label^=\"Desktop for \"]').length")).toBe(0);

    // The full-app fixture has no Boat credentials. The explicit + entry
    // explains paid creation, but cannot allocate anything until connected.
    const beforeComputers = await api("GET", "/api/team-computers");
    expect(beforeComputers.configured).toBe(false);
    await evaluate("document.querySelector('summary[aria-label=\"Add to team map\"]').focus(); true");
    await ui("press", "--keys", "Enter");
    await click("Cloud desktop");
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
    expect(await evaluate("Boolean(document.querySelector('aside[aria-label=\"Desktops\"]'))")).toBe(false);
    receipts.unconfiguredComputerCreation = "Explicit Add entry shows cost disclosure and keeps Create cloud desktop disabled without credentials.";

    await evaluate(`(() => {
      const card = document.querySelector(${JSON.stringify(`[data-bot-id=${JSON.stringify(ben.id)}]`)});
      const rect = card.getBoundingClientRect();
      const options = { bubbles: true, pointerId: 9, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1,
        clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
      card.dispatchEvent(new PointerEvent('pointerdown', options));
      card.dispatchEvent(new PointerEvent('pointerout', { ...options, relatedTarget: document.body }));
      return true;
    })()`);
    await click("Edit Ben");
    await expect.poll(snapshot, { timeout: 15_000 }).toContain('dialog "Ben"');
    expect(await evaluate("Boolean(document.querySelector('[data-team-canvas]'))")).toBe(true);
    await expect.poll(() => evaluate("[...document.querySelectorAll('[data-team-canvas] [aria-label^=\"Desktop for \"]')].map(button => button.getAttribute('aria-label'))"))
      .toEqual(["Desktop for Ben"]);
    // The settings pane shifts the canvas between the browser tool's coordinate lookup and click.
    await evaluate(`document.querySelector('[aria-label="Desktop for Ben"]').focus(); true`);
    await ui("press", "--keys", "Enter");
    await expect.poll(() => evaluate("document.querySelector('[data-bot-settings-section=access] > button')?.getAttribute('aria-expanded')")).toBe("true");
    await click("Close settings");
    await expect.poll(() => evaluate("document.querySelectorAll('[data-team-canvas] [aria-label^=\"Desktop for \"]').length")).toBe(0);
    await click("Change default model for Ben");
    await expect.poll(() => evaluate("document.querySelector('[data-bot-settings-section=model] > button')?.getAttribute('aria-expanded')")).toBe("true");
    expect(await snapshot()).toContain("Default model");
    expect(await evaluate("Boolean(document.querySelector('[data-team-canvas]'))")).toBe(true);
    await click("Close settings");

    // A card's menu is keyboard accessible; its instructions are the group's, and closing returns to the menu.
    await evaluate(`document.querySelector(${JSON.stringify(`${teamSelector(engineering)} summary`)}).focus(); true`);
    await ui("press", "--keys", "Enter");
    await tabTo("Edit Engineering shared instructions");
    await ui("press", "--keys", "Enter");
    await expect.poll(snapshot).toContain('dialog "Engineering"');
    await ui("press", "--keys", "Escape");
    await expect.poll(focused).toBe("Manage Engineering group");
    expect(await evaluate("(() => { const canvas = document.querySelector('[data-team-canvas]'); return { x: canvas.scrollLeft, y: canvas.scrollTop }; })()"))
      .toEqual({ x: 0, y: 0 });

    // Moving between cards changes the group, through the same question Settings › Groups asks.
    await click("Fit groups to view");
    await drag(`[data-bot-id=${JSON.stringify(dana.id)}]`, { x: 0, y: 0 }, teamSelector(delivery));
    await expect.poll(snapshot).toContain('alertdialog "Put Dana in Delivery?"');
    await click("Put in group");
    await expect.poll(async () => (await savedBot(dana.id)).unitId).toBe(delivery);
    expect(identity(await savedBot(dana.id))).toEqual(identity(beforeBots.find(bot => bot.id === dana.id)!));
    await expect.poll(snapshot).not.toContain('alertdialog "Put Dana');

    await click("Fit groups to view");
    const cardSelector = `[data-bot-id=${JSON.stringify(ben.id)}]`;
    receipts.cancelledDrop = await drag(cardSelector, { x: 0, y: 0 }, teamSelector(research));
    await expect.poll(snapshot).toContain('alertdialog "Put Ben in Research?"');
    expect(await snapshot()).toContain("The people of the group can read this bot's service conversations");
    expect((await savedBot(ben.id)).unitId).toBe(engineering);
    await click("Cancel");
    await expect.poll(snapshot).not.toContain('alertdialog "Put Ben in Research?"');
    expect((await savedBot(ben.id)).unitId).toBe(engineering);
    expect(await messages(ben.id)).toEqual(transcript);
    receipts.dropIntoResearch = await drag(cardSelector, { x: 0, y: 0 }, teamSelector(research));
    await expect.poll(snapshot).toContain('alertdialog "Put Ben in Research?"');
    expect((await savedBot(ben.id)).unitId).toBe(engineering);
    await click("Put in group");
    await expect.poll(async () => (await savedBot(ben.id)).unitId).toBe(research);
    await expect.poll(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(`${teamSelector(research)} ${cardSelector}`)}))`)).toBe(true);
    await click("Fit groups to view");
    receipts.dropIntoDelivery = await drag(cardSelector, { x: 0, y: 0 }, teamSelector(delivery));
    await expect.poll(snapshot).toContain('alertdialog "Put Ben in Delivery?"');
    expect((await savedBot(ben.id)).unitId).toBe(research);
    await click("Put in group");
    await expect.poll(async () => (await savedBot(ben.id)).unitId).toBe(delivery);
    expect(identity(await savedBot(ben.id))).toEqual(identity(beforeBots.find(bot => bot.id === ben.id)!));
    expect(await messages(ben.id)).toEqual(transcript);
    await click("Fit groups to view");

    // Out of every group goes to the "No group" card.
    await drag(`[data-bot-id=${JSON.stringify(cleo.id)}]`, { x: 0, y: 0 }, teamSelector(""));
    await expect.poll(snapshot).toContain('alertdialog "Move Cleo to No group?"');
    expect(await snapshot()).toContain("This changes the bot's group, not just its position.");
    await click("Move bot");
    await expect.poll(async () => (await savedBot(cleo.id)).unitId ?? "").toBe("");
    await click("Fit groups to view");

    // Same-team ordering is personal presentation, not a membership write.
    // Verify both pointer placement and the keyboard alternative, then retain
    // a non-default order through the later full page reload.
    const beforeReorder = await bots();
    await expect.poll(async () => (await cardOrder(delivery) as string[]).toSorted()).toEqual([ben.id, dana.id].sort());
    const originalOrder = await cardOrder(delivery) as string[];
    const reordered = [...originalOrder].reverse();
    const reorderSelector = `[data-bot-id=${JSON.stringify(originalOrder[0])}]`;
    receipts.reorder = await drag(reorderSelector, { x: 0, y: 24 }, `[data-bot-id=${JSON.stringify(originalOrder[1])}]`);
    await expect.poll(() => cardOrder(delivery)).toEqual(reordered);
    expect(await snapshot()).not.toContain('alertdialog "Move');
    await evaluate(`document.querySelector(${JSON.stringify(reorderSelector)}).focus(); true`);
    await ui("press", "--keys", "Alt+ArrowUp");
    await expect.poll(() => cardOrder(delivery)).toEqual(originalOrder);
    await ui("press", "--keys", "Alt+ArrowDown");
    await expect.poll(() => cardOrder(delivery)).toEqual(reordered);
    expect(await bots()).toEqual(beforeReorder);
    expect(await messages(ben.id)).toEqual(transcript);
    receipts.order = await cardOrder(delivery);
    const beforeArrange = await teamPosition(delivery);
    receipts.cancelledArrange = await drag('[aria-label="Arrange Delivery group"]', { x: 45, y: 20 }, undefined, true);
    expect(await teamPosition(delivery)).toEqual(beforeArrange);
    receipts.arrange = await drag('[aria-label="Arrange Delivery group"]', { x: 12, y: 10 });
    await expect.poll(() => teamPosition(delivery)).not.toEqual(beforeArrange);
    const arranged = await teamPosition(delivery);
    const beforePan = await view();
    receipts.pan = await drag('[data-team-canvas]', { x: -60, y: 40 });
    await expect.poll(view).not.toEqual(beforePan);
    expect(await teamPosition(delivery)).toEqual(arranged);
    const beforeZoom = await view();
    await click("Zoom in");
    expect((await view()).scale).toBeGreaterThan(beforeZoom.scale);
    await click("Zoom out");
    expect((await view()).scale).toBeCloseTo(beforeZoom.scale, 4);
    const wheel = (deltaY: number, ctrlKey = true) => evaluate(`(() => {
      const canvas = document.querySelector('[data-team-canvas]');
      const rect = canvas.getBoundingClientRect();
      return canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: ${ctrlKey},
        deltaY: ${deltaY}, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
    })()`);
    await wheel(-10_000);
    await expect.poll(async () => (await view()).scale).toBe(1.5);
    await wheel(10_000);
    await expect.poll(async () => (await view()).scale).toBe(0.3);
    const beforeWheelPan = await view();
    await wheel(45, false);
    await expect.poll(async () => (await view()).y).toBeCloseTo(beforeWheelPan.y - 45, 3);
    await click("Fit groups to view");
    expect(await evaluate(`(() => {
      const viewport = document.querySelector('[data-team-canvas]').getBoundingClientRect();
      return [...document.querySelectorAll('[data-team-key]')].every(team => {
        const rect = team.getBoundingClientRect();
        return rect.left >= viewport.left - 1 && rect.top >= viewport.top - 1 && rect.right <= viewport.right + 1 && rect.bottom <= viewport.bottom + 1;
      });
    })()`)).toBe(true);

    const layout = await evaluate("Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('dmz-team-canvas:')))");
    expect(Object.keys(layout)).toHaveLength(2);
    expect(Object.keys(layout).filter(key => key.endsWith(":bot-order"))).toHaveLength(1);
    receipts.layout = layout;
    await evaluate("location.reload(); true");
    await expect.poll(snapshot, { timeout: 15_000 }).toContain("Actions for Ada");
    await openMap();
    await expect.poll(() => teamPosition(delivery), { timeout: 10_000 }).toEqual(arranged);
    await expect.poll(() => cardOrder(delivery), { timeout: 10_000 }).toEqual(reordered);
    expect(await evaluate("Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('dmz-team-canvas:')))"))
      .toEqual(layout);
    expect((await savedBot(ben.id)).unitId).toBe(delivery);
    expect(await messages(ben.id)).toEqual(transcript);
    expect((await api("GET", "/api/general-context")).text).toBe("Keep the original General brief.");
    await click("Fit groups to view");
    const screenshots: string[] = [];
    for (const skin of ["midnight", "daylight"]) {
      await evaluate(`import('/src/lib/skins.ts').then(({ applySkin }) => { applySkin(${JSON.stringify(skin)}); return document.documentElement.dataset.skin; })`);
      await evaluate("document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))");
      // Read the theme's target color without inheriting a card transition,
      // then wait for the real card to reach it before taking evidence.
      const cardColor = await evaluate(`(() => {
        const probe = document.createElement('div');
        probe.style.cssText = 'display:none;background-color:var(--color-card)';
        document.body.append(probe);
        try { return getComputedStyle(probe).backgroundColor; } finally { probe.remove(); }
      })()`);
      await expect.poll(() => evaluate("getComputedStyle(document.querySelector('[data-team-key] article')).backgroundColor"),
        { timeout: 5_000 }).toBe(cardColor);
      receipts[`${skin}CardColor`] = cardColor;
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
