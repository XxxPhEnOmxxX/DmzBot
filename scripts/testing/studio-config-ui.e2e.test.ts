// Configuring a bot on the map, in the real app over the fake engine, with the browser's own mouse and keys: its name in the
// chat, "Configure" and F2 open its card; a skill comes in from an address and is turned on after it is read; the skills
// of each origin say what may be done with them; who does not manage connections takes tools away and gives none back;
// and Tools, Folders and Skills fit a phone.
// Run with DMZ_UI_E2E=1 (or with the pinned browser already installed). Screenshots go to DMZ_STUDIO_SHOTS when it is set.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { type IdentityServer, startIdentityServer } from "../../server/testing/identity-server.ts";
import { releaseMcpServers } from "../../server/testing/mcp-release.ts";
import { ensureUiBrowser, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import type { HeadlessPage } from "./headless-chrome.ts";
import { type MountedPreview, mountPreview, onChat } from "./preview-fixture.ts";
import { STUDIO_SHOWN, studioMenu, studioMenuItem, studioMouse, studioNode } from "./studio-page.ts";

const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping the Studio configuration UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

const GITHUB = new URL("../../server/testing/fake-github-fetch-hooks.mjs", import.meta.url).href;
const has = (selector: string) => `Boolean(document.querySelector(${JSON.stringify(selector)}))`;
const skill = (name: string) => `---\nname: ${name}\ndescription: Does ${name}.\n---\n\nSTEPS OF ${name.toUpperCase()}\n`;

(enabled ? it : it.skip)("configures a bot where it is, with what each person may do", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const scratch = mkdtempSync(join(tmpdir(), "dmz-studio-config-")), project = join(scratch, "project");
  for (const [folder, name] of [[".agents/skills", "deploy"], [".claude/skills", "review"]] as const) {
    mkdirSync(join(project, folder, name), { recursive: true });
    writeFileSync(join(project, folder, name, "SKILL.md"), skill(name));
  }
  let server: IdentityServer | undefined, page: HeadlessPage | undefined;
  const previews: MountedPreview[] = [];
  try {
    server = await startIdentityServer({ NODE_OPTIONS: `--import ${GITHUB}` }, { language: "en" });
    const owner = server.ownerCookie(), helper = server.cookieFor(["bots.manage"]);
    const ok = async (method: string, path: string, body: unknown = {}, who = owner): Promise<any> => {
      const answer = await server!.answer(method, path, who, {}, body);
      expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
      return answer.body;
    };
    const { id: unit } = (await ok("POST", "/api/org/units", { name: "Payables" })).unit;
    await ok("PUT", `/api/org/units/${unit}/people/${(await ok("GET", "/api/identity/me")).person.id}`, { role: "responsible" });
    const { id: bot } = (await ok("POST", "/api/bots", { name: "Ledger" })).bot;
    await ok("PUT", `/api/bots/${bot}/unit`, { unitId: unit });
    await ok("PATCH", `/api/bots/${bot}`, { cwd: project });
    for (const name of ["notes", "board"]) await ok("POST", "/api/mcp/servers", { name, command: process.execPath, args: ["-e", "process.exit(0)"] });
    await server.restart((dataDir) => releaseMcpServers(dataDir, ["notes", "board"]));
    for (const name of ["notes", "board"]) await ok("PATCH", `/api/mcp/servers/${name}`, { enabled: true });
    const { people } = await ok("GET", "/api/team/people"), them = people.find(({ email }: { email: string }) => email === "person1@example.test").key;
    await ok("PUT", `/api/bots/${bot}/access`, { everyone: "none", people: { [them]: "edit" } });
    for (const who of [owner, helper]) for (const one of (await ok("GET", "/api/bots?messages=0", {}, who)).bots) if (one.defaultBot) await ok("PATCH", `/api/bots/${one.id}`, { welcomed: true }, who);
    const saved = async () => (await ok("GET", "/api/bots?messages=0")).bots.find(({ id }: { id: string }) => id === bot);
    const skills = async () => Object.fromEntries((await ok("GET", `/api/bots/${bot}/skills`)).skills.map((one: { name: string }) => [one.name, one])) as Record<string, { origin?: string; enabled: boolean; source?: string }>;

    const as = async (cookie: string) => {
      const preview = await mountPreview({ info: { url: `http://127.0.0.1:${server!.port()}` }, auth: { cookie } }, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Configuration", logLevel: "warn" });
      previews.push(preview);
      return preview.previewUrl;
    };
    const mine = await as(owner), theirs = await as(helper);
    page = await openHeadlessChrome(join(scratch, "chrome"));
    const { send, evaluate, until, capture } = page, { click } = studioMouse(page);
    const shot = async (name: string) => { if (process.env.DMZ_STUDIO_SHOTS) writeFileSync(join(process.env.DMZ_STUDIO_SHOTS, `config-${name}.png`), await capture()); };
    const size = (width: number, height: number) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
    const open = async (url: string, width: number, height: number) => { await size(width, height); await send("Page.navigate", { url }); };
    const key = async (name: string, code: number) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code }); };
    const type = (text: string) => send("Input.insertText", { text });
    // Enter needs its character for a button to be pressed by it.
    const enter = async () => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); };
    const node = studioNode(`bot:${bot}`), inside = (what: string) => `[data-studio-open="bot:${bot}"][data-studio-what=${what}]`;
    const row = (name: string) => `[data-studio-item$="/${name}"]`;
    const press = (selector: string, label: string) => `(() => { const one = [...document.querySelectorAll(${JSON.stringify(`${selector} button`)})].find((button) => (button.getAttribute("aria-label") ?? button.textContent).trim().startsWith(${JSON.stringify(label)})); if (!one || one.disabled) return false; one.click(); return true; })()`;
    const read = (selector: string) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`) as Promise<string>;
    const parts = (name: string) => evaluate(`(() => { const row = document.querySelector(${JSON.stringify(row(name))}); return { toggle: row.querySelector("[role=switch]")?.getAttribute("aria-checked") ?? null, menu: Boolean(row.querySelector("[aria-haspopup=menu]")) }; })()`);
    const map = async () => {
      await until(STUDIO_SHOWN, 300_000);
      // "See everything" may stop so far out that bots are not drawn; the search takes the map to this one.
      await click('input[aria-label="Find on the map"]');
      await type("Ledger");
      await key("Enter", 13);
      await until(has(node), 20_000);
    };
    const configure = async () => {
      await until(studioMenu(`bot:${bot}`), 20_000);
      await until(studioMenuItem("Configure"), 10_000);
      await until(has(inside("card")), 20_000);
    };
    const family = async (name: string, what: string) => {
      await until(press(`${inside("card")} [data-card-families]`, name), 20_000);
      await until(has(inside(what)), 20_000);
    };

    // Its name in the chat opens the card on the map, with the conversation where it was.
    await open(onChat(mine, bot), 1440, 900);
    const MESSAGE = '[data-studio-chat] textarea[aria-label="Message Ledger"]';
    await until(has(MESSAGE), 300_000);
    await click("[data-chathead-pill], [data-thread-tabs-bot]");
    await until(has(inside("card")), 20_000);
    expect(await evaluate(`${has("[data-studio-chat=beside]")} && !document.querySelector("[aria-labelledby=bot-settings-title]")`)).toBe(true);
    await shot("1-card-beside-chat");

    // Where both do not fit the map comes over the conversation, which waits with what was being written.
    await click(MESSAGE);
    await type("half a message");
    await size(900, 800);
    await until(`!${has("[data-studio-map]:not([hidden])")}`, 10_000);
    // A new bot's conversation has nothing to scroll: room is put above it, and the person reads partway up.
    const scrolled = `document.querySelector("[data-studio-chat] [role=log]").closest(".overflow-y-auto")`;
    await evaluate(`(() => { const room = document.createElement("div"); room.style.cssText = "height:3000px;flex:none"; document.querySelector("[data-studio-chat] [role=log]").prepend(room); ${scrolled}.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true })); ${scrolled}.scrollTop = 1200; return true; })()`);
    await expect.poll(() => evaluate(`${scrolled}.scrollTop`), { timeout: 10_000, message: "read partway up" }).toBe(1200);
    await click("[data-chathead-pill], [data-thread-tabs-bot]");
    await until(`${has("[data-studio-back-to-chat]")} && ${has(inside("card"))}`, 20_000);
    await shot("2-card-over-chat");
    await click("[data-studio-back-to-chat]");
    await until(`document.querySelector(${JSON.stringify(MESSAGE)})?.closest("[inert]") === null`, 10_000);
    expect(await evaluate(`document.querySelector(${JSON.stringify(MESSAGE)}).value`)).toBe("half a message");
    expect(await evaluate(`${scrolled}.scrollTop`), "the conversation is where it was read").toBe(1200);

    // F2 on the bot, and Escape puts it away.
    await size(1440, 900);
    await click("[data-chat-pane-close]");
    await map();
    if (await evaluate(has(inside("card")))) await evaluate(press(inside("card"), "Close"));
    await until(`!${has(inside("card"))}`, 10_000);
    await evaluate(`document.querySelector(${JSON.stringify(node)}).focus(); true`);
    await key("F2", 113);
    await until(has(inside("card")), 20_000);
    await family("Skills", "skills");

    // From an address: it comes turned off, is read, and is turned on from there.
    await until(press(inside("skills"), "Add a skill"), 10_000);
    await click('input[aria-label="Import a skill"]');
    await type("https://github.com/example/skills/tree/main/skills/invoices");
    await until(press("[role=dialog]", "Import"), 10_000);
    await expect.poll(async () => (await skills()).invoices?.enabled, { timeout: 20_000 }).toBe(false);
    await shot("3-imported");
    await key("Escape", 27);
    await until(has(row("invoices")), 20_000);
    expect(await parts("invoices")).toEqual({ toggle: "false", menu: true });
    await until(`(() => { const name = document.querySelector(${JSON.stringify(`${row("invoices")} button`)}); name?.click(); return Boolean(name); })()`, 10_000);
    await until("document.body.innerText.includes('READ EVERY INVOICE TWICE')", 20_000);
    await shot("4-read");
    await until(press("body", "Turn on…"), 10_000);
    await until(press("[data-studio-inline-preview]", "Apply"), 20_000);
    await expect.poll(async () => (await skills()).invoices?.enabled, { timeout: 20_000 }).toBe(true);
    await shot("5-skills");

    // The skills of each origin, each with what may be done with it. An address is for a server with no library, whose skills come from it.
    await ok("PATCH", "/api/config", { features: { skillsLibrary: true } });
    await ok("POST", "/api/skills-library", { text: skill("closing") });
    await ok("PATCH", "/api/skills-library/closing", { enabled: true });
    await ok("PATCH", "/api/skills-library/closing", { groups: [unit] });
    await until(["closing", "deploy", "review", "invoices"].map((name) => has(row(name))).join(" && "), 30_000);
    // The sector's row is drawn before the reading says it was given to the sector, which is what brings its switch.
    await until(has(`${row("closing")} [role=switch]`), 30_000);
    expect({ sector: await parts("closing"), project: await parts("deploy"), engine: await parts("review"), imported: await parts("invoices") }).toMatchInlineSnapshot(`
      {
        "engine": {
          "menu": false,
          "toggle": "true",
        },
        "imported": {
          "menu": true,
          "toggle": "true",
        },
        "project": {
          "menu": false,
          "toggle": null,
        },
        "sector": {
          "menu": true,
          "toggle": "true",
        },
      }
    `);
    expect(await read(row("closing"))).toContain("Payables");

    // Who does not manage connections takes a tool away, and is told why it cannot come back.
    await open(theirs, 1440, 900);
    await map();
    await configure();
    await family("Tools", "tools");
    await until(has(`${row("notes")} [role=switch][aria-checked=true]`), 30_000);
    await shot("6-tools-less");
    await click(`${row("notes")} [role=switch]`);
    await expect.poll(async () => (await saved()).mcpServers, { timeout: 20_000 }).toEqual(["board"]);
    await until(`!${has(`${row("notes")} [role=switch]`)}`, 20_000);
    expect(await read(row("notes"))).toMatch(/connections/i);
    expect(await evaluate(press(inside("tools"), "Use all"))).toBe(false);
    expect((await server.answer("PATCH", `/api/bots/${bot}`, helper, {}, { mcpServers: null })).status).toBe(403);
    expect((await saved()).mcpServers).toEqual(["board"]);
    await shot("7-tools-taken");

    // A phone: the card is a page, and each family opens inside it.
    await open(mine, 390, 844);
    await until(has("[data-studio-list] [data-studio-row]"), 60_000);
    await until(`(() => { document.querySelector("[data-studio-swap]").click(); return true; })()`);
    await map();
    await until(studioMenu(`bot:${bot}`), 20_000);
    await until(studioMenuItem("Configure"), 10_000);
    await until(has(`[data-bot-page="bot:${bot}"]`), 20_000);
    expect(await evaluate(has("[data-studio-open]")), "no node floats on a phone").toBe(false);
    for (const [name, what] of [["Tools", "tools"], ["Folders", "folders"], ["Skills", "skills"]] as const) {
      const body = `[data-bot-page] [data-card-family=${what}]`;
      await until(press("[data-bot-page] [data-card-families]", name), 20_000);
      await until(has(body), 20_000);
      await expect.poll(() => evaluate(`(() => { const box = document.querySelector(${JSON.stringify(body)}).getBoundingClientRect(); return box.width > 0 && box.left >= 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()`), { timeout: 10_000, message: `${name} on a phone` }).toBe(true);
      expect(await evaluate(`[...document.querySelectorAll(${JSON.stringify(`${body} *`)})].filter((one) => { const box = one.getBoundingClientRect(); return box.width > 0 && box.right > innerWidth + 1; }).length`), `${name}: cut at the side`).toBe(0);
      await shot(`8-phone-${what}`);
    }
    // Turning the screen keeps what was open and what was typed and not saved.
    const folder = "[data-card-family=folders] input";
    await until(press("[data-bot-page] [data-card-families]", "Folders"), 20_000);
    await until(has(`[data-bot-page] ${folder}`), 20_000);
    await evaluate(`(() => { const field = document.querySelector("[data-bot-page] ${folder}"); field.focus(); field.select(); return true; })()`);
    await type("/srv/half-typed");
    await size(1440, 900);
    await until(`!${has("[data-bot-page]")} && ${has(`${inside("folders")} input`)}`, 20_000);
    expect(await evaluate(`document.querySelector(${JSON.stringify(`${inside("folders")} input`)}).value`), "the draft on the wide screen").toBe("/srv/half-typed");
    await size(390, 844);
    await until(has(`[data-bot-page] ${folder}`), 20_000);
    expect(await evaluate(`document.querySelector("[data-bot-page] ${folder}").value`), "the draft back on the phone").toBe("/srv/half-typed");
    // A finger's targets, on a screen that is touched.
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await expect.poll(() => evaluate(`matchMedia("(pointer: coarse)").matches`), { timeout: 10_000 }).toBe(true);
    const small = () => evaluate(`[...document.querySelectorAll("[data-bot-page] :is(button, input, select, textarea, [role=switch], a[href])")].flatMap((one) => { const box = one.getBoundingClientRect(); if (!box.height) return []; const around = getComputedStyle(one, "::before"), reach = around.content !== "none" && around.position === "absolute" ? -2 * Math.min(0, parseFloat(around.top) || 0) : 0; return box.height + reach < 39.5 ? [(one.getAttribute("aria-label") ?? one.textContent.trim() ?? one.tagName).slice(0, 40) + " " + Math.round(box.height + reach)] : []; })`);
    for (const name of ["Tools", "Folders", "Skills"]) {
      await until(press("[data-bot-page] [data-card-families]", name), 20_000);
      await until(has(`[data-bot-page] [data-card-family=${name.toLowerCase()}]`), 20_000);
      expect.soft(await small(), `${name}: targets under 40px`).toEqual([]);
    }
    // With the keyboard alone and no motion: each family line is reached by Tab, opens and closes by Enter, and every
    // back button and the family lines are a finger wide.
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    const focused = (name: string) => evaluate(`(document.activeElement?.closest("[data-card-families]") && document.activeElement.textContent.trim().startsWith(${JSON.stringify(name)})) || false`);
    for (const name of ["Tools", "Folders", "Skills"]) {
      await evaluate(`document.querySelector("[data-bot-page-back]").focus()`);
      let reached = false;
      for (let presses = 0; presses < 120 && !(reached = await focused(name) as boolean); presses += 1) await key("Tab", 9);
      expect(reached, `${name} by Tab`).toBe(true);
      const open = () => evaluate("document.activeElement.getAttribute('aria-expanded')"), was = await open();
      await enter();
      await expect.poll(open, { timeout: 10_000, message: `${name} by Enter` }).toBe(was === "true" ? "false" : "true");
    }
    expect(await evaluate(`[...document.querySelectorAll("[data-bot-page-back], [data-bot-page] [data-card-families] > button")].filter((one) => one.getBoundingClientRect().height < 40).length`), "targets under 40px").toBe(0);
    expect(await evaluate("document.documentElement.scrollWidth <= innerWidth"), "nothing past the edge").toBe(true);
    await shot("8-phone-keyboard");
    expect(await evaluate(`[[4, 4], [innerWidth - 4, 4], [30, 30], [innerWidth / 2, innerHeight - 4]].every(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest("[data-bot-page]")))`), "the page is the whole screen").toBe(true);
    if (!(await evaluate(has("[data-bot-page] [data-card-family]")))) await until(press("[data-bot-page] [data-card-families]", "Tools"), 10_000);
    await until(has("[data-bot-page] [data-card-family]"), 10_000);
    // The phone's back closes one level at a time: the family, then the page.
    await evaluate("history.back()");
    await until(`!${has("[data-bot-page] [data-card-family]")} && ${has("[data-bot-page]")}`, 10_000);
    await evaluate("history.back()");
    await until(`!${has("[data-bot-page]")}`, 10_000);
  } catch (error) {
    if (page) {
      const file = join(process.env.DMZ_STUDIO_SHOTS ?? tmpdir(), "studio-config-failure.png");
      await page.capture().then((image) => { writeFileSync(file, image); console.info(`Studio at the failure: ${file}`); }).catch(() => {});
    }
    throw error;
  } finally {
    page?.close();
    await page?.exited(10_000);
    for (const preview of previews) await preview.close();
    await server?.stop();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 900_000);
