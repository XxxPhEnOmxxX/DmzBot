import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import { seedFixturePerson } from "../../server/testing/server-fixture.ts";
import { OPEN_BOT_LIST } from "./studio-page.ts";
import { asOwner } from "./ui-owner.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = Boolean(binary) || process.env.DMZ_UI_E2E === "1";
if (!enabled) console.log("skipping draft visibility UI: set DMZ_UI_E2E=1 to install the pinned browser");

(enabled ? it : it.skip)("creates a private ready-made bot from its review without widening its audience", async () => {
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
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const bots = async () => (await fixtureFetch(`${info.url}/api/bots?messages=0`, {}, asOwner(info)).then(response => response.json())).bots as Array<{ id: string; visibility?: unknown }>;
    const before = await bots();
    await expect.poll(async () => (await ui("eval", "--js", OPEN_BOT_LIST)).result, { timeout: 10_000 }).toBe(true);
    await ui("click", "--name", "New or share");
    await ui("click", "--name", "Templates");
    await expect.poll(snapshot, { timeout: 20_000 }).toContain("Add Scout, Researcher");
    await ui("click", "--name", "Add Scout, Researcher");
    await expect.poll(snapshot, { timeout: 15_000 }).toContain('dialog "New bot"');
    // The dialog appears before its defaults request completes. Never click
    // the disabled Create button while the fixture is still loading its draft.
    await expect.poll(async () => (await ui("eval", "--js", "[...document.querySelectorAll('[role=dialog] button')].find(button => button.textContent.trim() === 'Create bot')?.disabled")).result).toBe(false);
    // In server mode a new bot is private to whoever makes it until someone who manages bots shares it, so the review
    // asks for no audience.
    expect((await ui("eval", "--js", "Boolean(document.querySelector('[data-new-bot-visibility]'))")).result).toBe(false);
    await ui("click", "--name", "Create bot");
    await expect.poll(async () => (await bots()).length, { timeout: 15_000 }).toBe(before.length + 1);
    const created = (await bots()).find(bot => !before.some(old => old.id === bot.id));
    expect(created?.visibility).toEqual({ people: [expect.any(String)] });
    // A second person does not see it in their own list.
    const colleague = seedFixturePerson(JSON.parse(readFileSync(info.ui, "utf8")).home, info.url, { profile: "member", email: "colleague@acme.test" });
    const seen = (await colleague.api("GET", "/api/bots?messages=0")).body as { bots: Array<{ id: string }> };
    expect(seen.bots.map(bot => bot.id)).not.toContain(created!.id);
    await expect.poll(snapshot).not.toContain('dialog "New bot"');
  } finally { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); }
}, 720_000);
