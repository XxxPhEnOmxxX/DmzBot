import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { UI_TOOLS_DIR, uiApi, type UiHandle } from "./control-dmz-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const forced = process.env.DMZ_UI_E2E === "1";
const enabled = forced || Boolean(binary);
const launchTimeout = forced && !binary ? 600_000 : 180_000;
if (!enabled) console.log("skipping template UI e2e: set DMZ_UI_E2E=1 to install the pinned browser");

describe("additive template imports in the real renderer", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); });

  (enabled ? it : it.skip)("adds library and file templates as sections without losing existing chats", async () => {
    let stdout = "";
    let stderr = "";
    let info: { ui: string; url: string; botId: string; logPath: string };
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-dmz.ts"), "ui", "launch", "--server-mode"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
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
    // Server mode: direct calls go as the fixture's owner (cookie), the verbs by the owner's token.
    const handle = JSON.parse(readFileSync(info.ui, "utf8")) as UiHandle;
    const owner = uiApi(info.url, handle.cookie);
    const api = (path: string, method = "GET", body?: unknown) => owner(method, path, body);
    const control = (...args: string[]) => runControlDmz([...args, "--url", info.url], { env: { DMZBOT_URL: info.url, DMZBOT_TOKEN: handle.token! } });
    await api(`/api/bots/${info!.botId}`, "PATCH", { section: "Existing work", chiefOfStaff: true });
    // Placing a bot in a department is an admin's: the owner's session, not the script token.
    await api("/api/bots", "POST", { name: "Personal helper", section: "Personal" });
    // The starter Chief a server-mode fixture lists is nobody's and is in charge of every department, so it is given each
    // new one (server/department-grants.ts) the way a Chief in charge of all is. This test is about an import adding teams
    // and changing nothing else, so the person's Chief is the only Chief.
    for (const starter of ((await api("/api/bots?messages=0")).bots as Array<{ id: string; chiefOfStaff?: boolean }>).filter((bot) => bot.chiefOfStaff && bot.id !== info!.botId)) {
      await api(`/api/bots/${starter.id}`, "PATCH", { chiefOfStaff: false });
    }
    await control("send", "--bot", info!.botId, "--text", "Keep this original conversation after importing templates.");
    expect(await control("wait", "--bot", info!.botId, "--timeout", "30")).toMatchObject({ status: "settled" });
    const original = await api("/api/bots");
    // Viewing a chat marks it read at any moment; an import must leave everything else as it was.
    const withoutReadState = (value: unknown) => JSON.parse(JSON.stringify(value, (key, field) => key === "unread" || key === "lastReadMessageId" ? undefined : field));
    const transcript = await control("messages", "--bot", info!.botId, "--limit", "10");
    const manifest = { format: "dmzbot.team", version: 2, team: { name: "Sales crew", members: [
      { key: "researcher", name: "Lead finder", appearance: { color: "cyan" } },
      { key: "writer", name: "Outreach writer", appearance: { color: "purple" } },
    ] } };
    // Only the public catalog download is simulated. Import, persistence,
    // SSE and the entire React sidebar remain real and fixture-local.
    await evaluate(`(() => {
      window.templateFixture = ${JSON.stringify(manifest)};
      const originalFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const path = String(input);
        const reply = value => Promise.resolve(new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } }));
        if (path === '/api/team-library/catalog') return reply({ format: 'dmzbot.catalog', version: 1, repositoryUrl: '', teams: [{ slug: 'sales', name: 'Sales crew', summary: 'Fixture template', category: 'Sales', members: 2, skills: [], requires: { apps: [] } }] });
        if (path === '/api/team-library/teams/sales') return reply(window.templateFixture);
        return originalFetch(input, init);
      };
      return true;
    })()`);
    for (const source of ["library", "folder"]) {
      await click("New or share");
      if (source === "library") {
        await click("Templates");
        await expect.poll(snapshot, { timeout: 10_000 }).toContain('button "Add Sales crew"');
        await click("Add Sales crew");
        await expect.poll(snapshot, { timeout: 10_000 }).toContain("Outreach writer");
        await click("Add team");
      } else {
        await click("Import…");
        // The dialog is a lazy chunk: wait for its folder input before handing it the folder.
        await expect.poll(() => evaluate("Boolean(document.querySelector('[role=dialog] input[type=file]'))"), { timeout: 20_000 }).toBe(true);
        // A browser chooses a folder through the input's change handler, not the OS picker; a folder holding the legacy team file.
        await evaluate(`(() => { const input = document.querySelector('[role=dialog] input[type=file]'); const transfer = new DataTransfer(); transfer.items.add(new File([JSON.stringify(window.templateFixture)], 'team.dmzbot.json', { type: 'application/json' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
        await expect.poll(snapshot, { timeout: 10_000 }).toContain("Outreach writer");
        // The composer's own "Add" button is on the page too: press the dialog's.
        await evaluate("(() => { const add = [...document.querySelectorAll('[role=dialog] button')].find((button) => button.textContent.trim() === 'Add'); add?.click(); return Boolean(add); })()");
      }
      const section = source === "library" ? "Sales crew" : "Sales crew 2";
      await expect.poll(snapshot, { timeout: 10_000 }).toContain(`button "${section}"`);
      const current = await api("/api/bots");
      expect(current.bots.filter((bot: { section?: string }) => bot.section === section)).toHaveLength(2);
      for (const bot of original.bots) expect(withoutReadState(current.bots.find((value: { id: string }) => value.id === bot.id))).toEqual(withoutReadState(bot));
      expect(withoutReadState(await control("messages", "--bot", info!.botId, "--limit", "10"))).toEqual(withoutReadState(transcript));
      expect(await snapshot()).toContain('button "Existing work"');
      expect(await snapshot()).toContain('button "Personal"');
    }
    const evidence = join(ROOT, ".dmz-scratch", "verify-evidence", "template-import-sections.png");
    await ui("screenshot", "--out", evidence);
    process.stdout.write(`${JSON.stringify({ fixture: info!, screenshot: evidence, libraryAndFolderImports: true, originalConversationUnchanged: true })}\n`);
  }, launchTimeout + 120_000);
});
