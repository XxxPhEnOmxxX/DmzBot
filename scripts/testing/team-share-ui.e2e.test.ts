import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { ownerRequest } from "./ui-owner.ts";
import { openFromSidebar } from "./ui-nav.ts";
import { stopAfterTest } from "./ui-launcher.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const forced = process.env.DMZ_UI_E2E === "1";
const enabled = forced || Boolean(binary);
const launchTimeout = forced && !binary ? 600_000 : 180_000;
if (!enabled) console.log("skipping share-group UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

describe("Share a group in the real renderer", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); });

  (enabled ? it : it.skip)("Settings › Groups → Save group as template shows one card with no fields, offers the folder when publishing isn't here, and saves it", async () => {
    let stdout = "";
    let stderr = "";
    let info: { ui: string; url: string; botId: string; logPath: string };
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-dmz.ts"), "ui", "launch", "--server-mode"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    stopAfterTest(child);
    child.stdout!.on("data", (chunk: Buffer) => { stdout += String(chunk); });
    child.stderr!.on("data", (chunk: Buffer) => { stderr += String(chunk); });
    child.on("error", (error) => { stderr += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`UI launcher exited: ${stderr}`);
      try { info = JSON.parse(stdout); return Boolean(info.ui); } catch { return false; }
    }, { timeout: launchTimeout, interval: 250 }).toBe(true);
    const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const click = (name: string) => ui("click", "--name", name);
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const api = (path: string, method = "GET", body?: unknown) => ownerRequest(info, path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

    await api(`/api/bots/${info!.botId}`, "PATCH", { soul: "Lead the desk. The admin key is sk-ant-api03-UIFIXTURESECRET0000000000000.\n" });
    const { unit } = await api("/api/org/units", "POST", { name: "Sales desk" });
    const { person } = await api("/api/identity/me");
    await api(`/api/org/units/${unit.id}/people/${person.id}`, "PUT", { role: "responsible" });
    const { bot: scout } = await api("/api/bots", "POST", { name: "Scout" });
    for (const id of [info!.botId, scout.id]) await api(`/api/bots/${id}/unit`, "PUT", { unitId: unit.id });
    await api(`/api/bots/${info!.botId}/memory/file`, "PUT", { path: "MEMORY.md", text: "- UI_FIXTURE_MEMORY prefers short summaries.\n" });
    // Capture the saved folder instead of letting the headless browser download it.
    await evaluate(`(() => {
      URL.createObjectURL = (blob) => { window.__shareBlob = blob; return "blob:share-fixture"; };
      HTMLAnchorElement.prototype.click = function () { window.__shareDownload = this.download; };
      return true;
    })()`);

    await expect.poll(() => evaluate(openFromSidebar("Settings")), { timeout: 10_000 }).toBe(true);
    // Settings and its pages are lazy chunks: each step is tried until what it needs has been drawn.
    await expect.poll(() => evaluate(`(() => {
      const button = document.querySelector('[data-group-template]');
      if (button) { button.click(); return true; }
      const row = [...document.querySelectorAll('[data-settings-page-body="groups"] button, [data-settings-page-body="groups"] [role=button]')].find((item) => item.textContent.includes("Sales desk"));
      if (row) row.click(); else document.querySelector('[data-settings-page="groups"]')?.click();
      return false;
    })()`), { timeout: 20_000, interval: 500 }).toBe(true);
    await expect.poll(snapshot, { timeout: 20_000 }).toContain("Chats, memory and keys are never shared");
    const dialog = await snapshot();
    for (const line of ["Save Sales desk as a template", "Publishing isn't available here", "Save folder…"]) expect(dialog).toContain(line);
    expect(await evaluate("document.querySelector('[data-share-department]').closest('[role=dialog]').querySelectorAll('input, textarea, select, [role=checkbox]').length")).toBe(0);
    await ui("screenshot", "--out", join(ROOT, ".dmz-scratch", "verify-evidence", "share-group.png"));
    await click("Save folder…");
    await expect.poll(() => evaluate("window.__shareDownload ?? null"), { timeout: 10_000 }).toBe("Sales desk.zip");
    await evaluate("window.__shareBlob.arrayBuffer().then((buffer) => { window.__shareText = new TextDecoder('latin1').decode(buffer); }); true");
    await expect.poll(async () => typeof (await evaluate("window.__shareText")), { timeout: 5_000 }).toBe("string");
    const zip = await evaluate("window.__shareText") as string;
    expect(zip.startsWith("PK")).toBe(true);
    expect(zip).toContain("team.md");
    expect(zip).not.toContain("UIFIXTURESECRET");
    expect(zip).not.toContain("UI_FIXTURE_MEMORY");
    // Settings has a Close of its own behind the dialog.
    expect(await evaluate("(() => { const dialog = document.querySelector('[data-share-department]').closest('[role=dialog]'); const close = [...dialog.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Close'); close?.click(); return Boolean(close); })()")).toBe(true);
    process.stdout.write(`${JSON.stringify({ fixture: info!, groupShared: true, savedZip: true })}\n`);
  }, launchTimeout + 120_000);
});
