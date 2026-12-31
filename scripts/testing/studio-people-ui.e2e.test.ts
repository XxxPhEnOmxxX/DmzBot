// People on the map (2026-12-27-90), in the real app over a real server and the fake engine: whoever answers for buying is
// created from the group's node with two channels, somebody else with the keyboard alone, both come in, and the map shows
// each where they belong and opens them: who administers, by mouse, keyboard and on a phone, and the person themselves. The messengers are the simulated one and mail goes to a loopback server.
// Run with DMZ_UI_E2E=1 (or with the pinned browser already installed). Screenshots go to DMZ_STUDIO_SHOTS when it is set.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { createMessengers } from "../../server/identity/messengers.ts";
import { createOrg } from "../../server/identity/org.ts";
import { personKeyOf } from "../../server/person-key.ts";
import { startIdentityServer, type IdentityServer } from "../../server/testing/identity-server.ts";
import { startMailbox } from "../../server/testing/mailbox.ts";
import { ENABLE_ADVANCED_UI, ensureUiBrowser, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import type { HeadlessPage } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { STUDIO_SHOWN, studioLook, studioMenu, studioMenuItem, studioNode, studioPress } from "./studio-page.ts";

const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping the Studio people UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

const BUYER = "new.buyer@example.test", CLERK = "new.clerk@example.test", PASSWORD = "harbor-violet-27-lantern";
const WAIT = { timeout: 30_000, interval: 100 };
const decoded = (data: string) => data.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
const has = (selector: string) => `Boolean(document.querySelector(${JSON.stringify(selector)}))`;

(enabled ? it : it.skip)("creates two people from the map, and shows each where they come to be, on a desk and on a phone", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const folder = mkdtempSync(join(tmpdir(), "dmz-studio-people-")), profile = mkdtempSync(join(tmpdir(), "dmz-studio-people-chrome-"));
  const mailbox = await startMailbox();
  let server: IdentityServer | undefined, preview: MountedPreview | undefined, own: MountedPreview | undefined, page: HeadlessPage | undefined;
  try {
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("../../server/testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, DMZ_TEST_MESSENGER_PROFILES: "1",
      DMZ_SIGNIN_SMTP_URL: mailbox.url,
    });
    const owner = server.ownerCookie();
    let unit = "", yard = "", office = "";
    await server.restart(() => server!.database((db) => {
      const org = createOrg(db), messengers = createMessengers(db, org.read), id = String(db.prepare("SELECT id FROM people WHERE profile_id = 'owner'").get()!.id);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => null, gaps: () => ({}) });
      unit = org.createUnit(id, { name: "Buying" }).id;
      // A group at work, not one being put together.
      db.prepare("UPDATE org_units SET assembling = 0 WHERE id = ?").run(unit);
      const channel = (kind: string, name: string) => {
        const made = messengers.add(id, { kind, name, place: { at: "company" }, default: { own: true } });
        return messengers.change(id, made.id, made.revision, { on: true }).id;
      };
      [yard, office] = [channel("free", "Yard"), channel("replies", "Office")];
    }));
    const fixture = { info: { url: `http://127.0.0.1:${server.port()}` }, auth: { cookie: owner } };
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    for (const bot of (await api("GET", "/api/bots?messages=0")).bots as { id: string; defaultBot?: object }[]) if (bot.defaultBot) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });

    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Studio", viewport: "width=device-width, initial-scale=1", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const shot = async (name: string) => { if (process.env.DMZ_STUDIO_SHOTS) writeFileSync(join(process.env.DMZ_STUDIO_SHOTS, `${name}.png`), await capture()); };
    const open = async (width: number, height: number) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      await send("Page.navigate", { url: preview!.previewUrl });
    };
    /** Opens the whole map until it shows `what`: the reading goes on arriving after the first nodes are up. */
    const onMap = async (what: string) => {
      await until(STUDIO_SHOWN, 300_000);
      await expect.poll(async () => {
        if (await evaluate(what)) return true;
        await evaluate(studioPress("Expand all"));
        await evaluate(studioPress("See everything"));
        return false;
      }, { timeout: 60_000, interval: 500, message: what }).toBe(true);
    };
    const key = async (name: string, code: number) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code, ...(name === "Enter" && type === "keyDown" && { text: "\r" }) }); };
    const type = (text: string) => send("Input.insertText", { text });
    const freshPassword = () => { server!.database((db) => { db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()); }); };
    const dialog = "[role=dialog], dialog[open]";
    const says = (selector: string, words: string) => `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "").includes(${JSON.stringify(words)})`;
    const field = (label: string) => `(() => { const one = [...document.querySelectorAll("label")].find((l) => l.textContent.trim() === ${JSON.stringify(label)}); return one && document.getElementById(one.htmlFor); })()`;
    const choose = (label: string, value: string) => evaluate(`(() => {
      const select = ${field(label)}?.parentElement.querySelector("select") ?? ${field(label)};
      if (!select) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(value)});
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    const pressText = (words: string) => `(() => { const one = [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === ${JSON.stringify(words)} && !button.disabled); one?.click(); return Boolean(one); })()`;
    const noSidewaysScroll = () => evaluate("document.documentElement.scrollWidth <= innerWidth");

    // Whoever answers for buying, from the group's node, with both channels.
    await open(1440, 900);
    await onMap(has(studioNode(`unit:${unit}`)));
    await until(studioMenu(`unit:${unit}`), 20_000);
    await until(studioMenuItem("New person"), 10_000);
    await until(`Boolean(${field("Email")})`, 10_000);
    await evaluate(`${field("Email")}.focus()`);
    await type(BUYER);
    await until(`Boolean(${field("Role")})`, 10_000);
    expect(await choose("Role", "responsible")).toBe(true);
    for (const name of ["Yard", "Office"]) await until(`(() => { const one = [...document.querySelectorAll("fieldset label")].find((l) => l.textContent.trim() === ${JSON.stringify(name)}); one?.querySelector("input").click(); return Boolean(one); })()`, 10_000);
    await until(says("[data-new-person-summary]", "Joins Buying"), 10_000);
    await shot("1-new-person");
    freshPassword();
    await until(pressText("Send the invite"), 10_000);
    await until(says(dialog, `We emailed the invite to ${BUYER}.`), 30_000);
    await until(pressText("Done"), 10_000);

    // Somebody else, a member with no channel, with the keyboard alone.
    await until(studioMenu(`unit:${unit}`), 20_000);
    const focused = "document.activeElement?.textContent.trim()";
    await until("Boolean(document.querySelector('[role=menu]'))", 10_000);
    await expect.poll(async () => { if (await evaluate(`${focused} === "New person"`)) return true; await key("ArrowDown", 40); return false; }, { timeout: 15_000, interval: 100 }).toBe(true);
    await key("Enter", 13);
    await until(`Boolean(${field("Email")})`, 10_000);
    await expect.poll(async () => { if (await evaluate(`document.activeElement === ${field("Email")}`)) return true; await key("Tab", 9); return false; }, { timeout: 15_000, interval: 100 }).toBe(true);
    await type(CLERK);
    freshPassword();
    await key("Enter", 13);
    await until(says(dialog, `We emailed the invite to ${CLERK}.`), 30_000);
    await key("Escape", 27);
    await until(`!${has("[data-new-person-summary]")}`, 10_000);

    // Before anybody accepts, they are outside the groups, by their address.
    await open(1440, 900);
    await onMap("/Other people/.test(document.querySelector('[data-studio-canvas]').textContent)");
    await shot("2-invited");

    // Both come in; the buyer says yes on each channel.
    const mailTo = (to: string) => mailbox.sent.filter((one) => one.to === to).map(({ data }) => decoded(data));
    const accept = async (email: string, name: string) => {
      await vi.waitFor(() => { expect(mailTo(email).length).toBeGreaterThan(0); }, WAIT);
      const token = /\/convite#([A-Za-z0-9_-]+)/.exec(mailTo(email)[0]!)![1]!;
      const entered = await server!.answer("POST", "/api/identity/invites/accept", undefined, {}, { token, name, password: PASSWORD });
      expect([entered.status, entered.body]).toEqual([200, { status: "done" }]);
      return entered.cookies.join("; ");
    };
    const buyer = await accept(BUYER, "New Buyer");
    await accept(CLERK, "New Clerk");
    await vi.waitFor(() => { expect(mailTo(BUYER)).toHaveLength(3); }, WAIT);
    const mine = async () => (await server!.answer("GET", "/api/me/messengers", buyer)).body as { codes: { id: string; channel: string; from: unknown }[]; linked: unknown[] };
    for (const [channel, name, phone] of [[yard, "Yard", "buyer-phone"], [office, "Office", "buyer-chat"]] as const) {
      const letter = mailTo(BUYER).find((text) => text.includes(name))!, link = new URL(/https:\/\/simulated\.invalid\/[^\s"<]+/.exec(letter)![0].replaceAll("&amp;", "&"));
      appendFileSync(join(folder, "in.jsonl"), `${JSON.stringify({ channel, kind: channel === yard ? "free" : "replies", news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: phone, kind: "direct" }, from: { id: phone, name: "Nina Buyer" }, text: link.searchParams.get("text") ?? link.searchParams.get("start") } })}\n`);
      await vi.waitFor(async () => { expect((await mine()).codes.filter((one) => one.channel === channel && one.from)).toHaveLength(1); }, WAIT);
      freshPassword();
      const code = (await mine()).codes.find((one) => one.channel === channel)!.id;
      expect((await server!.answer("POST", `/api/me/messengers/codes/${code}/confirm`, buyer, {}, {})).status, server!.output().slice(-2_000)).toBe(200);
    }
    const idOf = (email: string) => server!.database((db) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(email)!.id));
    const nodeOf = (email: string) => studioNode(`person:${personKeyOf(idOf(email))}`);

    // The buyer answers for Buying and the clerk, who was opened from it with the group filled in, is in it.
    await open(1440, 900);
    await onMap(`${says(nodeOf(BUYER), "New Buyer")} && ${says(nodeOf(CLERK), "New Clerk")}`);
    expect(await evaluate(says(nodeOf(BUYER), "Responsible"))).toBe(true);
    await shot("3-arrived");

    // Advanced: what the owner administers of the buyer is under them, in words.
    await evaluate(ENABLE_ADVANCED_UI);
    await open(1440, 900);
    await until(STUDIO_SHOWN, 300_000);
    await until(studioLook("resources"), 30_000);
    // What a person has is read up close: the search takes the map to them, as it does for whoever looks for them.
    await until("(() => { const one = document.querySelector('[data-studio-page] input[role=combobox]'); one?.focus(); return Boolean(one); })()", 10_000);
    await type("New Buyer");
    await until(`(() => { const one = [...document.querySelectorAll("[data-studio-page] [role=option]")].find((option) => option.textContent.includes("New Buyer")); return Boolean(one); })()`, 30_000);
    await key("Enter", 13);
    const channels = `[data-studio-node][data-key$="/family:person:${personKeyOf(idOf(BUYER))}:person-channel"]`;
    /** Opens a branch by its own button, once it is on the screen. */
    const openBranch = (selector: string) => until(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (node?.getAttribute("aria-expanded") === "false") node.querySelector("button[aria-expanded]")?.click(); return node?.getAttribute("aria-expanded") === "true"; })()`, 30_000);
    await openBranch(nodeOf(BUYER));
    await until(`(() => { const one = document.querySelector(${JSON.stringify(`${channels} button`)}); one?.click(); return Boolean(one); })()`, 30_000);
    await until("/Linked/.test(document.querySelector('[data-studio-canvas]').textContent)", 30_000);
    for (const name of ["Yard", "Office", "Web"]) expect(await evaluate(says("[data-studio-canvas]", name)), name).toBe(true);
    await shot("4-channels");

    // The buyer's node opens in place: the owner administers both their channels and their account. A press on it, then Enter.
    const person = `person:${personKeyOf(idOf(BUYER))}`, opened = `[data-studio-open="${person}"]`;
    await until(`(() => { const one = document.querySelector(${JSON.stringify(`${nodeOf(BUYER)} button[title]`)}); one?.click(); return Boolean(one); })()`, 30_000);
    await until(says(opened, BUYER), 30_000);
    for (const words of ["Channels you manage", "Undo link", "Invite to a channel", "Open in People"]) await until(says(opened, words), 10_000);
    await shot("7-open-admin");
    await key("Escape", 27);
    await until(`!${has(opened)}`, 10_000);
    await evaluate(`document.querySelector(${JSON.stringify(nodeOf(BUYER))}).focus()`);
    await key("Enter", 13);
    await until(says(opened, BUYER), 30_000);
    await key("Escape", 27);
    await until(`!${has(opened)}`, 10_000);

    // On a phone the row opens them as a page, and back returns to the same place of the list.
    await open(360, 780);
    const row = `[data-studio-row][data-key$="/${person}"]`, list = "document.querySelector('[data-studio-list]')";
    await until(`${has("[data-studio-list]")} || (document.querySelector("[data-studio-swap]")?.click(), false)`, 60_000);
    await until(`(() => { for (const shut of document.querySelectorAll("[data-studio-list] [aria-expanded=false]")) shut.click(); return ${has(row)}; })()`, 60_000);
    await evaluate(`document.querySelector(${JSON.stringify(row)}).scrollIntoView({ block: "end" })`);
    const scrolled = await evaluate(`${list}.scrollTop`);
    await evaluate(`document.querySelector(${JSON.stringify(row)}).click()`);
    const sheet = `[data-bot-page="${person}"]`;
    await until(says(sheet, BUYER), 30_000);
    expect(await noSidewaysScroll()).toBe(true);
    await shot("8-phone-open");
    await until(`(() => { const one = document.querySelector("[data-bot-page-back]"); one?.click(); return Boolean(one); })()`, 10_000);
    await until(`!${has(sheet)}`, 10_000);
    expect(await evaluate(`${list}.scrollTop`)).toBe(scrolled);

    // The buyer, on their own node: their channels, the web and their accounts, in the simple mode too.
    own = await mountPreview({ info: fixture.info, auth: { cookie: buyer } }, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Studio", viewport: "width=device-width, initial-scale=1", logLevel: "warn" });
    await evaluate(`localStorage.clear()`);
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: own.previewUrl });
    // Their map holds two groups' worth of nodes, too few to tell by the zoom what shows: the list takes them there.
    await until(`${has("[data-studio-list]")} || (document.querySelector("[data-studio-swap]")?.click(), false)`, 300_000);
    await until(`(() => { const one = document.querySelector(${JSON.stringify(row)}); one?.click(); return Boolean(one); })()`, 60_000);
    for (const words of ["Web: active", "My channels", "Yard", "Office", "Nina Buyer"]) await until(says(opened, words), 30_000);
    expect(await evaluate(says(opened, "Channels you manage"))).toBe(false);
    await shot("9-open-own");

    // Right to left and dark: the window is whole on the screen and nothing scrolls sideways.
    await evaluate(`localStorage.setItem("dmz-skin", "midnight")`);
    await open(1024, 768);
    await until(`document.documentElement.dataset.skin === "midnight"`, 20_000);
    await onMap(has(studioNode(`unit:${unit}`)));
    await evaluate("document.documentElement.dir = 'rtl'");
    await until(studioMenu(`unit:${unit}`), 20_000);
    await until(studioMenuItem("New person"), 10_000);
    await until(`Boolean(${field("Email")})`, 10_000);
    await until(`document.querySelector("${dialog}").getAnimations({ subtree: true }).every(({ playState }) => playState === "finished")`, 5000);
    expect(await evaluate(`(() => { const r = document.querySelector("${dialog}").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()`)).toBe(true);
    expect(await noSidewaysScroll()).toBe(true);
    await shot("5-rtl-dark");
    await key("Escape", 27);

    // A phone, 360 px: the list has them, without sideways scroll.
    await evaluate(`localStorage.removeItem("dmz-advanced-mode")`);
    await open(360, 780);
    await until(`${has("[data-studio-list]")} || (document.querySelector("[data-studio-swap]")?.click(), false)`, 60_000);
    await until(says("[data-studio-list]", "New Buyer"), 60_000);
    expect(await noSidewaysScroll()).toBe(true);
    await shot("6-phone");

    // There is no menu of the company there: the list offers the whole invitation itself, group and channels.
    for (const skin of ["daylight", "midnight"]) {
      await evaluate(`localStorage.setItem("dmz-skin", "${skin}")`);
      await open(390, 844);
      await until(`document.documentElement.dataset.skin === "${skin}"`, 20_000);
      await until(`${has("[data-studio-list]")} || (document.querySelector("[data-studio-swap]")?.click(), false)`, 60_000);
      await until(`document.querySelector("[data-studio-list]")?.textContent.includes("New person")`, 60_000);
      await shot(`10-phone-list-${skin}`);
      await until(pressText("New person"), 10_000);
      await until(`Boolean(${field("Group")}) && Boolean(document.querySelector("fieldset"))`, 30_000);
      expect(await noSidewaysScroll()).toBe(true);
      // The window fades in: the picture waits until nothing of the list shows through it.
      await until(`(() => { let one = document.querySelector("fieldset"); while (one && getComputedStyle(one).opacity === "1") one = one.parentElement; return !one; })()`, 5000);
      await until(`document.getAnimations().every((one) => one.playState === "finished" || one.effect.getTiming().iterations === Infinity)`, 5000);
      await shot(`11-phone-new-person-${skin}`);
      await key("Escape", 27);
      await until(`!${has("fieldset")}`, 10_000);
    }
  } catch (error) {
    if (page) {
      const file = join(process.env.DMZ_STUDIO_SHOTS ?? tmpdir(), "studio-people-failure.png");
      await page.capture().then((image) => { writeFileSync(file, image); console.info(`Studio at the failure: ${file}`); }).catch(() => {});
    }
    throw error;
  } finally {
    page?.close();
    await page?.exited(10_000);
    await preview?.close();
    await own?.close();
    await server?.stop();
    await mailbox.close();
    rmSync(folder, { recursive: true, force: true });
    rmSync(profile, { recursive: true, force: true });
  }
}, 900_000);
