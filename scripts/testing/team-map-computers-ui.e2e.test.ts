import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { ENABLE_ADVANCED_UI, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { fixtureApi } from "./preview-fixture.ts";
import { previewOf } from "./ui-owner.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.info("skipping Studio computers UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

type Info = { ui: string; url: string; dataDir: string; logPath: string; boatFixtureApi: string; botId: string; botIds: string[] };
type Receipts = { calls: Array<{ method: string; path: string }>; shots: Record<string, number>; boats: Array<{ id: string; state: string }> };

(enabled ? it : it.skip)("shows the bots' computers live on the Studio within the frame budget, only in its activity, and never wakes one", async () => {
  let child: ChildProcess | undefined;
  let info: Info | undefined;
  const evidence: Record<string, unknown> = {};
  try {
    let stdout = "", stderr = "";
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/testing/team-computers-preview.ts"), "--map"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", (chunk: Buffer) => { stdout += String(chunk); });
    child.stderr!.on("data", (chunk: Buffer) => { stderr += String(chunk); });
    child.on("error", error => { stderr += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`Team map fixture exited: ${stderr}`);
      try { info = JSON.parse(stdout); return Array.isArray(info?.botIds); } catch { return false; }
    }, { timeout: binary ? 180_000 : 600_000, interval: 250 }).toBe(true);
    const fixture = info!;
    const provider = fixtureApi(fixture.boatFixtureApi);
    const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", fixture.ui, ...args]) as Promise<Record<string, any>>;
    await ui("eval", "--js", ENABLE_ADVANCED_UI);
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const receipts = async () => await provider("GET", "/__fixture") as Receipts;
    const lifecycle = (calls: Receipts["calls"]) => calls.filter((call) => call.method !== "GET" && !call.path.endsWith("/commands"));
    const shots = async () => Object.values((await receipts()).shots).reduce((sum, count) => sum + count, 0);
    const screens = () => evaluate("[...document.querySelectorAll('[data-computer-node]')].map(node => ({ id: node.dataset.computerNode, src: node.querySelector('img')?.getAttribute('src') ?? null, text: node.textContent }))") as Promise<Array<{ id: string; src: string | null; text: string }>>;
    const press = (label: string) => evaluate(`(() => { const target = [...document.querySelectorAll('button, a, [role=menuitem]')].find(button => button.getAttribute('aria-label') === ${JSON.stringify(label)} || button.textContent.trim() === ${JSON.stringify(label)}); target?.click(); return Boolean(target); })()`);
    const detail = () => evaluate("document.querySelector('[data-studio-node]')?.dataset.detail");
    // The screens show in the look of activity, at the closest level.
    const openActivity = async () => {
      await expect.poll(() => evaluate("Boolean(document.querySelector('[data-studio-look=activity]') && document.querySelector('[data-studio-node]'))"), { timeout: 60_000 }).toBe(true);
      await evaluate("document.querySelector('[data-studio-look=activity]').click(); true");
      await expect.poll(async () => {
        if (await detail() === "4") return true;
        await evaluate("(() => { const at = document.querySelector('[role=treeitem][tabindex=\"0\"]'); at.focus(); at.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true })); return true; })()");
        return false;
      }, { timeout: 30_000, interval: 400 }).toBe(true);
    };
    const find = async (name: string) => {
      await evaluate(`(() => { const box = document.querySelector('input[aria-label="Find on the map"]'); box.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ${JSON.stringify(name)}); box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await ui("press", "--keys", "Enter");
    };
    const screenOf = async (id: string) => (await screens()).find((screen) => screen.id === id);

    const before = await receipts();
    expect(before.calls.some((call) => call.path.endsWith("/artifacts"))).toBe(false);
    await evaluate("location.reload(); true");
    await openActivity();

    // Those in sight have a picture; the asleep one says so and is never captured.
    await expect.poll(async () => (await screens()).length, { timeout: 20_000 }).toBeGreaterThan(2);
    await expect.poll(async () => (await screens()).every((screen) => screen.id === fixture.botIds[7] || screen.src?.startsWith("blob:")), { timeout: 30_000 }).toBe(true);
    await find("Omar");
    await expect.poll(async () => (await screenOf(fixture.botIds[7]!))?.text, { timeout: 10_000 }).toContain("Asleep");
    expect((await screenOf(fixture.botIds[7]!))!.src).toBeNull();
    const archived = (await receipts()).boats.filter((boat) => boat.state === "archived").map((boat) => boat.id);
    expect(archived).toHaveLength(1);
    expect((await receipts()).shots[archived[0]]).toBeUndefined();

    // Live: the screens change while the map is open, and all of them together stay under four captures a second.
    const first = new Map((await screens()).map((screen) => [screen.id, screen.src]));
    const startedAt = Date.now(), startShots = await shots();
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    const elapsed = (Date.now() - startedAt) / 1_000, taken = (await shots()) - startShots;
    expect(taken).toBeGreaterThan(10);
    expect(taken).toBeLessThanOrEqual(4 * elapsed + 6);
    const changed = (await screens()).filter((screen) => screen.src && screen.src !== first.get(screen.id));
    expect(changed.length).toBeGreaterThan(1);
    expect(lifecycle((await receipts()).calls)).toEqual(lifecycle(before.calls));
    await ui("screenshot", "--out", `${fixture.logPath}.team-map-computers.png`);

    // The switch hides them, and the choice survives a reload.
    expect(await press("Show screens")).toBe(true);
    await expect.poll(async () => (await screens()).length).toBe(0);
    await evaluate("location.reload(); true");
    await openActivity();
    // The server stops capturing a few seconds after the last map request.
    await new Promise((resolve) => setTimeout(resolve, 8_000));
    expect(await screens()).toHaveLength(0);
    const quiet = await shots();
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    expect(await shots()).toBe(quiet);
    expect(await press("Show screens")).toBe(true);
    await expect.poll(async () => (await screens()).length, { timeout: 20_000 }).toBeGreaterThan(2);
    // In any other look nothing is asked for either.
    await evaluate("document.querySelector('[data-studio-look=structure]').click(); true");
    await new Promise((resolve) => setTimeout(resolve, 8_000));
    const still = await shots();
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    expect(await shots()).toBe(still);
    await openActivity();

    // A message from the map: one to each bot tagged, in its own chat, and none to the others.
    const api = fixtureApi(previewOf(fixture));
    const text = "@Jonah and @Pepper please report in";
    const said = async () => ((await api("GET", "/api/bots?messages=20")).bots as Array<{ name: string; messages: Array<{ role: string; text?: string }> }>)
      .flatMap((bot) => bot.messages.filter((message) => message.role === "user" && message.text === text).map(() => bot.name)).sort();
    await evaluate("document.querySelector('[data-studio-talk]').click(); true");
    await ui("type", "--name", "Message to bots", "--text", text);
    await expect.poll(() => evaluate("document.querySelector('[data-studio-send]')?.disabled")).toBe(false);
    await ui("press", "--keys", "Enter");
    await expect.poll(said, { timeout: 10_000 }).toEqual(["Jonah", "Pepper"]);

    // A click on a computer opens that bot's own beside the map.
    await find("Theo");
    await expect.poll(async () => Boolean(await screenOf(fixture.botIds[1]!)), { timeout: 10_000 }).toBe(true);
    await evaluate(`document.querySelector('[data-computer-node="${fixture.botIds[1]}"]').click(); true`);
    // Its panel is code the page fetches at the first opening, and Vite compiles it then.
    await expect.poll(snapshot, { timeout: 60_000 }).toContain("Theo's screen");
    expect(await evaluate("Boolean(document.querySelector('[data-studio-canvas]'))")).toBe(true);
    Object.assign(evidence, { receipts: await receipts(), screens: await screens() });
  } finally {
    try {
      if (info) {
        const path = `${info.logPath}.team-map-computers.json`;
        writeFileSync(path, JSON.stringify({ fixture: info, ...evidence }, null, 2), { mode: 0o600 });
        console.info(JSON.stringify({ evidence: path }));
      }
    } finally {
      await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 });
      if (info) expect(existsSync(info.dataDir)).toBe(false);
    }
  }
}, binary ? 300_000 : 720_000);
