// A channel from the map to the line (2026-12-27-87), in the real app over a real server, the fake engine and the simulated
// service: the channel is connected and a bot linked on its node, somebody writes, and whoever operates the bot takes the
// line over, answers in it and gives it back.
// Run with DMZ_UI_E2E=1 (or with the pinned browser already installed). Screenshots go to DMZ_STUDIO_SHOTS when it is set.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Mandate } from "../../shared/mandate.ts";
import type { MessengerView } from "../../shared/messengers.ts";
import type { LineView } from "../../shared/work-lines.ts";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { startIdentityServer, type IdentityServer } from "../../server/testing/identity-server.ts";
import { ENABLE_ADVANCED_UI, ensureUiBrowser, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import type { HeadlessPage } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { STUDIO_SHOWN, studioNode, studioPress } from "./studio-page.ts";

const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping the Studio channels UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

const WAIT = { timeout: 60_000, interval: 150 };

(enabled ? it : it.skip)("connects a channel and links a bot on its node, and answers in the line somebody opened", async () => {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./headless-chrome.ts");
  const folder = mkdtempSync(join(tmpdir(), "dmz-studio-channels-")), profile = mkdtempSync(join(tmpdir(), "dmz-studio-channels-chrome-"));
  const at = (name: string) => join(folder, name);
  const sent = (): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : []).map((one) => (JSON.parse(one) as { text: string }).text);
  let server: IdentityServer | undefined, preview: MountedPreview | undefined, page: HeadlessPage | undefined;
  try {
    writeFileSync(at("replies.json"), JSON.stringify({ "plum price": "Plums are ten." }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("../../server/testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"),
    }, { features: { singleLine: true } });
    const fixture = { info: { url: `http://127.0.0.1:${server.port()}` }, auth: { cookie: server.ownerCookie() } };
    const api = fixtureApi(fixture);
    await api("PATCH", "/api/config", { language: "en" });
    const make = async (name: string) => String(((await api("POST", "/api/bots", { name, visibility: "everyone" })).bot as { id: string }).id);
    const desk = await make("desk"), sales = await make("sales");
    for (const bot of (await api("GET", "/api/bots?messages=0")).bots as { id: string; defaultBot?: object }[]) if (bot.defaultBot) await api("PATCH", `/api/bots/${bot.id}`, { welcomed: true });
    const people = (await api("GET", "/api/team/people")).people as { key: string; email: string }[];
    const { email } = (await api("GET", "/api/identity/me")).person as { email: string };
    await api("PUT", `/api/bots/${desk}/operators`, { operators: [`person:${people.find((one) => one.email === email)!.key}`] });
    const studio = async (operation: object) => {
      const { mark } = await api("POST", "/api/studio/preview", { operations: [operation] });
      await api("POST", "/api/studio/apply", { operations: [operation], mark });
    };
    await studio({ op: "add_channel", kind: "simulated", name: "Office", place: { at: "company" }, bot: { bot: desk } });
    const channelNow = async () => ((await api("GET", "/api/messengers")).channels as MessengerView[])[0]!;
    const made = await channelNow(), channel = made.id;
    await studio({ op: "change_link", channel, revision: made.revision, link: made.links[0]!.id, permissions: ["reply-direct"], strangers: true, mandate: { classes: [], native: "refused", outside: "wait" } });

    preview = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Studio", viewport: "width=device-width, initial-scale=1", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const shot = async (name: string) => { if (process.env.DMZ_STUDIO_SHOTS) writeFileSync(join(process.env.DMZ_STUDIO_SHOTS, `${name}.png`), await capture()); };
    const open = async (width: number, height: number) => {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      await send("Page.navigate", { url: preview!.previewUrl });
    };
    /** Presses the enabled button that says `words`, inside `within`. */
    const press = (words: string, within = "document") => `(() => { const one = [...(${within})?.querySelectorAll("button") ?? []].find((button) => button.textContent.trim() === ${JSON.stringify(words)} && !button.disabled); one?.click(); return Boolean(one); })()`;
    const inNode = `document.querySelector("[data-studio-open]")`, dialog = `document.querySelector("[role=dialog], dialog[open]")`, pane = `document.querySelector("[data-line-pane]")`;
    const field = `document.querySelector('[data-line-pane] textarea[aria-label="Write to them"]')`;

    await open(1440, 900);
    await until(STUDIO_SHOWN, 300_000);
    // A channel is drawn on the map in the advanced mode alone.
    await evaluate(ENABLE_ADVANCED_UI);
    await open(1440, 900);
    await until(STUDIO_SHOWN, 300_000);
    await expect.poll(async () => {
      if (await evaluate(`Boolean(${inNode})`)) return true;
      if (!await evaluate(`(() => { const one = document.querySelector(${JSON.stringify(`${studioNode(`channel:${channel}`)} [title="Office"]`)}); one?.click(); return Boolean(one); })()`)) await evaluate(studioPress("Expand all"));
      return false;
    }, { timeout: 90_000, interval: 700, message: "the channel's node open" }).toBe(true);

    await until(press("Connect", inNode), 30_000);
    await until(press("Connect", dialog), 30_000);
    await until(`(${dialog})?.textContent.includes("Connected.")`, 60_000);
    await until(press("Done", dialog), 10_000);
    await expect.poll(async () => (await channelNow()).state, WAIT).toBe("on");
    await until(`(${inNode})?.querySelector("[data-channel-author]")?.textContent.startsWith("Connected by")`, 30_000);

    await until(press("Link a bot", inNode), 30_000);
    await until(`(() => { const select = (${inNode})?.querySelector('select[aria-label="Bot to link"]'); if (!select) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(sales)}); select.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`, 30_000);
    await until(press("Link", inNode), 10_000);
    await expect.poll(async () => (await channelNow()).links.length, WAIT).toBe(2);
    await shot("1-channel");
    await until(press("Started by bots", inNode), 30_000);
    await until(`(${dialog})?.textContent.includes("No bot has started a conversation on this channel.")`, 30_000);
    await shot("1-started-by-bots");
    await until(`(() => { const one = (${dialog})?.querySelector('button[aria-label="Close"]'); one?.click(); return Boolean(one); })()`, 10_000);
    await until(`!(${dialog})`, 10_000);

    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news: { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "lia", kind: "direct" }, from: { id: "lia", name: "Lia" }, text: "plum price?" } })}\n`);
    await vi.waitFor(() => { expect(sent(), server!.output().slice(-2_000)).toHaveLength(1); }, WAIT);
    const lines = async () => (await api("GET", `/api/bots/${desk}/lines`)).lines as LineView[];
    await expect.poll(async () => (await lines()).some(({ origin }) => origin === "contact"), WAIT).toBe(true);
    const line = (await lines()).find(({ origin }) => origin === "contact")!.id;

    await until(`(() => { const one = document.querySelector('[data-studio-look="operation"]'); one?.click(); return Boolean(one); })()`, 30_000);
    await until(`(() => { const one = document.querySelector('[data-line=${JSON.stringify(line)}] button'); one?.click(); return Boolean(one); })()`, 30_000);
    await until(`(${pane})?.textContent.includes("plum price?")`, 30_000);
    expect(await evaluate(`Boolean(${field})`), "no field before it is taken").toBe(false);
    await until(press("Take over", pane), 30_000);
    await until(`Boolean(${field})`, 30_000);
    await evaluate(`${field}.focus()`);
    await send("Input.insertText", { text: "On Monday." });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) });
    await vi.waitFor(() => { expect(sent().at(-1), server!.output().slice(-2_000)).toMatch(/\nOn Monday\.$/); }, WAIT);
    await until(`(${pane})?.querySelector("ul").textContent.includes("On Monday.") && ${field}.value === ""`, 30_000);
    expect(sent()).toHaveLength(2);
    await shot("2-answered");

    // The same line on a phone, and on each width where the pane leaves its foot free: the field is within the screen,
    // nothing scrolls sideways and nothing that floats over the Studio covers the way to give it back.
    // The channel's node is still open, and on a phone it is a page over the rest: going back shows the line again.
    for (const [width, height, shown] of [[390, 780, "3-phone"], [1024, 768, "4-narrow"], [1279, 800, "5-below-wide"], [1280, 800, "6-wide"]] as const) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      await until(`(() => { document.querySelector('button[aria-label="Back"]')?.click(); const field = ${field}, back = [...(${pane})?.querySelectorAll("button") ?? []].find((button) => button.textContent.trim() === "Give back"); if (!field || !back || document.documentElement.scrollWidth > innerWidth) return false; return [field, back].every((one) => { const box = one.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && [0.1, 0.5, 0.9].every((part) => one.contains(document.elementFromPoint(box.left + box.width * part, box.top + box.height / 2))); }); })()`, 30_000);
      await shot(shown);
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    await until(press("Give back", pane), 30_000);
    await until(`Boolean(${pane}) && !${field}`, 30_000);
    await expect.poll(async () => (await lines()).find(({ id }) => id === line)!.taken, WAIT).toBeNull();

    // An entry channel may be let write first to people outside, from the line of its mandate (2026-12-27-97).
    const flow = JSON.parse(readFileSync(new URL("../../server/testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
    const edits = [{ channel: { name: "Orders" } }, ...flow.nodes.map((node) => ({ add: node })), ...flow.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [desk] } }, { slot: "south-team", to: { bots: [desk] } }];
    const entry = ((await api("POST", "/api/event-channels", { edits })).channel as { id: string }).id;
    await open(1440, 900);
    await until(STUDIO_SHOWN, 300_000);
    await until(`(() => { const one = document.querySelector('[aria-label="Automations"]'); one?.click(); return Boolean(one); })()`, 30_000);
    const top = `[...document.querySelectorAll("[role=dialog]")].at(-1)`;
    const labelled = (words: string) => `[...(${top})?.querySelectorAll("label") ?? []].find((label) => label.textContent.startsWith(${JSON.stringify(words)}))`;
    const type = (words: string, value: string) => `(() => { const label = ${labelled(words)}, field = label && (label.querySelector("input") ?? document.getElementById(label.htmlFor)); if (!field) return false; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${JSON.stringify(value)}); field.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`;
    await until(`(() => { const one = document.querySelector('[data-event-channel="${entry}"] button'); one?.click(); return Boolean(one); })()`, 30_000);
    await until(press("Change", `document.querySelector("[data-mandate]")`), 30_000);
    await until(`(() => { const one = ${labelled("Let this automation write first")}?.querySelector("input"); one?.click(); return Boolean(one); })()`, 30_000);
    await until(type("Who it writes to", "Customers with a visit tomorrow"), 10_000);
    await until(type("Why they expect the message", "They booked the visit."), 10_000);
    await until(type("Event field with the phone number", "phone"), 10_000);
    await until(type("People a day", "20"), 10_000);
    await until(`(() => { const one = ${labelled("People a day")}; one?.scrollIntoView({ block: "end" }); return Boolean(one); })()`, 10_000);
    await shot("7-mandate");
    await until(press("Confirm", top), 10_000);
    await expect.poll(async () => ((await api("GET", `/api/automations/${entry}/mandate`)).mandate as Mandate | null)?.writeOutside, WAIT)
      .toEqual({ to: "Customers with a visit tomorrow", reason: "They booked the visit.", source: { kind: "event", field: "phone" }, perDay: 20 });
    await until(`document.querySelector("[data-mandate]")?.textContent.includes("write first to people outside")`, 30_000);
  } catch (error) {
    if (page) {
      const file = join(process.env.DMZ_STUDIO_SHOTS ?? tmpdir(), "studio-channels-failure.png");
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
}, 600_000);
