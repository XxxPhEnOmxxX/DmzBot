// An entry channel on the Studio's map, in the real app over the fake engine: its node opens in place, a bot is linked to a
// slot and taken out by the node's own buttons, the map's menu links too, and the list on a phone has that menu
// (2026-12-27-99). And the triggers of a bot on a channel people talk through: made, turned on, fired by the channel
// falling, turned off and removed from the channel's node, over the simulated service; and in Portuguese the triggers of a
// word and of new people on a followed group, made on the screen and fired, with the group modes the product keeps off turned
// on in the server under test alone (group-whole-reads-hooks.mjs). Run with DMZ_UI_E2E=1 (or with the pinned browser already installed). Screenshots go to
// DMZ_STUDIO_SHOTS when it is set.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import type { FlowDocument } from "../../shared/event-channel.ts";
import type { MessengerView } from "../../shared/messengers.ts";
import { readSeal } from "../../server/messengers/seal.ts";
import { sealSender } from "../../server/messengers/sender.ts";
import { startIdentityServer, type IdentityServer } from "../../server/testing/identity-server.ts";
import { launchVerificationServer } from "../control-dmz.ts";
import { ENABLE_ADVANCED_UI, ensureUiBrowser, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import type { HeadlessPage } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { STUDIO_SHOWN, studioMenu, studioMenuItem, studioMouse, studioNode, studioPress } from "./studio-page.ts";

const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping the Studio events UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

const flow = JSON.parse(readFileSync(new URL("../../server/testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const pressText = (label: string) => `(() => { const one = [...document.querySelectorAll("button")].find((button) => (button.getAttribute("aria-label") ?? button.textContent.trim()) === ${JSON.stringify(label)} && !button.disabled); one?.click(); return Boolean(one); })()`;
/** Scrolls the open node until the button is in it, and says whether what lies at its middle is the button itself, with the
 * node's foot above the map's pill and clear of the small map. */
const reachable = (label: string) => `(() => {
  const one = [...document.querySelectorAll("[data-studio-open] button")].find((button) => button.textContent.trim() === ${JSON.stringify(label)} && !button.disabled);
  if (!one) return false;
  const scroller = one.closest(".overflow-y-auto"), over = one.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
  if (over > 0) scroller.scrollTop += over;
  const box = one.getBoundingClientRect(), card = scroller.parentElement.getBoundingClientRect();
  const pill = document.querySelector("[data-studio-talk]")?.getBoundingClientRect(), small = document.querySelector("[data-studio-minimap]")?.getBoundingClientRect();
  const on = (other) => other && card.left < other.right && card.right > other.left && card.top < other.bottom && card.bottom > other.top;
  return one.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) && !on(pill) && !on(small);
})()`;
const says = (text: string) => `document.body.textContent.includes(${JSON.stringify(text)})`;

(enabled ? it : it.skip)("opens an event channel on the map, links and takes out its bots, and has the menu on a phone", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const fixture = await launchVerificationServer(process.env);
  const profile = mkdtempSync(join(tmpdir(), "dmz-studio-events-chrome-"));
  let preview: MountedPreview | undefined, page: HeadlessPage | undefined;
  try {
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    for (const bot of (await api("GET", "/api/bots?messages=0")).bots as { id: string; defaultBot?: object }[]) if (bot.defaultBot) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    const made: string[] = [];
    for (const name of ["Ledger", "Review"]) made.push(((await api("POST", "/api/bots", { name })).bot as { id: string }).id);
    const [ledger, review] = made as [string, string];
    const edits = [{ channel: { name: "Orders" } }, ...flow.nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [ledger] } }];
    const channel = ((await api("POST", "/api/event-channels", { edits })).channel as { id: string }).id;
    const node = `event-channel:${channel}`;
    const filled = async () => ((await api("GET", `/api/event-channels/${channel}`)).channel.slots as { slot: string; bots?: string[] }[])
      .filter(({ bots }) => bots?.length).map(({ slot, bots }) => `${slot}:${[...bots!].sort().join("+")}`).sort();

    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Studio", viewport: "width=device-width, initial-scale=1", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const shot = async (name: string) => { if (process.env.DMZ_STUDIO_SHOTS) writeFileSync(join(process.env.DMZ_STUDIO_SHOTS, `${name}.png`), await capture()); };
    const open = async (width: number, height: number) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      await send("Page.navigate", { url: preview!.previewUrl });
    };
    const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const press = (label: string) => until(pressText(label), 30_000);
    const { click } = studioMouse(page);

    await open(1440, 900);
    await until(STUDIO_SHOWN, 300_000);
    // A simple map draws no channel.
    await evaluate(ENABLE_ADVANCED_UI);
    await until(`Boolean(document.querySelector(${JSON.stringify(studioNode(node))}))`, 60_000);
    await evaluate(studioPress("See everything"));
    await click(`${studioNode(node)} button`);
    await until(says("Where it goes"), 30_000);
    expect(await evaluate(says("Event channel"))).toBe(true);
    await shot("events-1-open");

    // The free slot, by the node's own button.
    await press("Link to…");
    await press("Review");
    await until(says("Which slot?"), 10_000);
    await shot("events-2-slot");
    await evaluate(`[...document.querySelectorAll("[role=dialog] li button")].at(-1).click()`);
    await expect.poll(filled, { timeout: 20_000 }).toEqual([`north-team:${ledger}`, `south-team:${review}`]);

    // The page drops a second change while the first is in flight: each step waits for the page to say the last one is done.
    const saved = async () => { await until(says("Saved"), 20_000); await rest(2_000); };
    await saved();
    await press("Take out the link to Ledger");
    await expect.poll(filled, { timeout: 20_000 }).toEqual([`south-team:${review}`]);
    await saved();

    // The same from the map's menu, onto a slot that is taken: the person chooses to share it.
    await until(studioMenu(node), 10_000);
    await until(studioMenuItem("Link to…"), 10_000);
    await until(studioMenuItem("Ledger"), 10_000);
    await until(says("Which slot?"), 10_000);
    await evaluate(`[...document.querySelectorAll("[role=dialog] li button")].at(-1).click()`);
    await press("Share between them");
    await rest(3_000);
    await evaluate(pressText("Apply"));
    await expect.poll(filled, { timeout: 20_000 }).toEqual([`south-team:${[ledger, review].sort().join("+")}`]);
    await shot("events-3-shared");

    await open(390, 844);
    await until("Boolean(document.querySelector('[data-studio-list] [data-studio-row]'))", 300_000);
    await press("Actions for Orders");
    await until(studioMenuItem("Link to…"), 10_000);
    await shot("events-4-phone");
    expect(await evaluate("document.documentElement.scrollWidth")).toBeLessThanOrEqual(390);
  } finally {
    page?.close();
    await page?.exited(10_000);
    await preview?.close();
    await fixture.close();
    rmSync(profile, { recursive: true, force: true });
  }
}, 900_000);

(enabled ? it : it.skip)("makes a trigger on a bot's link to a channel, turns it on, sees it fire, and takes it away", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const folder = mkdtempSync(join(tmpdir(), "dmz-studio-triggers-")), profile = mkdtempSync(join(tmpdir(), "dmz-studio-events-chrome-"));
  let server: IdentityServer | undefined, preview: MountedPreview | undefined, page: HeadlessPage | undefined;
  try {
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("../../server/testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
    }, { features: { singleLine: true } });
    const fixture = { info: { url: `http://127.0.0.1:${server.port()}` }, auth: { cookie: server.ownerCookie() } };
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    const desk = String(((await api("POST", "/api/bots", { name: "desk", visibility: "everyone" })).bot as { id: string }).id);
    for (const bot of (await api("GET", "/api/bots?messages=0")).bots as { id: string; defaultBot?: object }[]) if (bot.defaultBot) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    const operation = { op: "add_channel", kind: "simulated", name: "Office", place: { at: "company" }, bot: { bot: desk } };
    const { mark } = await api("POST", "/api/studio/preview", { operations: [operation] });
    await api("POST", "/api/studio/apply", { operations: [operation], mark });
    const channelNow = async () => ((await api("GET", "/api/messengers")).channels as MessengerView[])[0]!;
    const made = await channelNow(), channel = made.id;
    const say = (more: object) => appendFileSync(join(folder, "in.jsonl"), `${JSON.stringify({ channel, ...more })}\n`);
    await api("POST", `/api/messengers/${channel}/connect`, { revision: made.revision, fields: {} });
    await expect.poll(async () => (await channelNow()).state, { timeout: 60_000 }).toBe("on");
    // The service has the channel once somebody wrote.
    say({ news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "lia", kind: "direct" }, from: { id: "lia" }, text: "hi" } });
    const triggers = async () => (await channelNow()).links[0]!.triggers;

    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Studio", viewport: "width=device-width, initial-scale=1", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const shot = async (name: string) => { if (process.env.DMZ_STUDIO_SHOTS) writeFileSync(join(process.env.DMZ_STUDIO_SHOTS, `${name}.png`), await capture()); };
    const open = async (width: number, height: number) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      await send("Page.navigate", { url: preview!.previewUrl });
      await until(STUDIO_SHOWN, 300_000);
    };
    const press = (label: string) => until(pressText(label), 30_000);
    const inNode = `document.querySelector("[data-studio-open]")`, section = `document.querySelector('[data-channel-section="triggers"]')`;
    const type = (label: string, text: string) => until(`(() => { const one = document.querySelector('[role=dialog] [aria-label=${JSON.stringify(label)}]'); if (!one) return false; Object.getOwnPropertyDescriptor(one.constructor.prototype, "value").set.call(one, ${JSON.stringify(text)}); one.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`, 30_000);
    /** Opens the channel's node on the map, and on it the link of its bot, where the triggers are. */
    const link = async () => {
      await expect.poll(async () => {
        if (await evaluate(`Boolean(${section})`)) return true;
        if (await evaluate(`(() => { const one = ${inNode}?.querySelector('button[title="desk"]'); one?.click(); return Boolean(one); })()`)) return false;
        if (!await evaluate(`(() => { const one = document.querySelector(${JSON.stringify(`${studioNode(`channel:${channel}`)} [title="Office"]`)}); one?.click(); return Boolean(one); })()`)) await evaluate(studioPress("Expand all"));
        return false;
      }, { timeout: 90_000, interval: 700, message: "the link's triggers on the channel's node" }).toBe(true);
    };

    await open(1440, 900);
    // A channel is drawn on the map in the advanced mode alone.
    await evaluate(ENABLE_ADVANCED_UI);
    await open(1440, 900);
    await link();

    // The link takes no part in groups, so only the channel falling can be chosen.
    await press("Add trigger");
    await until(says("This bot may not take part in groups on this channel."), 30_000);
    await type("Trigger name", "Office fell");
    await type("What the bot does", "Open a task about it.");
    await shot("triggers-1-form");
    await press("Save turned off");
    await expect.poll(async () => (await triggers()).map(({ name, state }) => `${name}:${state}`), { timeout: 20_000 }).toEqual(["Office fell:off"]);

    // Turning it on asks what it may do alone, and then the server's own yes.
    await press("Turn on the trigger Office fell");
    await until(`(() => { const one = document.querySelector('input[name="mandate-model"]'); one?.click(); return Boolean(one); })()`, 30_000);
    await press("Confirm");
    await until(reachable("Apply"), 30_000);
    await shot("triggers-1-confirm");
    await press("Apply");
    await expect.poll(async () => (await triggers())[0]!.state, { timeout: 20_000 }).toBe("on");

    say({ refuse: "signed-out" });
    await expect.poll(async () => (await triggers())[0]!.day, { timeout: 60_000 }).toBe(1);
    await open(1440, 900);
    await link();
    await until(`(${section}).textContent.includes("1 in 24 h")`, 30_000);
    await shot("triggers-2-fired");

    // The same on a phone, where the open node is a page over the rest.
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    // The narrower page mounts the node again, on its list of links.
    await until(`(() => { if (!${section}) { document.querySelector('button[title="desk"]')?.click(); return false; } return document.documentElement.scrollWidth <= innerWidth && [...${section}.querySelectorAll("button")].some((button) => { const box = button.getBoundingClientRect(); return box.width > 0 && box.left >= 0 && box.right <= innerWidth; }); })()`, 30_000);
    await evaluate(`${section}.scrollIntoView({ block: "center" })`);
    await shot("triggers-3-phone");
    await open(1440, 900);
    await link();

    await press("Turn off the trigger Office fell");
    // The server may or may not ask a yes to stop it.
    await expect.poll(async () => { await evaluate(pressText("Apply")); return (await triggers())[0]!.state; }, { timeout: 20_000 }).toBe("off");
    // The page drops a second change while the first is in flight: it says when the last one is done.
    await until(says("Saved"), 20_000);
    await new Promise((done) => setTimeout(done, 2_000));
    await press("Remove Office fell");
    await press("Apply");
    await expect.poll(async () => (await triggers()).length, { timeout: 20_000 }).toBe(0);
    await until(says("Nothing wakes this bot on its own on this channel."), 30_000);
  } catch (error) {
    if (page) {
      const file = join(process.env.DMZ_STUDIO_SHOTS ?? tmpdir(), "studio-triggers-failure.png");
      await page.capture().then((image) => { writeFileSync(file, image); console.info(`Studio at the failure: ${file}`); }).catch(() => {});
    }
    throw error;
  } finally {
    page?.close();
    await page?.exited(10_000);
    await preview?.close();
    await server?.stop();
    rmSync(folder, { recursive: true, force: true });
    rmSync(profile, { recursive: true, force: true });
  }
}, 900_000);

(enabled ? it : it.skip)("makes on the screen, in Portuguese, the triggers of a word and of new people on a followed group, and both fire", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const folder = mkdtempSync(join(tmpdir(), "dmz-studio-groups-")), profile = mkdtempSync(join(tmpdir(), "dmz-studio-events-chrome-"));
  let server: IdentityServer | undefined, preview: MountedPreview | undefined, page: HeadlessPage | undefined;
  try {
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("../../server/testing/simulated-messenger-hooks.mjs", import.meta.url).href} --import=${new URL("../../server/testing/group-whole-reads-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
    }, { features: { singleLine: true } });
    const fixture = { info: { url: `http://127.0.0.1:${server.port()}` }, auth: { cookie: server.ownerCookie() } };
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "pt-br" });
    const desk = String(((await api("POST", "/api/bots", { name: "portaria", visibility: "everyone" })).bot as { id: string }).id);
    for (const bot of (await api("GET", "/api/bots?messages=0")).bots as { id: string; defaultBot?: object }[]) if (bot.defaultBot) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    const studio = async (operation: object) => {
      const { mark } = await api("POST", "/api/studio/preview", { operations: [operation] });
      await api("POST", "/api/studio/apply", { operations: [operation], ...(mark !== undefined && { mark }) });
    };
    await studio({ op: "add_channel", kind: "simulated", name: "Predio", place: { at: "company" }, bot: { bot: desk } });
    const channelNow = async () => ((await api("GET", "/api/messengers")).channels as MessengerView[])[0]!;
    const made = await channelNow(), channel = made.id;
    await studio({ op: "change_link", channel, revision: made.revision, link: made.links[0]!.id, permissions: ["reply-direct", "groups"] });
    const say = (more: object) => appendFileSync(join(folder, "in.jsonl"), `${JSON.stringify({ channel, ...more })}\n`);
    const inGroup = (id: string, name: string, news: object) => say({ news: { id: randomUUID(), at: Date.now(), conversation: { id, kind: "group", name }, ...news } });
    say({ be: "the-account" });
    await api("POST", `/api/messengers/${channel}/connect`, { revision: (await channelNow()).revision, fields: {} });
    await expect.poll(async () => (await channelNow()).state, { timeout: 60_000 }).toBe("on");
    const groups = async () => ((await api("GET", `/api/messengers/${channel}`)) as unknown as MessengerView).groups ?? [];
    for (const [id, name, mode] of [["g1", "Bloco A", "follows"], ["g2", "Portaria", "called"]] as const) {
      inGroup(id, name, { is: "joined", bot: true, from: { id: "admin" } });
      inGroup(id, name, { is: "group", reads: "all", writes: true, from: { id: "admin" } });
      await expect.poll(async () => (await groups()).find((one) => one.name === name)?.state, { timeout: 60_000 }).toBe("pending");
      const group = (await groups()).find((one) => one.name === name)!;
      await studio({ op: "activate_messenger_group", group: group.id, revision: group.revision, mode, bots: [desk], tools: [] });
    }
    // A word wakes a bot only of somebody the server knows: the resident is linked by hand, to the only person there is.
    let dataDir = "";
    await server.restart((data) => server!.database((db) => {
      dataDir = data;
      const person = String(db.prepare("SELECT id FROM people LIMIT 1").get()!.id), seal = readSeal(data)!, row = randomUUID();
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, "simulated", seal.refOf("simulated", "55"), person, sealSender(seal, "person", row, { id: "55" }), person, Date.now());
    }));
    await expect.poll(async () => (await channelNow()).state, { timeout: 60_000 }).toBe("on");
    const triggers = async () => (await channelNow()).links[0]!.triggers;

    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Studio", viewport: "width=device-width, initial-scale=1", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const shot = async (name: string) => { if (process.env.DMZ_STUDIO_SHOTS) writeFileSync(join(process.env.DMZ_STUDIO_SHOTS, `${name}.png`), await capture()); };
    const open = async () => {
      await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
      await send("Page.navigate", { url: preview!.previewUrl });
      await until(STUDIO_SHOWN, 300_000);
    };
    const press = (label: string) => until(pressText(label), 30_000);
    const section = `document.querySelector('[data-channel-section="triggers"]')`, dialog = `document.querySelector("[role=dialog]")`;
    const type = (label: string, text: string) => until(`(() => { const one = document.querySelector('[role=dialog] [aria-label=${JSON.stringify(label)}]'); if (!one) return false; Object.getOwnPropertyDescriptor(one.constructor.prototype, "value").set.call(one, ${JSON.stringify(text)}); one.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`, 30_000);
    const choose = (label: string) => until(`(() => { const one = document.querySelector('[role=dialog] input[aria-label=${JSON.stringify(label)}]:not([disabled])'); if (one && !one.checked) one.click(); return Boolean(one?.checked); })()`, 30_000);
    const link = async () => {
      await expect.poll(async () => {
        if (await evaluate(`Boolean(${section})`)) return true;
        if (await evaluate(`(() => { const one = document.querySelector("[data-studio-open]")?.querySelector('button[title="portaria"]'); one?.click(); return Boolean(one); })()`)) return false;
        if (!await evaluate(`(() => { const one = document.querySelector(${JSON.stringify(`${studioNode(`channel:${channel}`)} [title="Predio"]`)}); one?.click(); return Boolean(one); })()`)) await evaluate(studioPress("Expandir tudo"));
        return false;
      }, { timeout: 90_000, interval: 700, message: "the link's triggers on the channel's node" }).toBe(true);
    };
    /** Makes one on the group that is followed and turns it on; the group that is only called cannot be chosen. */
    const add = async (kind: string, name: string, words?: string) => {
      await link();
      await press("Adicionar gatilho");
      await choose(kind);
      await until(`(${dialog}).textContent.includes("Portaria — o bot só responde quando chamado")`, 30_000);
      expect(await evaluate(`document.querySelector('[role=dialog] input[aria-label="Portaria"]').disabled`)).toBe(true);
      await choose("Bloco A");
      await type("Nome do gatilho", name);
      if (words) await type("Palavras", words);
      await type("O que o bot faz", "Abra uma tarefa sobre isso.");
      await shot(`groups-form-${words ? "word" : "newcomer"}`);
      await press("Salvar desligado");
      await expect.poll(async () => (await triggers()).find((one) => one.name === name)?.state, { timeout: 20_000 }).toBe("off");
      await link();
      await press(`Ligar o gatilho ${name}`);
      await until(`(() => { const one = document.querySelector('input[name="mandate-model"]'); one?.click(); return Boolean(one); })()`, 30_000);
      await press("Confirmar");
      await until(reachable("Aplicar"), 30_000);
      await shot(`groups-confirm-${words ? "word" : "newcomer"}`);
      await press("Aplicar");
      await expect.poll(async () => (await triggers()).find((one) => one.name === name)?.state, { timeout: 20_000 }).toBe("on");
    };

    await open();
    await evaluate(ENABLE_ADVANCED_UI);
    await open();
    await add("alguém escreve uma palavra", "Vazamentos", "vazamento");
    await open();
    await add("alguém entra no grupo", "Chegadas");

    // What came in the same second the trigger was turned on is not of it.
    await new Promise((done) => setTimeout(done, 2_000));
    inGroup("g1", "Bloco A", { is: "message", from: { id: "55", name: "Lia" }, text: "vazamento no 302" });
    inGroup("g1", "Bloco A", { is: "joined", bot: false, from: { id: "77", name: "Rui" } });
    // What is said is joined for a minute before the work, and who comes in for two.
    const worked = () => { const db = new DatabaseSync(join(dataDir, "work-lines.db"), { readOnly: true }); try { return Number(db.prepare("SELECT count(*) AS n FROM sessions WHERE line IN (SELECT id FROM lines WHERE source LIKE 'messenger-trigger:%')").get()!.n); } finally { db.close(); } };
    await expect.poll(async () => (await triggers()).map(({ name, day }) => `${name}:${day}`).sort(), { timeout: 240_000 }).toEqual(["Chegadas:1", "Vazamentos:1"]);
    await expect.poll(worked, { timeout: 240_000, interval: 2_000 }).toBe(2);
    await open();
    await link();
    await until(`(${section}).textContent.includes("1 disparo em 24 h")`, 30_000);
    await shot("groups-fired");
  } finally {
    page?.close();
    await page?.exited(10_000);
    await preview?.close();
    await server?.stop();
    rmSync(folder, { recursive: true, force: true });
    rmSync(profile, { recursive: true, force: true });
  }
}, 900_000);
