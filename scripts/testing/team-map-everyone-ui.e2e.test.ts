// @everyone on the Team map, in a real page on the fake engine: the line goes to the coordinator alone, a stop goes to every bot as
// its own words, and with no coordinator it goes to the DmzBot of whoever wrote it. Screenshots go to DMZ_EVERYONE_SHOTS when it is set.
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { ENABLE_ADVANCED_UI, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import { asOwner } from "./ui-owner.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = Boolean(binary) || process.env.DMZ_UI_E2E === "1";
if (!enabled) console.log("skipping Team map @everyone UI: set DMZ_UI_E2E=1 to install the pinned browser");

type Bot = { id: string; name: string; threadId: string; defaultBot?: unknown; hidden?: boolean };

(enabled ? it : it.skip)("sends @everyone to the coordinator over them all, a stop to every bot, and to the writer's DmzBot when there is none", async () => {
  let child: ChildProcess | undefined;
  try {
    let stdout = "", stderr = "";
    let info: { ui: string; url: string };
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-dmz.ts"), "ui", "launch", "--server-mode"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", chunk => { stdout += String(chunk); });
    child.stderr!.on("data", chunk => { stderr += String(chunk); });
    await expect.poll(() => {
      if (child!.exitCode !== null) throw new Error(stderr);
      try { info = JSON.parse(stdout); return Boolean(info.ui); } catch { return false; }
    }, { timeout: binary ? 180_000 : 600_000, interval: 250 }).toBe(true);
    const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    await ui("eval", "--js", ENABLE_ADVANCED_UI);
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await fixtureFetch(`${info.url}${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }, asOwner(info));
      expect(response.ok, `${method} ${path}`).toBe(true);
      return await response.json() as any;
    };
    const bots = async () => ((await call("GET", "/api/bots?messages=0")).bots as Bot[]).filter((bot) => !bot.hidden);
    // A bot this person has not talked to has no conversation in their copy until the first line reaches it.
    const linesTo = async (bot: Bot) => {
      const threadId = (await bots()).find((one) => one.id === bot.id)?.threadId;
      if (!threadId) return [];
      return ((await call("GET", `/api/threads/${threadId}/messages`)).messages as Array<{ role: string; text?: string }>)
        .filter((message) => message.role === "user").map((message) => message.text ?? "");
    };
    const shot = async (name: string) => { if (process.env.DMZ_EVERYONE_SHOTS) await ui("screenshot", "--out", join(process.env.DMZ_EVERYONE_SHOTS, `${name}.png`)); };
    const press = (label: string) => evaluate(`(() => { const target = [...document.querySelectorAll('button, a, [role=menuitem]')].find(button => button.getAttribute('aria-label') === ${JSON.stringify(label)} || button.textContent.trim() === ${JSON.stringify(label)}); target?.click(); return Boolean(target); })()`);
    const pageText = () => evaluate("document.body.innerText") as Promise<string>;

    for (const name of ["Mail", "Books", "Calendar"]) await call("POST", "/api/bots", { name });
    // One group holds every bot that is nobody's DmzBot, and one of them coordinates it.
    const unit = (await call("POST", "/api/org/units", { name: "Office" })).unit.id as string;
    const me = (await call("GET", "/api/identity/me")).person.id as string;
    await call("PUT", `/api/org/units/${unit}/people/${me}`, { role: "responsible" });
    const grouped = (await bots()).filter((bot) => !bot.defaultBot);
    for (const bot of grouped) await call("PUT", `/api/bots/${bot.id}/unit`, { unitId: unit });
    const lead = grouped.find((bot) => bot.name === "Mail")!;
    await call("PUT", `/api/org/units/${unit}/coordinator`, { botId: lead.id });
    await expect.poll(pageText, { timeout: 20_000 }).toContain("Calendar");
    if (!await press("Team map")) await press("Tools");
    await expect.poll(() => press("Team map").then(() => evaluate("Boolean(document.querySelector('textarea[aria-label=\"Message bots on the map\"]'))")), { timeout: 20_000 }).toBe(true);
    const before = new Map(await Promise.all((await bots()).map(async (bot) => [bot.id, (await linesTo(bot)).length] as const)));
    const say = async (text: string) => {
      await ui("type", "--name", "Message bots on the map", "--text", text);
      await ui("press", "--keys", "Escape");
    };
    const send = () => ui("press", "--keys", "Enter");

    // An ordinary line: the coordinator gets it and says it passes it on; no other bot gets a line, so none takes a turn.
    await say("@everyone we need to fetch and send mail today");
    await expect.poll(pageText).toContain(`Goes to ${lead.name}, who passes it on to the bots it concerns`);
    await shot("everyone-before-send");
    await send();
    await expect.poll(pageText).toContain(`Sent to ${lead.name}, who passes it on`);
    await shot("everyone-sent-to-coordinator");
    await expect.poll(() => linesTo(lead)).toContain("@everyone we need to fetch and send mail today");
    for (const bot of (await bots()).filter((one) => one.id !== lead.id)) expect(await linesTo(bot), bot.name).toHaveLength(before.get(bot.id) ?? 0);

    // A stop reaches every bot at once, as its own words, so each bot's own send path stops it.
    await say("@everyone stop");
    await send();
    for (const bot of await bots()) await expect.poll(() => linesTo(bot), { message: bot.name, timeout: 10_000 }).toContain("stop");
    await shot("everyone-stop");

    // No coordinator over them all: the writer's own DmzBot gets it and passes it on.
    await call("PUT", `/api/org/units/${unit}/coordinator`, { botId: null });
    const own = (await bots()).find((bot) => bot.defaultBot)!;
    const others = new Map(await Promise.all((await bots()).filter((bot) => bot.id !== own.id).map(async (bot) => [bot.id, (await linesTo(bot)).length] as const)));
    await say("@everyone hello all");
    await expect.poll(pageText).toContain(`Goes to ${own.name}, who passes it on to the bots it concerns`);
    await send();
    await expect.poll(() => linesTo(own), { timeout: 10_000 }).toContain("@everyone hello all");
    for (const bot of (await bots()).filter((one) => one.id !== own.id)) expect(await linesTo(bot), bot.name).toHaveLength(others.get(bot.id) ?? 0);
  } finally { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); }
}, 720_000);
