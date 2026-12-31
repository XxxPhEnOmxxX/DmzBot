// An entry channel on the Studio's map, in the real app over the fake engine: its node opens in place, a bot is linked to a
// slot and taken out by the node's own buttons, the map's menu links too, and the list on a phone has that menu
// (2026-12-27-99). Run with DMZ_UI_E2E=1 (or with the pinned browser already installed). Screenshots go to
// DMZ_STUDIO_SHOTS when it is set.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import type { FlowDocument } from "../../shared/event-channel.ts";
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
