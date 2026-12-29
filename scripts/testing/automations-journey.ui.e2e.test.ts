// Automations as a person uses them, end to end in the real app: the real server and its webhook receiver in a
// temporary home, a scripted engine that obeys tool calls, the real renderer in headless Chrome. Every step leaves a
// screenshot. Run with DMZ_UI_E2E=1; DMZ_AUTOMATIONS_JOURNEY_SHOTS=DIR keeps the screenshots there.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchRestartableServer, type RestartableServer } from "../../server/testing/restartable-server.ts";
import { runControlDmz } from "../control-dmz.ts";
import { closeBrowserSession } from "../../server/browser-engine.ts";
import { agentBrowser, ENABLE_ADVANCED_UI, ensureUiBrowser, sessionEnv, type UiHandle } from "./control-dmz-ui.ts";
import { mountPreview } from "./preview-fixture.ts";
import { fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import { openFromSidebar } from "./ui-nav.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SHOTS = process.env.DMZ_AUTOMATIONS_JOURNEY_SHOTS || join(ROOT, ".dmz-scratch", "automations-journey");
const SHORT_TMP = process.platform === "win32" ? tmpdir() : "/tmp";
const enabled = process.env.DMZ_UI_E2E === "1";

const SCHEDULE = "Every day at 9 AM, Scout sends you a summary of your inbox";
const EDITED = "Every day at 10:30 AM, Scout sends you a summary of your inbox and your calendar";
const FORM = "When your sales form sends something, Scout drafts a follow-up for the lead";
const FAILING = "Every day at 5 PM, Scout checks the sales inbox";

/** What each bot does when it is asked something, and when one of its automations runs. */
function plan(bots: Array<{ id: string }>) {
  const script = [
    { key: "schedule", match: ["every morning, summarize my inbox"], repeat: true, steps: [{ tool: "create_trigger", arguments: { when: "schedule", name: "Morning inbox summary", instructions: "Send me a summary of my inbox.", schedule: { type: "daily", time: "09:00" } } }], reply: "Done. Every morning at 9 I'll send you a summary of your inbox." },
    { key: "webhook", match: ["form sends a lead"], repeat: true, steps: [{ tool: "create_trigger", arguments: { when: "webhook", name: "Sales form leads", instructions: "Draft a follow-up for the lead." } }], reply: "Set up. Paste the address into your form tool." },
    { key: "failing", match: ["every day at 5pm, check the sales inbox"], repeat: true, steps: [{ tool: "create_trigger", arguments: { when: "schedule", name: "Sales inbox check", instructions: "Check the sales inbox.", schedule: { type: "daily", time: "17:00" } } }], reply: "I'll check it every day at 5." },
    { key: "weekly", match: ["every friday at 4pm, send me a weekly report"], repeat: true, steps: [{ tool: "create_trigger", arguments: { when: "schedule", name: "Weekly report", instructions: "Send me a weekly report.", schedule: { type: "weekly", time: "16:00", weekdays: ["friday"] } } }], reply: "Every Friday at 4." },
    { key: "run-summary", match: ["Send me a summary of my inbox"], repeat: true, steps: [], reply: "Inbox: 3 new emails, nothing urgent." },
    { key: "run-lead", match: ["Draft a follow-up for the lead."], repeat: true, steps: [], reply: "Drafted a follow-up for Ada." },
    { key: "run-failing", match: ["Check the sales inbox."], repeat: true, steps: [], failWith: "Not logged in · Please run /login" },
    { key: "run-hourly", match: ["Count the new leads."], repeat: true, steps: [], reply: "4 new leads." },
    { key: "chat", match: [""], repeat: true, steps: [], reply: "OK." },
  ];
  return Object.fromEntries(bots.map((bot) => [bot.id, { script }]));
}

type App = Awaited<ReturnType<typeof openApp>>;

(enabled ? it : it.skip)("explains an old automation notification and keeps it cleared after restart", async () => {
  const server = await launchRestartableServer({ scripted: true, dataDirRoot: SHORT_TMP });
  let app: App | undefined;
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fixtureFetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, server.auth!);
      expect(response.ok).toBe(true);
      return response.json();
    };
    const bot = (await api("GET", "/api/bots?messages=0")).bots[0];
    const setReply = (fail: boolean) => writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "check", match: ["routine \"Keep an eye on my day\""], repeat: true, steps: [], ...(fail ? { failWith: "Provider disconnected." } : { reply: "Nothing new." }) }] } }));
    const { routine } = await api("POST", "/api/routines", { name: "Keep an eye on my day", prompt: "Check notification history.", botId: bot.id, schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 } });
    let failedId = "";
    for (let index = 0; index < 7; index++) {
      setReply(index === 0);
      const { run } = await api("POST", `/api/routines/${routine.id}/run`);
      if (index === 0) failedId = run.id;
      await expect.poll(async () => (await api("GET", "/api/routines")).runs.find((candidate: { id: string }) => candidate.id === run.id)?.status, { timeout: 30_000 }).toBe(index === 0 ? "failed" : "completed");
    }
    await server.stop();
    await server.start();
    app = await openApp(server, { shots: join(SHOTS, "notification"), bots: { [bot.name]: bot.id }, advanced: true });
    await app.openAutomations();
    await expect.poll(() => app!.rowText(routine.name)).toContain("Provider disconnected.");
    expect(await app.evaluate('Boolean(document.querySelector(\'[data-testid="routines-attention"]\'))')).toBe(true);
    await app.screenshot("unread-failure-explained");
    await app.openRow(routine.name);
    await expect.poll(app.panel).toContain("Provider disconnected.");
    await expect.poll(async () => Boolean((await api("GET", "/api/routines")).runs.find((run: { id: string }) => run.id === failedId)?.seenAt)).toBe(true);
    await expect.poll(() => app!.evaluate('Boolean(document.querySelector(\'[data-testid="routines-attention"]\'))')).toBe(false);
    await app.screenshot("failure-read");
    await app.close();
    app = undefined;
    await server.stop();
    await server.start();
    app = await openApp(server, { shots: join(SHOTS, "notification-restarted"), bots: { [bot.name]: bot.id }, advanced: true });
    await app.openAutomations();
    await expect.poll(() => app!.rowText(routine.name)).toContain("Keep an eye on my day");
    expect(await app.rowText(routine.name)).not.toContain("Provider disconnected.");
    expect(await app.evaluate('Boolean(document.querySelector(\'[data-testid="routines-attention"]\'))')).toBe(false);
    await app.screenshot("notification-cleared-after-restart");
  } finally {
    await app?.close();
    console.info(JSON.stringify({ logPath: server.logPath, screenshots: join(SHOTS, "notification") }));
    await server.close();
  }
}, 480_000);

/** The real renderer on `server` in headless Chrome, and what a person does with it. */
async function openApp(server: Pick<RestartableServer, "url" | "port" | "dataDir" | "logPath" | "auth">, options: { shots: string; bots: Record<string, string>; advanced?: boolean; diagnose?: (bot: string) => Promise<string> }) {
  mkdirSync(options.shots, { recursive: true });
  const tools = await ensureUiBrowser(process.env);
  const preview = await mountPreview({ info: { url: server.url }, auth: server.auth }, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Automations journey", logLevel: "warn" });
  const handle: UiHandle = { url: server.url, previewUrl: preview.previewUrl, session: `dmz-journey-${server.port}`, binary: tools.binary, home: server.dataDir, botId: Object.values(options.bots)[0]!, logPath: server.logPath, chrome: tools.chrome, cookie: server.auth!.cookie, token: server.auth!.token };
  const browserEnv = sessionEnv(handle);
  const browser = (...args: string[]) => agentBrowser(tools.binary, browserEnv, args, 120_000);
  const close = async () => {
    await closeBrowserSession(tools.binary, browserEnv);
    await preview.close();
  };
  // An open that fails hands the caller nothing to close.
  try {
    await browser("set", "viewport", "1280", "800");
    // The first page Vite serves can outlast the browser's own wait for it, and goes on loading: what counts is the app.
    const late = await browser("open", preview.previewUrl).then(() => undefined, (error: unknown) => error);
    if (late) await expect.poll(() => browser("eval", "Boolean(document.querySelector('[data-sidebar-bot-row]'))").then(({ result }) => result, () => false), { timeout: 120_000, interval: 1_000, message: `the app did not draw after: ${String(late)}` }).toBe(true);
    if (options.advanced) await browser("eval", ENABLE_ADVANCED_UI);
  } catch (error) {
    await close();
    throw error;
  }
  const handlePath = join(server.dataDir, "ui.json");
  writeFileSync(handlePath, JSON.stringify(handle));
  const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", handlePath, ...args]) as Promise<Record<string, any>>;
  const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
  // DmzBot offers its built-in helper once, after the first reply, in a card over the page; a person answers it, so the roteiro does first.
  const dismissOffer = () => evaluate(`[...document.querySelectorAll("[role=dialog] button")].find((button) => button.textContent.trim() === "Not now")?.click(); true`);
  const click = async (name: string) => { await dismissOffer(); return ui("click", "--name", name); };
  let shot = 0;
  const screenshot = async (name: string) => { await new Promise((resolve) => setTimeout(resolve, 300)); await ui("screenshot", "--out", join(options.shots, `${String(++shot).padStart(2, "0")}-${name}.png`)); };
  const text = (selector = "main") => evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`) as Promise<string>;
  /** Clicks the button with this exact text inside the first element matching `scope`. */
  const clickIn = async (scope: string, label: string) => {
    const found = await evaluate(`(() => { const button = [...(document.querySelector(${JSON.stringify(scope)})?.querySelectorAll("button") ?? [])].find((candidate) => candidate.textContent.trim() === ${JSON.stringify(label)}); button?.click(); return Boolean(button); })()`);
    expect(found, `${label} in ${scope}`).toBe(true);
  };
  const fill = (selector: string, value: string) => evaluate(`(() => { const field = document.querySelector(${JSON.stringify(selector)}); const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, ${JSON.stringify(value)}); field.dispatchEvent(new Event("input", { bubbles: true })); return field.value; })()`);
  const select = (label: string, option: string) => evaluate(`(() => { const field = document.querySelector('select[aria-label=${JSON.stringify(label)}]'); field.value = [...field.options].find((candidate) => candidate.textContent === ${JSON.stringify(option)}).value; field.dispatchEvent(new Event("change", { bubbles: true })); return field.value; })()`);
  const row = (sentence: string) => `[...document.querySelectorAll("[data-automation]")].find((item) => item.innerText.includes(${JSON.stringify(sentence)}))`;
  const rowText = (sentence: string) => evaluate(`${row(sentence)}?.innerText ?? ""`) as Promise<string>;
  const rowStatus = (sentence: string) => evaluate(`${row(sentence)}?.dataset.automationStatus ?? "gone"`) as Promise<string>;
  const flip = (sentence: string) => evaluate(`(() => { const toggle = ${row(sentence)}?.querySelector("[role=switch]"); toggle?.click(); return toggle?.getAttribute("aria-checked") ?? null; })()`);
  /** Turning on an automation that has no mandate asks its responsible what it may do by itself. */
  const giveMandate = async () => {
    const dialog = `[...document.querySelectorAll('[role=dialog]')].find((one) => one.innerText.includes("do by itself?"))`;
    const choose = (label: string) => evaluate(`(() => { const button = [...(${dialog}?.querySelectorAll("button, label") ?? [])].find((one) => one.innerText.trim() === ${JSON.stringify(label)}); button?.click(); return Boolean(button); })()`);
    await expect.poll(() => choose("Only read and reply")).toBe(true);
    await expect.poll(() => choose("Confirm")).toBe(true);
    await expect.poll(() => evaluate(`Boolean(${dialog})`)).toBe(false);
  };
  const switchState = (sentence: string) => evaluate(`${row(sentence)}?.querySelector("[role=switch]")?.getAttribute("aria-checked") ?? null`) as Promise<string | null>;
  /** Opens an automation from its row: the row's title is its name, with the sentence beneath. */
  const openRow = async (sentence: string) => {
    const found = await evaluate(`(() => { const button = ${row(sentence)}?.querySelector("button"); button?.click(); return Boolean(button); })()`);
    expect(found, sentence).toBe(true);
  };
  const panel = () => text('aside[aria-label="Automation"]');
  const card = (sentence: string) => `[...document.querySelectorAll("[data-trigger-card]")].find((item) => item.innerText.includes(${JSON.stringify(sentence)}))`;
  const cardText = (sentence: string) => evaluate(`${card(sentence)}?.innerText ?? ""`) as Promise<string>;
  const clickCard = (sentence: string, label: string) => evaluate(`(() => { const button = [...(${card(sentence)}?.querySelectorAll("button") ?? [])].find((candidate) => candidate.textContent.trim() === ${JSON.stringify(label)}); button?.click(); return Boolean(button); })()`);
  const reload = async () => {
    await evaluate("location.reload(); true");
    // Simple mode, which this roteiro runs in, has no Tools nav: the bots' rows are what both modes draw.
    await expect.poll(() => evaluate("Boolean(document.querySelector('[data-sidebar-bot-row]'))"), { timeout: 30_000 }).toBe(true);
  };
  const openAutomations = async () => {
    // A narrow window keeps the sidebar behind its menu button.
    await evaluate(`document.querySelector('[data-phone-corner]:not([aria-expanded="true"])')?.click(); true`);
    // Advanced keeps Automations in the sidebar; Simple, the preview's mode, in the account menu.
    // The entry is pressed again until the page answers: a press before the app is ready is lost. Once it took, the
    // corner is that page's Back, there before the page itself is drawn: pressing it would bring the list back over it.
    let pressed = false;
    await expect.poll(async () => {
      if ((await text("main h1")) === "Automations") return "Automations";
      await dismissOffer();
      // On a phone-width window the entry is in the menu of the "Tools" round button, under the bot list; the list itself sits behind the corner's button, "Back" on a page and "Open bot list" on the Studio.
      if (pressed && await evaluate(`document.querySelector('[data-phone-corner]')?.getAttribute("aria-label") === "Back"`)) return text("main h1");
      if (await evaluate(openFromSidebar("Automations"))) pressed = true;
      else {
        await evaluate(`document.querySelector('[data-phone-corner]:not([aria-expanded="true"])')?.click(); if (!document.querySelector('[role="menu"][aria-label="Tools"]')) document.querySelector('button[aria-label="Tools"]')?.click(); true`);
      }
      return text("main h1");
    }, { timeout: 30_000, interval: 500 }).toBe("Automations");
  };
  /** While the server answers a switch of conversation, the one being left, with its cards, stays on screen: these count
   * the switches under way, so nobody takes it for the one they asked for. */
  const watchSwitches = () => evaluate(`(() => {
    if (window.journeySwitches !== undefined) return true;
    window.journeySwitches = 0;
    const send = window.fetch;
    window.fetch = async (input, init) => {
      if (init?.method !== "POST" || !/\\/api\\/bots\\/[^/]+\\/tasks\\/[^/]+$/.test(new URL(input.url ?? input, location.href).pathname)) return send(input, init);
      window.journeySwitches++;
      // The page draws the answer a moment after it arrives.
      try { return await send(input, init); } finally { setTimeout(() => window.journeySwitches--, 250); }
    };
    return true;
  })()`);
  /** Opens a bot's chat; with `thread`, that conversation, as a person would from the bot's thread list. */
  const openChat = async (bot: string, thread?: string) => {
    const id = options.bots[bot];
    await watchSwitches();
    // A narrow window keeps the bots behind the menu button: open it when the row is not there.
    await expect.poll(() => evaluate(`(() => { const row = document.querySelector('[data-sidebar-bot-row="${id}"]'); if (!row) document.querySelector('[data-phone-corner]:not([aria-expanded="true"])')?.click(); row?.click(); return Boolean(row); })()`), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => evaluate("document.querySelector('textarea')?.getAttribute('placeholder') ?? ''"), { timeout: 15_000 }).toBe(`Message ${bot}`);
    if (!thread) return;
    // What a person does. The bot's row opens the conversation marked for them (a result they have not read); once it is
    // read, pressing the row again opens the bot's main one. Failing that, they unfold the bot's threads and press "Main".
    // The request may be scrolled out of the rendered messages, so the automations' cards the conversation carries count.
    const inMain = (timeout: number) => expect.poll(async () => await evaluate("window.journeySwitches") === 0 && ((await text()).includes(thread) || Number(await evaluate("document.querySelectorAll('[data-trigger-card]').length")) > 0), { timeout, interval: 300 }).toBe(true).then(() => true, () => false);
    const pressRow = () => evaluate(`document.querySelector('[data-sidebar-bot-row="${id}"]')?.click(); true`);
    if (await inMain(5_000)) return;
    await pressRow();
    if (await inMain(5_000)) return;
    const tree = () => evaluate(`JSON.stringify({ folded: document.querySelector('[data-bot-threads-fold="${id}"]')?.getAttribute('aria-expanded') === 'false', labels: [...document.querySelectorAll('[data-thread-labels="${id}"] [data-thread-label]')].map((row) => row.textContent.trim().slice(0, 60)) })`) as Promise<string>;
    const before = await tree();
    await evaluate(`(() => { const fold = document.querySelector('[data-bot-threads-fold="${id}"]'); if (fold?.getAttribute('aria-expanded') === 'false') fold.click(); return true; })()`);
    const pressMain = () => evaluate(`(() => { const row = [...document.querySelectorAll('[data-thread-labels="${id}"] [data-thread-label]')].find((item) => [${JSON.stringify(thread)}, "Main"].includes(item.textContent.trim())); row?.click(); return Boolean(row); })()`);
    const found = await expect.poll(pressMain, { timeout: 10_000, interval: 300 }).toBe(true).then(() => true, () => false);
    if (!found || !(await inMain(15_000))) {
      // What the sidebar showed, for whoever reads the failure.
      const after = await tree();
      const chat = String(await text());
      const cards = await evaluate(`JSON.stringify([...document.querySelectorAll("[data-trigger-card]")].map((item) => item.innerText.slice(0, 80)))`);
      const served = options.diagnose ? await options.diagnose(bot).catch((failure: unknown) => `not read: ${String(failure)}`) : "";
      throw new Error(`${served ? `${served}. ` : ""}${bot} has no "${thread}" conversation a person can reach; its threads before unfolding: ${before}, after: ${after}. The open chat starts "${chat.slice(0, 300)}" and ends "${chat.slice(-300)}"; its automation cards: ${cards}`);
    }
    return;
  };
  const say = async (bot: string, message: string, thread?: string) => { await openChat(bot, thread); await ui("type", "--name", `Message ${bot}`, "--text", message); await ui("press", "--keys", "Enter"); };
  const noOverflow = async (where: string) => expect(await evaluate("document.scrollingElement.scrollWidth - window.innerWidth"), `horizontal overflow on ${where}`).toBeLessThanOrEqual(1);
  return { ui, evaluate, click, screenshot, text, clickIn, fill, select, rowText, rowStatus, flip, giveMandate, switchState, openRow, panel, card, cardText, clickCard, reload, openAutomations, openChat, say, noOverflow, browser, close };
}

(enabled ? it : it.skip)("a person sets up, uses, pauses, edits, breaks, deletes and restarts automations in the real app", async () => {
  let server: RestartableServer | undefined;
  let app: App | undefined;
  try {
    server = await launchRestartableServer({ scripted: true, dataDirRoot: SHORT_TMP });
    const live = server;
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fixtureFetch(`${live.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, live.auth!);
      const value = await response.json() as any;
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(value)}`);
      return value;
    };
    const starter = (await api("GET", "/api/bots?messages=0")).bots[0];
    await api("PATCH", `/api/bots/${starter.id}/profile`, { name: "Hazel" });
    const newBot = async (name: string) => ((await runControlDmz(["new-bot", "--connect", "automations", "--name", name, "--url", live.url], { env: live.auth!.env })) as { bot: { id: string } }).bot.id;
    const scout = await newBot("Scout");
    const ledger = await newBot("Ledger");
    writeFileSync(live.planPath, JSON.stringify(plan([{ id: starter.id }, { id: scout }, { id: ledger }])));
    // A person's daily brief is made for them when they first arrive, and it is an automation of theirs: they arrive and
    // delete it, once for good, so the list starts empty.
    await api("POST", "/api/presence/active", { source: "desktop", language: "en" });
    const briefs = (await api("GET", "/api/routines")).routines.filter((one: { deliver?: string }) => one.deliver === "brief");
    expect(briefs).toHaveLength(1);
    await api("DELETE", `/api/routines/${briefs[0].id}`);

    // What the server says of a bot's conversations, for a failure that finds one missing from the sidebar.
    const notes: string[] = [];
    const botView = async (id: string) => {
      const bot = ((await api("GET", "/api/bots?messages=0")).bots as any[]).find((entry) => entry.id === id);
      const tasks = ((bot?.tasks ?? []) as any[]).map((task) => ({ threadId: task.threadId, title: task.title, routineRunId: task.routineRunId, archivedAt: task.archivedAt, openedBy: task.openedBy ? "bot" : undefined }));
      return { threadId: bot?.threadId, mainThreadId: bot?.mainThreadId, tasks };
    };
    app = await openApp(live, { shots: SHOTS, bots: { Scout: scout, Ledger: ledger }, diagnose: async (name) => `Server view of ${name}: ${JSON.stringify(await botView(name === "Scout" ? scout : ledger))}; notes: ${JSON.stringify(notes)}` });
    const { ui, evaluate, click, screenshot, text, clickIn, fill, select, rowText, rowStatus, flip, giveMandate, switchState, openRow, panel, card, cardText, clickCard, reload, openAutomations, openChat, say, noOverflow, browser } = app;
    const MAIN = "every morning, summarize my inbox";
    const state = async () => ({ ...(await api("GET", "/api/routines")), ...(await api("GET", "/api/webhooks")) }) as { routines: any[]; runs: any[]; webhooks: any[]; attempts: any[] };

    // 1. Empty state → Try → the New box → pick a bot → Set it up → the conversation → the one-line card → the list.
    await openAutomations();
    await expect.poll(() => text()).toContain("Your bots can do things on their own.");
    await screenshot("empty");
    await click("Try: every morning, summarize my inbox");
    await expect.poll(() => text("[role=dialog]")).toContain("Who should do it?");
    await select("Who should do it?", "Scout");
    await screenshot("new-box");
    await click("Set it up");
    await expect.poll(() => cardText(SCHEDULE), { timeout: 30_000 }).toMatch(/First run (today|tomorrow) 9:00 AM/);
    notes.push(`after Set it up: ${JSON.stringify(await botView(scout))}`);
    expect(await cardText(SCHEDULE)).toMatch(/^Set up: Every day at 9 AM, Scout sends you a summary of your inbox\nFirst run (today|tomorrow) 9:00 AM/);
    await screenshot("chat-card");
    await openAutomations();
    await expect.poll(() => rowText(SCHEDULE)).toMatch(/First run (today|tomorrow) 9:00 AM/);
    await screenshot("list-one");

    // 2. From chat: "whenever our form sends a lead" → the card → Copy address → a real call with the right secret runs
    // it, a wrong secret is turned away, and More lists both.
    await say("Scout", "whenever our form sends a lead, draft a follow-up");
    await expect.poll(() => cardText(FORM), { timeout: 30_000 }).toContain("Hasn't run yet");
    await evaluate("window.__copied = []; navigator.clipboard.writeText = async (value) => { window.__copied.push(value); }; true");
    expect(await clickCard(FORM, "Copy address")).toBe(true);
    await expect.poll(() => evaluate("window.__copied.length")).toBe(1);
    const address = await evaluate("window.__copied[0]") as string;
    expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/hooks\/wh_[\w-]+\/whsec_[\w-]+$/);
    expect(await cardText(FORM)).toContain("Copied");
    await screenshot("webhook-card-copied");
    const lead = { lead: "Ada Lovelace", email: "ada@example.com", message: "Interested in the Pro plan" };
    const accepted = await fetch(address, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(lead) });
    expect(accepted.status).toBe(202);
    await expect.poll(() => cardText(FORM), { timeout: 30_000 }).toMatch(/Last ran today [^\n]* ✓ Drafted a follow-up for Ada\./);
    await screenshot("webhook-ran");
    const wrong = await fetch(address.replace(/whsec_[\w-]+$/, "whsec_not-the-secret"), { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(wrong.status).toBe(401);
    await openAutomations();
    await expect.poll(() => rowText(FORM)).toMatch(/On · last ran today/);
    await openRow(FORM);
    await expect.poll(panel).toMatch(/recent runs/i);
    await evaluate(`document.querySelector('aside[aria-label="Automation"] details summary').click(); true`);
    await expect.poll(() => text('aside[aria-label="Automation"] details')).toContain("Recent calls");
    const calls = await evaluate(`[...document.querySelectorAll('aside[aria-label="Automation"] [data-call]')].map((item) => item.innerText.replace(/\\n/g, " "))`) as string[];
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatch(/✗ Wrong secret$/);
    expect(calls[1]).toMatch(/✓ Received$/);
    expect(await text('aside[aria-label="Automation"] section[aria-label="Last thing it received"]')).toContain('"lead": "Ada Lovelace"');
    expect(await text('aside[aria-label="Automation"] details')).toContain("Secret: ••••••••");
    expect(await evaluate(`document.querySelector('aside[aria-label="Automation"]').innerHTML.includes("whsec_")`), "the secret stays masked when More opens").toBe(false);
    await evaluate(`document.querySelectorAll('aside[aria-label="Automation"] [data-call] button')[1].click(); true`);
    await expect.poll(() => evaluate(`document.querySelectorAll('aside[aria-label="Automation"] [data-call]')[1].querySelector("pre")?.innerText ?? ""`)).toContain('"email": "ada@example.com"');
    await screenshot("more-recent-calls");
    await click("Close");

    // 3. Off and back on: the list switch, the panel's Pause and Resume, the chat card's Pause and Resume — each one
    // changes the switch, the status word and the next time, and survives a reload.
    for (const sentence of [SCHEDULE, FORM]) {
      expect(await flip(sentence)).toBe("true");
      await expect.poll(() => switchState(sentence)).toBe("false");
      await expect.poll(() => rowStatus(sentence)).toBe("paused");
      expect(await rowText(sentence)).toMatch(/\nPaused · /);
      expect(await rowText(sentence)).not.toContain("next:");
      if (sentence === SCHEDULE) await screenshot("list-switched-off");
      await reload();
      await openAutomations();
      expect(await rowStatus(sentence)).toBe("paused");
      expect(await flip(sentence)).toBe("false");
      await giveMandate();
      await expect.poll(() => rowStatus(sentence)).toBe("working");
      if (sentence === SCHEDULE) expect(await rowText(sentence)).toMatch(/First run (today|tomorrow) 9:00 AM/);
      await reload();
      await openAutomations();
      expect(await rowStatus(sentence)).toBe("working");
      expect(await switchState(sentence)).toBe("true");
    }
    await screenshot("list-switched-back-on");
    expect((await state()).routines[0]).toMatchObject({ enabled: true });
    expect((await state()).webhooks[0]).toMatchObject({ enabled: true });

    await openRow(SCHEDULE);
    await clickIn('aside[aria-label="Automation"]', "Pause");
    await expect.poll(panel).toMatch(/^Paused$/m);
    await expect.poll(() => rowText(SCHEDULE)).toMatch(/Paused · /);
    await screenshot("panel-paused");
    await reload();
    await openAutomations();
    await openRow(SCHEDULE);
    expect(await panel()).toMatch(/^Paused$/m);
    await clickIn('aside[aria-label="Automation"]', "Resume");
    await expect.poll(panel).toMatch(/^On$/m);
    await expect.poll(() => rowText(SCHEDULE)).toMatch(/First run (today|tomorrow) 9:00 AM/);
    await click("Close");

    await openChat("Scout", MAIN);
    expect(await clickCard(SCHEDULE, "Pause")).toBe(true);
    try {
      await expect.poll(() => cardText(SCHEDULE)).toMatch(/\nPaused\nResume/);
    } catch (error) {
      // What the chat showed after Pause: every automation card on the screen, and the end of the conversation.
      const cards = await evaluate(`JSON.stringify([...document.querySelectorAll("[data-trigger-card]")].map((item) => ({ id: item.getAttribute("data-trigger-card"), status: item.getAttribute("data-automation-status"), text: item.innerText.slice(0, 120) })))`);
      const chat = String(await text());
      throw new Error(`After Pause the chat shows these automation cards: ${cards}. The chat has ${chat.length} characters and ends "${chat.slice(-300)}"`, { cause: error });
    }
    await screenshot("chat-card-paused");
    await reload();
    await openChat("Scout", MAIN);
    await expect.poll(() => cardText(SCHEDULE)).toMatch(/\nPaused\nResume/);
    expect(await clickCard(SCHEDULE, "Resume")).toBe(true);
    await expect.poll(() => cardText(SCHEDULE)).toMatch(/\nFirst run (today|tomorrow) 9:00 AM\nPause/);
    expect(await clickCard(FORM, "Pause")).toBe(true);
    await expect.poll(() => cardText(FORM)).toMatch(/\nPaused\nResume/);
    expect(await clickCard(FORM, "Resume")).toBe(true);
    await expect.poll(() => cardText(FORM)).toMatch(/Last ran today [^\n]* ✓ Drafted a follow-up for Ada\.\nPause/);

    // 4. Run now; Edit the time and the instructions; the sentence follows.
    await openAutomations();
    await openRow(SCHEDULE);
    await clickIn('aside[aria-label="Automation"]', "Run now");
    await expect.poll(panel, { timeout: 30_000 }).toMatch(/Today [^\n]*\n✓\nInbox: 3 new emails, nothing urgent\./);
    await expect.poll(() => rowText(SCHEDULE)).toMatch(/On · last ran today [^·]+ · next: /);
    await screenshot("run-now");
    await clickIn('aside[aria-label="Automation"]', "Edit");
    await expect.poll(() => text("[role=dialog]")).toContain("Edit automation");
    await fill("[role=dialog] input[type=time]", "10:30");
    await fill("[role=dialog] textarea", "Send me a summary of my inbox and my calendar.");
    await screenshot("edit");
    await clickIn("[role=dialog]", "Save");
    await expect.poll(() => evaluate("Boolean(document.querySelector('[role=dialog]'))")).toBe(false);
    await expect.poll(() => rowText(EDITED)).toMatch(/next: (today|tomorrow) 10:30 AM/);
    // The panel is titled with the automation's name when it has one, then its time and the instructions.
    expect(await panel()).toMatch(/Every day at 10:30 AM[\s\S]*Send me a summary of my inbox and my calendar\./);
    await screenshot("edited");
    await click("Close");

    // 5. The calendar shows the week; an event opens the same panel.
    await click("Calendar");
    await expect.poll(() => evaluate(`document.querySelectorAll('[data-event-card][aria-label^="Morning inbox summary"]').length`)).toBeGreaterThan(0);
    await screenshot("calendar-week");
    await evaluate(`[...document.querySelectorAll('[data-event-card][aria-label^="Morning inbox summary"]')].at(-1).click(); true`);
    await expect.poll(panel).toMatch(/Every day at 10:30 AM[\s\S]*Send me a summary of my inbox and my calendar\./);
    await screenshot("calendar-event-panel");
    await click("Close");
    await click("List");

    // 6. A run that fails because the bot is signed out puts it first under Needs you, with the one button that fixes it,
    // and its future days on the calendar say so too.
    await say("Scout", "every day at 5pm, check the sales inbox", MAIN);
    await expect.poll(() => cardText(FAILING), { timeout: 30_000 }).toMatch(/First run|Next:/);
    await openAutomations();
    await openRow(FAILING);
    await clickIn('aside[aria-label="Automation"]', "Run now");
    await expect.poll(panel, { timeout: 30_000 }).toContain("Needs you");
    expect(await panel()).toContain("It's signed out. Sign in again so it can run.");
    await click("Close");
    await expect.poll(() => evaluate(`document.querySelector("[data-automation]")?.innerText ?? ""`)).toContain(FAILING);
    expect(await rowStatus(FAILING)).toBe("needs-you");
    expect(await rowText(FAILING)).toContain("Needs you: It's signed out. Sign in again so it can run.\nSign in");
    await screenshot("needs-you");
    await click("Calendar");
    // The next week: the calendar's week starts on Monday, so late on a Sunday the current one has no future day left.
    await click("Next dates");
    await expect.poll(() => evaluate(`[...document.querySelectorAll('[data-event-card][aria-label^="Sales inbox check"]')].filter((card) => !card.getAttribute("aria-label").includes("Failed")).map((card) => card.querySelector("[data-event-status]")?.dataset.eventStatus)`))
      .toEqual(Array(7).fill("needs-you"));
    expect(await evaluate(`[...document.querySelectorAll('[data-event-card][aria-label^="Morning inbox summary"] [data-event-status]')].map((dot) => dot.dataset.eventStatus).filter((status) => status !== "working")`)).toEqual([]);
    await evaluate(`[...document.querySelectorAll('[data-event-card][aria-label^="Sales inbox check"]')].find((card) => card.querySelector('[data-event-status="needs-you"]') && !card.getAttribute("aria-label").includes("Failed")).scrollIntoView({ block: "center" }); true`);
    await screenshot("calendar-needs-you");
    await click("List");

    // 7. Delete one from its panel; Undo one a bot just made from its card.
    await openRow(FAILING);
    await evaluate("window.confirm = () => true; true");
    await clickIn('aside[aria-label="Automation"]', "Delete");
    await expect.poll(() => rowStatus(FAILING)).toBe("gone");
    await screenshot("deleted");
    await say("Scout", "every friday at 4pm, send me a weekly report", MAIN);
    const weekly = "Every Friday at 4 PM, Scout sends you a weekly report";
    await expect.poll(() => cardText(weekly), { timeout: 30_000 }).toContain("Undo");
    expect(await clickCard(weekly, "Undo")).toBe(true);
    await expect.poll(() => evaluate(`[...document.querySelectorAll("[data-trigger-card]")].map((item) => item.innerText).join("\\n")`)).toContain("Automation removed · undone");
    await screenshot("undone");
    await openAutomations();
    expect(await rowStatus(weekly)).toBe("gone");

    // 8. Deleting a bot takes its automations with it: off the list, off the calendar, and nothing of it runs.
    await say("Ledger", "every morning, summarize my inbox");
    await expect.poll(() => cardText("Every day at 9 AM, Ledger sends you a summary of your inbox"), { timeout: 30_000 }).toMatch(/First run|Next:/);
    await say("Ledger", "whenever our form sends a lead, draft a follow-up");
    await expect.poll(() => cardText("When your sales form sends something, Ledger drafts a follow-up for the lead"), { timeout: 30_000 }).toContain("Hasn't run yet");
    await openAutomations();
    await expect.poll(() => evaluate(`[...document.querySelectorAll("[data-automation]")].filter((item) => item.innerText.includes("Ledger")).length`)).toBe(2);
    await screenshot("ledger-automations");
    await openChat("Ledger");
    await evaluate(`document.querySelector('button[aria-label="Actions for Ledger"]').click(); true`);
    await expect.poll(() => text("[role=menu]")).toContain("Delete");
    await clickIn("[role=menu]", "Delete");
    await expect.poll(() => text("[role=alertdialog], [role=dialog]")).toContain("automations");
    await screenshot("delete-bot-confirm");
    await clickIn("[role=alertdialog], [role=dialog]", "Delete");
    await expect.poll(() => evaluate(`[...document.querySelectorAll("[data-sidebar-bot-row]")].some((item) => item.innerText.startsWith("Ledger"))`), { timeout: 30_000 }).toBe(false);
    await openAutomations();
    expect(await evaluate(`[...document.querySelectorAll("[data-automation]")].filter((item) => item.innerText.includes("Ledger")).length`)).toBe(0);
    await screenshot("bot-deleted-list");
    await click("Calendar");
    expect(await evaluate(`[...document.querySelectorAll("[data-event-card]")].filter((item) => item.innerText.includes("Ledger")).length`)).toBe(0);
    await click("List");
    const afterDelete = await state();
    expect(afterDelete.routines.filter((routine) => routine.botId === ledger)).toEqual([]);
    expect(afterDelete.webhooks.filter((webhook) => webhook.botId === ledger)).toEqual([]);

    // 9. Restart the server mid-way: everything is still there, in the same state, and a schedule still runs on time.
    const dueAt = Date.now() + 45_000;
    await api("POST", "/api/routines", { name: "Lead count", prompt: "Count the new leads.", botId: scout, schedule: { type: "interval", everyMinutes: 60, anchorAt: dueAt } });
    await expect.poll(() => rowText("Scout counts the new leads")).toMatch(/First run (today|tomorrow)/);
    const before = await evaluate(`[...document.querySelectorAll("[data-automation]")].map((item) => item.dataset.automationStatus + " " + item.innerText.split("\\n")[0])`);
    await live.stop();
    await live.start();
    await reload();
    await openAutomations();
    await expect.poll(() => evaluate(`[...document.querySelectorAll("[data-automation]")].map((item) => item.dataset.automationStatus + " " + item.innerText.split("\\n")[0])`), { timeout: 30_000 }).toEqual(before);
    await expect.poll(() => rowText("Scout counts the new leads"), { timeout: 90_000, interval: 2_000 }).toMatch(/On · last ran today [^·]+ · next: (today|tomorrow)/);
    await screenshot("after-restart");
    expect((await state()).runs.filter((run) => run.botId === ledger)).toEqual([]);

    // 10. Advanced mode, then a narrow window: nothing overflows, the panel and the calendar still work.
    await noOverflow("the list in Simple mode");
    await evaluate(`localStorage.setItem("dmz-advanced-mode", "1"); true`);
    await reload();
    await openAutomations();
    await expect.poll(() => rowStatus(EDITED)).toBe("working");
    await screenshot("advanced-list");
    await openRow(FORM);
    await expect.poll(panel).toContain("Copy address");
    await screenshot("advanced-panel");
    await click("Close");
    await browser("set", "viewport", "390", "780");
    await reload();
    await openAutomations();
    await noOverflow("the narrow list");
    expect(await evaluate(`[...document.querySelectorAll('button[aria-label="Back"]')].filter((back) => back.getClientRects().length > 0).map((back) => back.hasAttribute("data-phone-corner"))`), "one way back, the corner's").toEqual([true]);
    await screenshot("narrow-list");
    await openRow(EDITED);
    await expect.poll(panel).toMatch(/recent runs/i);
    await noOverflow("the narrow panel");
    expect(await evaluate(`(() => { const box = document.querySelector('aside[aria-label="Automation"]').getBoundingClientRect(); return box.left >= 0 && box.right <= window.innerWidth + 1; })()`)).toBe(true);
    await screenshot("narrow-panel");
    await click("Close");
    await click("Calendar");
    await noOverflow("the narrow calendar");
    expect(await evaluate(`[...document.querySelectorAll("[aria-pressed=true]")].map((button) => button.textContent.trim())`)).toContain("Day");
    await screenshot("narrow-calendar");
    await click("List");
    await evaluate(`localStorage.setItem("dmz-advanced-mode", "0"); true`);
    await reload();
    await openChat("Scout", MAIN);
    await evaluate(`${card(FORM)}.scrollIntoView({ block: "center" }); true`);
    await noOverflow("the narrow chat");
    expect(await evaluate(`${card(FORM)}.querySelector("span[title]").getBoundingClientRect().width`), "the card's status line keeps room to be read").toBeGreaterThan(200);
    await screenshot("narrow-simple-chat-cards");

    const consoleErrors = ((await ui("console")).messages as Array<{ type: string; text: string }>).filter((message) => message.type === "error");
    expect(consoleErrors).toEqual([]);
  } catch (error) {
    await app?.screenshot("failure").catch(() => {});
    throw error;
  } finally {
    await app?.close();
    if (server) console.info(JSON.stringify({ logPath: server.logPath, screenshots: SHOTS }));
    await server?.close();
  }
}, 900_000);
