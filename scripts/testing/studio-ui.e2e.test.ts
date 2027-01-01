// The Studio as the first page, in the real app over the fake engine, with the browser's own mouse and keys: open, talk to a
// bot beside the map, send one message to three, move one by dragging it, undo, and the same organisation on a phone.
// Run with DMZ_UI_E2E=1 (or with the pinned browser already installed). Screenshots go to DMZ_STUDIO_SHOTS when it is set.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { launchVerificationServer } from "../control-dmz.ts";
import { ENABLE_ADVANCED_UI, ensureUiBrowser, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import type { HeadlessPage } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { STAYS_ASSEMBLING } from "../../server/testing/fixture-fetch.ts";
import { type Point, STUDIO_SHOWN, studioLook, studioMenu, studioMenuItem, studioMouse, studioNode, studioPress } from "./studio-page.ts";

const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping the Studio UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

type Bot = { id: string; name: string; unitId?: string; threadId?: string };

const has = (selector: string) => `Boolean(document.querySelector(${JSON.stringify(selector)}))`;
const MAP_BESIDE = `${has("[data-studio-chat=beside]")} && !document.querySelector("[data-studio-map]").hidden`;
const MESSAGE = 'textarea[aria-label="Message to bots"]';

(enabled ? it : it.skip)("opens on the organisation, talks beside it, sends to three, moves and undoes, and fits a phone", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const fixture = await launchVerificationServer(process.env);
  const profile = mkdtempSync(join(tmpdir(), "dmz-studio-chrome-"));
  let preview: MountedPreview | undefined, page: HeadlessPage | undefined;
  try {
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    const bots = async () => (await api("GET", "/api/bots?messages=0")).bots as Bot[];
    for (const bot of (await bots()) as (Bot & { defaultBot?: object })[]) if (bot.defaultBot) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    const me = (await api("GET", "/api/identity/me")).person.id as string;
    const unit = async (name: string) => {
      const { id } = (await api("POST", "/api/org/units", { name })).unit as { id: string };
      await api("PUT", `/api/org/units/${id}/people/${me}`, { role: "responsible" });
      return id;
    };
    const payables = await unit("Payables"), engineering = await unit("Engineering");
    const made: Bot[] = [];
    for (const [name, where] of [["Ledger", payables], ["Review", engineering], ["Release", engineering]] as const) {
      const { bot } = await api("POST", "/api/bots", { name }) as { bot: Bot };
      await api("PUT", `/api/bots/${bot.id}/unit`, { unitId: where });
      made.push(bot);
    }
    const [ledger, review] = made as [Bot, Bot, Bot];
    const nodeOf = ({ id }: Bot) => studioNode(`bot:${id}`);
    const lines = async (bot: Bot) => {
      const threadId = (await bots()).find(({ id }) => id === bot.id)?.threadId;
      return threadId ? ((await api("GET", `/api/threads/${threadId}/messages`)).messages as { role: string; text?: string }[]).filter(({ role }) => role === "user").map(({ text }) => text) : [];
    };

    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Studio", viewport: "width=device-width, initial-scale=1", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const shot = async (name: string) => { if (process.env.DMZ_STUDIO_SHOTS) writeFileSync(join(process.env.DMZ_STUDIO_SHOTS, `${name}.png`), await capture()); };
    const open = async (width: number, height: number) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      await send("Page.navigate", { url: preview!.previewUrl });
    };
    const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const { middle, mouse, click } = studioMouse(page);
    const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); };
    const type = (text: string) => send("Input.insertText", { text });
    const nodesOf = (kind: string) => evaluate(`document.querySelectorAll('[data-studio-node][data-kind=${kind}]').length`) as Promise<number>;
    /** All of it on the screen, near enough for the bots to show. */
    const wholeMap = async () => {
      await until(STUDIO_SHOWN, 300_000);
      await evaluate(studioPress("Expand all"));
      await evaluate(studioPress("See everything"));
      await rest(500);
      await expect.poll(async () => {
        if (await nodesOf("bot") >= made.length) return true;
        const canvas = await evaluate("(() => { const r = document.querySelector('[data-studio-canvas]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()") as Point;
        await send("Input.dispatchMouseEvent", { type: "mouseWheel", ...canvas, deltaX: 0, deltaY: -12, modifiers: 2 });
        return false;
      }, { timeout: 15_000, interval: 120 }).toBe(true);
    };

    /** What the search finds lies over the map: the pointer reaches the list at every point of it. */
    const searchInReach = async () => {
      await click("[data-studio-page] input[role=combobox]");
      await type("e");
      await until(has("[data-studio-page] [role=option]"), 10_000);
      expect(await evaluate(`(() => {
        const list = document.querySelector("[data-studio-page] [role=listbox]"), { left, right, top, bottom } = list.getBoundingClientRect();
        let covered = 0;
        for (let x = left + 4; x < right - 4; x += 8) for (let y = top + 4; y < bottom - 4; y += 8) if (!list.contains(document.elementFromPoint(x, y))) covered++;
        return covered;
      })()`), "points of the search's list under the map").toBe(0);
      for (const kind of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type: kind, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await until(`!${has("[data-studio-page] [role=option]")}`, 10_000);
    };

    // Open: the organisation, with no conversation. One click on a bot in sight, and its chat is beside the map.
    await open(1440, 900);
    await wholeMap();
    expect(await evaluate(has("[data-studio-chat]"))).toBe(false);
    await shot("1-open");
    await searchInReach();
    await click(`${nodeOf(ledger)} button`);
    await until(MAP_BESIDE, 20_000);
    expect(await evaluate("Math.round(document.querySelector('[data-studio-chat]').getBoundingClientRect().width)")).toBe(440);
    expect(await evaluate("document.querySelector('[data-studio-map]').getBoundingClientRect().width")).toBeGreaterThanOrEqual(480);

    // Talk beside it: the answer comes with the map still there, and closing goes back to the bot.
    await click('[data-studio-chat] textarea[aria-label="Message Ledger"]');
    await type("Which invoices are due today?");
    await enter();
    await until("/hello from fake claude/.test(document.querySelector('[data-studio-chat] [role=log]')?.textContent ?? '')", 60_000);
    expect(await evaluate(MAP_BESIDE)).toBe(true);
    await shot("2-chat-beside");
    await click("[data-chat-pane-close]");
    await until(`!${has("[data-studio-chat]")}`, 10_000);
    expect(await evaluate(`document.querySelector(${JSON.stringify(nodeOf(ledger))}).getAttribute("aria-selected")`)).toBe("true");

    // Three selected on the map, one message, and what became of it bot by bot.
    await wholeMap();
    const chosen = "document.querySelectorAll('[data-studio-node][data-kind=bot][aria-selected=true]').length";
    for (const [at, bot] of made.entries()) {
      if (await evaluate(`document.querySelector(${JSON.stringify(nodeOf(bot))}).getAttribute("aria-selected")`) !== "true") await click(`${nodeOf(bot)} button`, { modifiers: 2 });
      await until(`${chosen} === ${at + 1}`, 10_000);
    }
    await click("[data-studio-talk]");
    await until(`document.activeElement === document.querySelector(${JSON.stringify(MESSAGE)})`, 10_000);
    const words = "What is the state of the release?";
    await type(words);
    for (const { name } of made) await until(`document.querySelector(${JSON.stringify(MESSAGE)}).closest("[class*=popover-surface]").parentElement.textContent.includes(${JSON.stringify(name)})`, 10_000);
    await enter();
    await until(`document.querySelectorAll("[data-studio-summary] [data-studio-send-line]").length === 3`, 20_000);
    await until(`[...document.querySelectorAll("[data-studio-send-line]")].every(({ dataset }) => dataset.state === "answered")`, 90_000);
    for (const bot of made) await expect.poll(() => lines(bot), { timeout: 10_000, message: bot.name }).toContain(words);
    expect(await lines(ledger)).toEqual(["Which invoices are due today?", words]);
    await shot("3-sent-to-three");
    await click("[data-studio-summary-close]");

    // Drag a bot to another unit: nothing changes before the preview is applied, and undoing puts it back.
    const where = async () => (await bots()).find(({ id }) => id === review.id)?.unitId;
    await wholeMap();
    /** Takes one node over another and lets it go; `over` runs before that. */
    const drag = async (what: string, onto: string, over?: () => Promise<void>) => {
      const from = await middle(what), to = await middle(onto);
      await mouse("mousePressed", from, { buttons: 1 });
      for (let step = 1; step <= 12; step++) {
        await mouse("mouseMoved", { x: from.x + ((to.x - from.x) * step) / 12, y: from.y + ((to.y - from.y) * step) / 12 }, { buttons: 1 });
        await rest(30);
      }
      await until(has("[data-studio-ghost]"), 5000);
      await over?.();
      await mouse("mouseReleased", to, { buttons: 0 });
      await until(`document.querySelector("[data-studio-move]")?.getAttribute("aria-busy") === "false"`, 20_000);
    };
    await drag(`${nodeOf(review)} button`, `${studioNode(`unit:${payables}`)} button`);
    expect(await evaluate("document.querySelector('[data-studio-move]').getAttribute('aria-label') ?? document.querySelector('[data-studio-move]').textContent")).toContain("Move Review to Payables?");
    expect(await where()).toBe(engineering);
    await shot("4-move-preview");
    const press = (label: string) => `(() => { const one = [...document.querySelectorAll("[data-studio-page] button")].find((button) => button.textContent.trim() === ${JSON.stringify(label)}); one?.click(); return Boolean(one); })()`;
    await until(press("Apply"), 10_000);
    await expect.poll(where, { timeout: 10_000 }).toBe(payables);
    await until(press("Undo"), 10_000);
    await expect.poll(where, { timeout: 10_000 }).toBe(engineering);

    // A phone: the list by team first, the map one tap away, and a chat that takes the screen and goes back to where it was opened.
    await open(390, 844);
    await until(has("[data-studio-list] [data-studio-row]"), 60_000);
    await shot("5-phone-list");
    expect(await evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
    await until(`(() => { document.querySelector("[data-studio-swap]").click(); return true; })()`);
    await until(STUDIO_SHOWN, 20_000);
    await shot("6-phone-map");
    await searchInReach();
    await until(`(() => { document.querySelector("[data-studio-swap]").click(); return true; })()`);
    await click(`[data-studio-list] [data-studio-row][data-key$="/bot:${ledger.id}"]`);
    await until(has("[data-studio-chat=full]"), 20_000);
    await until("/hello from fake claude/.test(document.querySelector('[data-studio-chat] [role=log]')?.textContent ?? '')", 20_000);
    expect(await evaluate("Math.round(document.querySelector('[data-studio-chat]').getBoundingClientRect().width)")).toBe(390);
    await shot("7-phone-chat");
    await click("[data-phone-corner]");
    await until(`!${has("[data-studio-chat]")} && ${has("[data-studio-list] [data-studio-row]")}`, 10_000);

    // A group being put together: it says so, and starts to work once who starts was shown. In the three widths and both skins.
    const { id: fresh } = (await fixtureApi(fixture, { headers: { [STAYS_ASSEMBLING]: "1" } })("POST", "/api/org/units", { name: "Contracts" })).unit as { id: string };
    await api("PUT", `/api/org/units/${fresh}/people/${me}`, { role: "responsible" });
    const { bot: scout } = await api("POST", "/api/bots", { name: "Scout" }) as { bot: Bot };
    await api("PUT", `/api/bots/${scout.id}/unit`, { unitId: fresh });
    const waits = async () => ((await api("GET", "/api/org")).units as { id: string; assembling?: true }[]).find(({ id }) => id === fresh)?.assembling === true;
    const group = studioNode(`unit:${fresh}`), card = "[data-studio-move]";
    const says = (selector: string, words: string) => `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "").includes(${JSON.stringify(words)})`;
    const inView = `(() => { const r = document.querySelector("${card}").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; })()`;
    const shown = async (name: string) => {
      await until(`document.querySelector("${card}")?.getAttribute("aria-busy") === "false"`, 20_000);
      await until(`document.querySelector("${card}").getAnimations().every(({ playState }) => playState === "finished")`, 5000);
      expect(await evaluate(says(card, "itself goes with it")), "nothing of a move").toBe(false);
      for (const words of ["Activate Contracts?", "Scout", "Choose coordinator"]) expect(await evaluate(says(card, words)), words).toBe(true);
      expect(await evaluate(inView), `${name}: the question is whole on the screen`).toBe(true);
      expect(await evaluate(`document.querySelector("${card}").contains(document.activeElement)`)).toBe(true);
      await shot(name);
    };
    /** The browser of a test counts as a prior install, which wears Midnight whatever the system prefers: the choice is kept, as Settings keeps it. */
    const skin = (value: "dark" | "light") => evaluate(`localStorage.setItem("dmz-skin", "${value === "dark" ? "midnight" : "daylight"}")`);
    const wears = (value: "dark" | "light") => until(`document.documentElement.dataset.skin === "${value === "dark" ? "midnight" : "daylight"}"`, 10_000);
    /** The session keeps the last choice between list and map, so each step makes its own. */
    const showing = (what: string) => until(`${what} || (document.querySelector("[data-studio-swap]")?.click(), false)`, 60_000);
    for (const [width, height, value] of [[1440, 900, "dark"], [1024, 768, "light"]] as const) {
      await skin(value);
      await open(width, height);
      await until(`!window.leavingStudio && ${has("[data-studio-swap]")}`, 60_000);
      await wears(value);
      await showing(STUDIO_SHOWN);
      await wholeMap();
      await until(says(group, "Being put together"), 10_000);
      await until(studioMenu(`unit:${fresh}`), 10_000);
      await until(studioMenuItem("Activate group"), 10_000);
      await shown(`8-activate-${width}-${value}`);
      await evaluate("document.documentElement.dir = 'rtl'");
      await shown(`8-activate-${width}-${value}-rtl`);
      for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await until(`!${has(card)}`, 10_000);
      expect(await waits(), "given up, nothing changed").toBe(true);
    }

    // A unit into another, and a tool a bot has given to a whole unit: asked first with what each bot gets, then undone.
    await api("POST", "/api/mcp/servers", { name: "agenda", command: process.execPath, args: ["--version"] });
    const releaseOf = async () => ((await api("GET", "/api/resource-grants")).grants as Record<string, { groups?: string[] }>)["mcp:agenda"]?.groups ?? [];
    await api("PUT", "/api/resource-grants/mcp/agenda", { scope: "bots", bots: [ledger.id], groups: [] });
    const parentOf = async (id: string) => ((await api("GET", "/api/org")).units as { id: string; parentId: string | null }[]).find((one) => one.id === id)?.parentId ?? null;
    const unitOf = (id: string) => `${studioNode(`unit:${id}`)} button`;
    const tools = `[data-studio-node][data-key$="/family:bot:${ledger.id}:mcp"]`, tool = `[data-studio-what=tools] [data-studio-tool$="/bot:${ledger.id}%2Fmcp%2Fagenda"]`;
    const asks = async (title: string, name: string, ...said: string[]) => {
      await until(`document.querySelector("${card}").getAnimations().every(({ playState }) => playState === "finished")`, 5000);
      for (const words of [title, ...said]) expect(await evaluate(says(card, words)), words).toBe(true);
      expect(await evaluate(inView), `${name}: the question is whole on the screen`).toBe(true);
      await shot(name);
    };
    for (const [width, height, value] of [[1440, 900, "dark"], [1024, 768, "light"]] as const) {
      await skin(value);
      await evaluate(ENABLE_ADVANCED_UI);
      await open(width, height);
      await until(`!window.leavingStudio && ${has("[data-studio-swap]")}`, 60_000);
      await wears(value);
      await showing(STUDIO_SHOWN);
      await wholeMap();
      await drag(unitOf(engineering), unitOf(payables), () => shot(`12-unit-over-${width}-${value}`));
      await asks("Move Engineering to Payables?", `12-unit-into-${width}-${value}`);
      expect(await parentOf(engineering), "only asked").toBe(null);
      await until(press("Apply"), 10_000);
      await expect.poll(() => parentOf(engineering), { timeout: 10_000 }).toBe(payables);
      await until(press("Undo"), 10_000);
      await expect.poll(() => parentOf(engineering), { timeout: 10_000 }).toBe(null);

      await until(studioLook("resources"), 10_000);
      await wholeMap();
      // What a bot has is past the edge at this size: the wheel slides the map to it, as a person does.
      const slideTo = (selector: string) => expect.poll(async () => {
        const at = await evaluate(`(() => {
          const canvas = document.querySelector("[data-studio-canvas]").getBoundingClientRect(), node = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
          return { x: canvas.left + canvas.width / 2, y: canvas.top + canvas.height / 2, past: node ? node.right - (canvas.right - 24) : 1 };
        })()`) as Point & { past: number };
        if (at.past <= 0) return true;
        await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 80, deltaY: 0 });
        return false;
      }, { timeout: 15_000, interval: 150, message: `${selector} on the screen` }).toBe(true);
      await slideTo(tools);
      await click(`${tools} button`);
      // Opening brings the node into view by itself, and a wheel before its rows arrive would cut that short.
      await until(has(tool), 60_000).catch(async (error: Error) => {
        throw new Error(`${error.message}; the tools node holds: ${await evaluate(`document.querySelector("[data-studio-what=tools]")?.innerHTML.slice(0, 3000) ?? "no open node"`)}`);
      });
      await evaluate(`document.querySelector(${JSON.stringify(tool)}).scrollIntoView({ block: "nearest" })`);
      await middle(tool);
      // At this size the group the tool goes to is over the top of the map: the wheel brings it down, clear of the open node.
      if (width === 1440) await expect.poll(async () => {
        const at = await evaluate(`(() => {
          const canvas = document.querySelector("[data-studio-canvas]").getBoundingClientRect(), group = document.querySelector(${JSON.stringify(unitOf(fresh))}).getBoundingClientRect();
          return { x: canvas.left + 40, y: canvas.top + canvas.height / 2, over: canvas.top + 24 - group.top };
        })()`) as Point & { over: number };
        if (at.over <= 0) return true;
        await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: -80 });
        return false;
      }, { timeout: 15_000, interval: 150, message: "the group on the screen" }).toBe(true);
      await evaluate(`document.querySelector(${JSON.stringify(tool)}).scrollIntoView({ block: "nearest" })`);
      // Where the tool and the group do not fit on the screen together, the menu gives it as the drag does.
      if (width === 1440) await drag(tool, unitOf(fresh), async () => {
        expect(await evaluate(says("[data-studio-ghost]", "Give to Contracts"))).toBe(true);
        // A bot takes a tool as a group does (2026-12-27-88); the one it is dragged from has it already.
        const dimmed = (bot: Bot) => evaluate(`document.querySelector(${JSON.stringify(nodeOf(bot))}).hasAttribute("data-dim")`);
        expect(await dimmed(scout), "a bot without the tool takes it").toBe(false);
        expect(await dimmed(ledger), "the bot that has it does not").toBe(true);
        await shot(`13-tool-over-${width}-${value}`);
      });
      else {
        await until(`(() => { const give = document.querySelector(${JSON.stringify(`${tool} [data-studio-give]`)}); give?.click(); return Boolean(give); })()`, 10_000);
        await until(studioMenuItem("Give to…"), 10_000);
        await until(`Boolean([...document.querySelectorAll("[role=menu] [role=menuitem]")].find((one) => one.textContent.trim() === "The whole company"))`, 5000);
        await shot(`13-tool-menu-${width}-${value}`);
        await until(studioMenuItem("Contracts"), 5000);
        await until(`document.querySelector("${card}")?.getAttribute("aria-busy") === "false"`, 20_000);
      }
      await asks("Give agenda to Contracts?", `13-tool-given-${width}-${value}`, "Scout");
      await evaluate("document.documentElement.dir = 'rtl'");
      await asks("Give agenda to Contracts?", `13-tool-given-${width}-${value}-rtl`);
      await evaluate("document.documentElement.dir = 'ltr'");
      expect(await releaseOf(), "only asked").toEqual([]);
      await until(press("Apply"), 10_000);
      await expect.poll(releaseOf, { timeout: 10_000 }).toEqual([fresh]);
      await until(press("Undo"), 10_000);
      await expect.poll(releaseOf, { timeout: 10_000 }).toEqual([]);
      await until(studioLook("structure"), 10_000);
    }

    // A line pulled from a unit: what takes it stays lit, what does not says why, and it is asked before it is written.
    const linksNow = async () => (await api("GET", "/api/agent-links")).links as { id: string }[];
    const handle = "[data-studio-linker]";
    const pull = async (over: (to: Point) => Promise<void>) => {
      await mouse("mouseMoved", await middle(unitOf(payables)), { buttons: 0, button: "none" });
      const from = await middle(handle);
      await mouse("mousePressed", from, { buttons: 1 });
      const to = await middle(unitOf(engineering));
      await mouse("mouseMoved", { x: from.x + 8, y: from.y + 8 }, { buttons: 1 });
      await mouse("mouseMoved", to, { buttons: 1 });
      await until(has("[data-studio-link-ghost]"), 5000);
      await over(to);
      await mouse("mouseReleased", to, { buttons: 0 });
    };
    for (const [width, height, value] of [[1440, 900, "dark"], [1024, 768, "light"]] as const) {
      await skin(value);
      await open(width, height);
      await until(`!window.leavingStudio && ${has("[data-studio-swap]")}`, 60_000);
      await wears(value);
      await showing(STUDIO_SHOWN);
      // The units alone, all on the screen: a line is pulled between two of them.
      await until(STUDIO_SHOWN, 60_000);
      await evaluate(studioPress("See everything"));
      await rest(500);
      await pull(async () => {
        await rest(300);
        await shot(`14-pulling-${width}-${value}`);
      });
      await until(`document.querySelector("${card}")?.getAttribute("aria-busy") === "false"`, 20_000);
      await asks("Link Payables to Engineering?", `14-link-preview-${width}-${value}`);
      expect(await linksNow(), "only asked").toEqual([]);
      await until(press("Link"), 10_000);
      await expect.poll(async () => (await linksNow()).length, { timeout: 10_000 }).toBe(1);
      await pull(async () => {
        await until(has("[data-studio-link-refused]"), 10_000);
        await shot(`14-pull-refused-${width}-${value}`);
      });
      await until(studioMenu(`unit:${payables}`), 10_000);
      await until(studioMenuItem("Link to…"), 10_000);
      await until(`document.querySelector("[role=menu]")?.textContent.includes("Engineering")`, 10_000);
      await shot(`14-link-menu-${width}-${value}`);
      for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      for (const { id } of await linksNow()) await api("POST", `/api/agent-links/${id}/end`);
    }
    await skin("light");
    await open(390, 844);
    await until(has("[data-studio-swap]"), 60_000);
    await showing(has("[data-studio-list]"));
    await click('[data-studio-list] button[aria-label="Actions for Payables"]');
    await until(studioMenuItem("Link to…"), 10_000);
    await until(`document.querySelector("[role=menu]")?.textContent.includes("Engineering")`, 10_000);
    await shot("15-phone-link-menu");
    await until(studioMenuItem("Engineering"), 5000);
    await until(`document.querySelector("${card}")?.getAttribute("aria-busy") === "false"`, 20_000);
    await asks("Link Payables to Engineering?", "15-phone-link-preview");
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await evaluate(`localStorage.removeItem("dmz-advanced-mode")`);
    await open(390, 844);
    await until(has("[data-studio-swap]"), 60_000);
    await wears("light");
    await showing(has("[data-studio-list]"));
    await until(says("[data-studio-list]", "Being put together"), 60_000);
    await shot("9-phone-being-put-together");
    await click('[data-studio-list] button[aria-label="Activate the group Contracts"]');
    await shown("9-phone-activate-light");
    await click(`${card} .ui-button-primary`);
    await expect.poll(waits, { timeout: 10_000 }).toBe(false);
    await until(says("[data-studio-notice]", "Contracts is active."), 10_000);
    await until(`!${says("[data-studio-list]", "Being put together")} && !document.querySelector('[data-studio-list] button[aria-label="Activate the group Contracts"]')`, 10_000);
    await shot("9-phone-activated");
    await until(press("Undo"), 10_000);
    await expect.poll(waits, { timeout: 10_000 }).toBe(true);

    // From what is missing to where it is chosen, on the group's own page.
    await until(says("[data-studio-list]", "Being put together"), 20_000);
    await click('[data-studio-list] button[aria-label="Activate the group Contracts"]');
    await shown("10-phone-again");
    await evaluate(`[...document.querySelectorAll("${card} button")].find((one) => one.textContent.trim() === "Choose coordinator").click()`);
    await until(`document.activeElement?.getAttribute("aria-label") === "Coordinator"`, 20_000);
    expect(await evaluate(says('[data-settings-block="group-assembly"]', "No coordinator"))).toBe(true);
    await shot("10-phone-group-page");
    await evaluate(`document.querySelector('[data-settings-block="group-assembly"]').scrollIntoView({ block: "center" })`);
    await rest(400);
    expect(await evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
    await shot("11-phone-group-assembly");
  } catch (error) {
    if (page) {
      const file = join(process.env.DMZ_STUDIO_SHOTS ?? "/tmp", "studio-failure.png");
      await page.capture().then((image) => { writeFileSync(file, image); console.info(`Studio at the failure: ${file}`); }).catch(() => {});
    }
    throw error;
  } finally {
    page?.close();
    await page?.exited(10_000);
    await preview?.close();
    await fixture.close();
    rmSync(profile, { recursive: true, force: true });
  }
}, 900_000);
