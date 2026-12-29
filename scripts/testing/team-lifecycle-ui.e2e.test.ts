import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { ENABLE_ADVANCED_UI, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { previewOf, ownerRequest } from "./ui-owner.ts";
import { stopAfterTest } from "./ui-launcher.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(binary);
if (!enabled) console.log("skipping team lifecycle UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

(enabled ? it : it.skip)("lists a department's bots with the plain ones and keeps focus in the room and confirmation dialogs", async () => {
  let child: ChildProcess | undefined;
  let preview: MountedPreview | undefined;
  let fixtureHandle: string | undefined;
  let fixtureLog: string | undefined;
  let succeeded = false;
  try {
    let stdout = "", stderr = "";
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
    }, { timeout: binary ? 180_000 : 600_000, interval: 250 }).toBe(true);
    fixtureHandle = info!.ui;
    fixtureLog = info!.logPath;
    const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    await ui("eval", "--js", ENABLE_ADVANCED_UI);
    const target = async (name: string, roles: string[]) => {
      let matches: Array<[string, { name: string; role: string }]> = [];
      await expect.poll(async () => {
        const { refs } = await ui("snapshot");
        matches = Object.entries(refs as Record<string, { name: string; role: string }>).filter(([, element]) => element.name === name && roles.includes(element.role));
        return matches.length;
      }, { timeout: 10_000, message: `one ${roles.join("/")} named ${name}` }).toBe(1);
      return `@${matches[0][0]}`;
    };
    const click = async (name: string) => {
      try { return await ui("click", "--ref", await target(name, ["button", "checkbox", "menuitem"])); }
      catch (error) { throw new Error(`Click ${name}: ${error}\n${(await ui("snapshot")).snapshot}`); }
    };
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const evaluate = async (source: string) => (await ui("eval", "--js", source)).result;
    const focused = () => evaluate("document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim()");
    const api = (path: string, method = "GET", body?: unknown) => ownerRequest(info, path, { method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    // A section is an admin's to set, which a script token never is: the owner's session makes these, as the screen does.
    const a = (await api("/api/bots", "POST", { name: "Researcher", section: "Research" })).bot;
    const b = (await api("/api/bots", "POST", { name: "Engineer", section: "Engineering" })).bot;
    const group = (await api("/api/groups", "POST", { name: "Sidebar room", memberIds: [a.id, b.id] })).group;
    await api(`/api/groups/${group.id}/setup`, "PATCH", { action: "complete", bulletin: "", defaultResponder: { kind: "member", botId: a.id } });

    await ui("eval", "--js", "location.reload(); true");
    for (const bot of [a, b]) {
      await expect.poll(() => evaluate(`Boolean(document.querySelector('[data-sidebar-section-id="builtin:bots"]')) && document.querySelector('[data-sidebar-section-id="builtin:bots"]').textContent.includes(${JSON.stringify(bot.name)})`),
        { timeout: 15_000 }).toBe(true);
    }
    expect(await evaluate(`[...document.querySelectorAll('[data-sidebar-section-id^="section:"]')].length`)).toBe(0);
    // Room confirmations also sit over the mobile drawer. Escape must cancel
    // just that confirmation, leaving the drawer and its room intact.
    preview = await mountPreview(previewOf(info!), {
      entry: "/__slow-sidebar-entry.js", compiles: "/scripts/testing/sidebar-preview.tsx", route: "/__sidebar-room-delete.html", title: "Room deletion drawer regression", logLevel: "silent",
      extraRoutes: [{ path: "/__slow-sidebar-entry.js", handler: async (_req, res) => {
        // Hold the actual sidebar import beyond expect.poll's default window,
        // reproducing a cold preview without replacing its UI or server.
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        res.setHeader("content-type", "application/javascript");
        res.end('import "/scripts/testing/sidebar-preview.tsx";');
      } }],
    });
    await ui("eval", "--js", `location.href = ${JSON.stringify(preview.previewUrl)}; true`);
    const roomMenu = async () => {
      // The new preview must load its module and initial server state first.
      await expect.poll(snapshot, { timeout: 15_000 }).toContain("Drawer: open");
      await expect.poll(() => evaluate(`Boolean(document.querySelector('[data-sidebar-group-row="${group.id}"]'))`),
        { timeout: 10_000 }).toBe(true);
      await ui("eval", "--js", `document.querySelector('[data-sidebar-group-row="${group.id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 250 })); true`);
      await click("Delete group chat");
      await expect.poll(snapshot).toContain('alertdialog "Delete Sidebar room?"');
      expect(await focused()).toBe("Cancel");
    };
    for (const action of ["Escape", "Cancel"]) {
      await roomMenu();
      if (action === "Escape") await ui("press", "--keys", "Escape");
      else await click(action);
      await expect.poll(snapshot).not.toContain('alertdialog "Delete Sidebar room?"');
      expect(await snapshot()).toContain("Drawer: open");
      expect((await api("/api/bots?messages=0")).groups.some((room: any) => room.id === group.id)).toBe(true);
      await expect.poll(() => evaluate("Boolean(document.activeElement.closest('aside'))")).toBe(true);
    }
    await roomMenu();
    await click("Delete group chat");
    await expect.poll(async () => (await api("/api/bots?messages=0")).groups.some((room: any) => room.id === group.id)).toBe(false);
    expect((await api("/api/bots?messages=0")).bots.map((bot: any) => bot.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    await preview.close();
    preview = await mountPreview(previewOf(info!), {
      entry: "/scripts/testing/confirm-dialog-preview.tsx", route: "/__confirm-focus.html", title: "Confirmation focus regression", logLevel: "silent",
    });
    await ui("eval", "--js", `location.href = ${JSON.stringify(preview.previewUrl)}; true`);
    for (const action of ["Cancel", "Escape", "Confirm"]) {
      await click("Open confirmation");
      await expect.poll(async () => (await ui("eval", "--js", "document.activeElement.textContent")).result).toBe("Cancel");
      if (action === "Escape") await ui("press", "--keys", "Escape");
      else await click(action);
      await expect.poll(async () => (await ui("eval", "--js", "document.activeElement.textContent")).result).toBe("Open confirmation");
    }
    succeeded = true;
  } finally {
    if (!succeeded && fixtureHandle && fixtureLog) {
      try {
        const result = await runControlDmz(["ui", "snapshot", "--ui", fixtureHandle]);
        writeFileSync(`${fixtureLog}.team-lifecycle-failure.json`, JSON.stringify(result, null, 2));
        await runControlDmz(["ui", "screenshot", "--ui", fixtureHandle, "--out", `${fixtureLog}.team-lifecycle-failure.png`]);
        console.info(JSON.stringify({ failureEvidence: `${fixtureLog}.team-lifecycle-failure.json` }));
      } catch { /* The original failure remains authoritative if the browser stopped. */ }
    }
    await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 });
    await preview?.close();
  }
}, binary ? 420_000 : 840_000);
