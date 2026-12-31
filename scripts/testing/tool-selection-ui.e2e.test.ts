// The tool selection on the bot's card in the Studio, with the real app, store and HTTP persistence in the owned browser fixture.
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { ENABLE_ADVANCED_UI, UI_TOOLS_DIR } from "./control-dmz-ui.ts";
import { fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import { studioMenu, studioMenuItem } from "./studio-page.ts";
import { asOwner, ownerRequest } from "./ui-owner.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const enabled = Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env })) || process.env.DMZ_UI_E2E === "1";
if (!enabled) console.log("skipping tool selection UI: set DMZ_UI_E2E=1 to install the pinned browser");
interface SavedBot { id: string; name: string; toolScope?: { allow?: string[]; deny?: string[] }; busy?: boolean }

(enabled ? it : it.skip)("saves, clears, rejects and duplicates owner tool selections without crossing bots", async () => {
  let child: ChildProcess | undefined;
  try {
    let stdout = "", stderr = "";
    let info: { ui: string; url: string; botId: string };
    const launcher = new URL("./control-dmz-ui.ts", import.meta.url).href;
    child = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `
      import { launchUi } from ${JSON.stringify(launcher)};
      process.on('message', message => { if (message === 'stop') process.emit('SIGINT'); });
      try { await launchUi(["--server-mode", '--mode', 'hang']); } finally { process.disconnect(); }
    `], { cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
    child.stdout!.on("data", chunk => { stdout += String(chunk); });
    child.stderr!.on("data", chunk => { stderr += String(chunk); });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(stderr);
      try { info = JSON.parse(stdout); return Boolean(info.ui); } catch { return false; }
    }, { timeout: 600_000, interval: 250 }).toBe(true);
    const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const click = (name: string) => ui("click", "--name", name);
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const bots = async (): Promise<SavedBot[]> => (await fixtureFetch(`${info.url}/api/bots?messages=0`, {}, asOwner(info)).then(response => response.json())).bots;
    const first = (await bots()).find(bot => bot.name === "Pepper")!;
    // The other bot: a second one the owner can change. Their own DmzBot's card offers no tool selection.
    const second: SavedBot = (await ownerRequest(info!, "/api/bots", { method: "POST", body: JSON.stringify({ name: "Atlas" }) })).bot;
    const until = (js: string) => expect.poll(() => evaluate(js), { timeout: 30_000, message: js }).toBe(true);
    const has = (selector: string) => `Boolean(document.querySelector(${JSON.stringify(selector)}))`;
    const card = (id: string) => `[data-studio-open="bot:${id}"][data-studio-what=card]`;
    const SELECT = 'select[aria-label="Tool selection"]';
    const closeModal = async () => {
      await evaluate(`(() => { document.querySelector('[role=dialog] button[aria-label="Close"]')?.click(); return true; })()`);
      await until(`!${has(SELECT)}`);
    };
    /** Opens the bot's card on the map and, from its "Can do" row, the window that holds the tool selection. */
    const openSelection = async (id: string) => {
      if (!(await evaluate(has(card(id))))) {
        // A bot out of sight is not drawn: the search takes the map to it.
        const name = JSON.stringify((await bots()).find(bot => bot.id === id)!.name);
        await until(`(() => { const input = document.querySelector('input[aria-label="Find on the map"]'); if (!input) return false; input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${name}); input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        await ui("press", "--keys", "Enter");
      }
      await until(studioMenu(`bot:${id}`));
      await until(studioMenuItem("Configure"));
      await until(has(card(id)));
      await until(`(() => { const one = document.querySelector(${JSON.stringify(`${card(id)} [data-card-row=capabilities] button`)}); one?.click(); return Boolean(one); })()`);
      await until(has(SELECT));
    };
    await evaluate(ENABLE_ADVANCED_UI);
    // Its name in the chat opens its card on the map. In Advanced the pill is only the box around that button.
    await until(has('textarea[aria-label="Message Pepper"]'));
    await until(`(() => { const one = [...document.querySelectorAll("[data-chathead-pill] button, [data-thread-tabs-bot]")].find((button) => button.textContent.trim() === "Pepper"); one?.click(); return Boolean(one); })()`);
    await until(has(card(first.id)));
    const mode = (value: "all" | "custom") => evaluate(`(() => {
      const select = document.querySelector('select[aria-label="Tool selection"]');
      if (!select || select.disabled) throw new Error('Selection is unavailable');
      select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })); return true;
    })()`);
    const fill = async (name: string, text: string) => {
      // Use the native setter for a deterministic React change, as in the
      // existing UI tests; saving still uses the real button and API.
      await evaluate(`(() => {
        const input = document.querySelector('textarea[aria-label=' + ${JSON.stringify(JSON.stringify(name))} + ']');
        if (!input || input.disabled) throw new Error('Selection field unavailable: ' + ${JSON.stringify(name)} + ', proposed ' + ${JSON.stringify(text)} + ', status ' + document.querySelector('[role=status]')?.textContent);
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, ${JSON.stringify(text)});
        input.dispatchEvent(new Event('input', { bubbles: true })); return true;
      })()`);
    };
    const scope = async (id = first.id) => (await bots()).find(bot => bot.id === id)?.toolScope;
    await openSelection(first.id);
    expect(await snapshot()).toContain("All current tools");
    await mode("custom");
    await fill("Allow (one per line)", "native:*\nmcp:mail:read_notes");
    await fill("Exclude (one per line)", "mcp:mail:send");
    await click("Save tool selection");
    const selected = { allow: ["native:*", "mcp:mail:read_notes"], deny: ["mcp:mail:send"] };
    await expect.poll(() => scope()).toEqual(selected);
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Custom selection saved");

    await fill("Allow (one per line)", "native:read*");
    expect(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save tool selection')?.disabled")).toBe(true);
    expect(await scope()).toEqual(selected);
    await fill("Allow (one per line)", "");
    expect(await snapshot()).toContain("An empty Allow list selects no tools");
    expect(await snapshot()).not.toContain("This AI cannot limit native tools");
    expect(await snapshot()).toContain("ToolSearch stays unless you exclude native:ToolSearch");
    await fill("Exclude (one per line)", "mcp:mail:send\nnative:WebSerch");
    expect(await snapshot()).toContain("Claude has no built-in tool named: WebSerch");
    await fill("Exclude (one per line)", "mcp:mail:send");
    await click("Save tool selection");
    await expect.poll(() => scope()).toEqual({ allow: [], deny: ["mcp:mail:send"] });
    await expect.poll(snapshot).toContain("No tools selected");
    await mode("all"); await click("Save tool selection");
    await expect.poll(() => scope()).toBeUndefined();
    // The next draft starts from the screen's copy of the bot, which hears of the save after the server has made it.
    await expect.poll(() => evaluate("[...document.querySelectorAll('p[role=status]')].some(line => line.textContent === 'All current tools')"), { timeout: 10_000 }).toBe(true);

    // A rejected save must leave the server and saved status unrestricted,
    // while keeping the edit available for a successful retry.
    await evaluate(`(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (init?.method === 'PATCH' && typeof init.body === 'string' && Object.hasOwn(JSON.parse(init.body), 'toolScope')) {
          window.fetch = fetch;
          return Promise.resolve(new Response(JSON.stringify({error:'Fixture selection rejected'}), {status:409,headers:{'content-type':'application/json'}}));
        } return fetch(input, init);
      }; return true;
    })()`);
    await mode("custom"); await fill("Allow (one per line)", "native:*");
    await click("Save tool selection");
    await expect.poll(snapshot).toContain("Fixture selection rejected");
    expect(await scope()).toBeUndefined();
    await click("Save tool selection");
    await expect.poll(() => scope()).toEqual({ allow: ["native:*"], deny: [] });
    // The field stays disabled until the screen has the answer to the save.
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Custom selection saved");

    // Hold a failure across a real bot switch. Its late error and draft
    // cannot populate the second bot's editor or write to that bot.
    await evaluate(`(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (init?.method === 'PATCH' && typeof init.body === 'string' && Object.hasOwn(JSON.parse(init.body), 'toolScope')) {
          window.fetch = fetch;
          return new Promise(resolve => { window.rejectSelection = () => resolve(new Response(JSON.stringify({error:'Late first-bot error'}), {status:409,headers:{'content-type':'application/json'}})); });
        } return fetch(input, init);
      }; return true;
    })()`);
    await fill("Allow (one per line)", ""); await click("Save tool selection");
    await expect.poll(snapshot).toContain("Saving tool selection…");
    await closeModal();
    await openSelection(second.id);
    await expect.poll(snapshot).toContain("All current tools");
    await evaluate("window.rejectSelection(); true");
    expect(await snapshot()).not.toContain("Late first-bot error");
    expect(await scope(second.id)).toBeUndefined();
    expect(await scope()).toEqual({ allow: ["native:*"], deny: [] });

    await closeModal();
    await openSelection(first.id);
    await closeModal();
    await evaluate(`(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (String(input) === '/api/bots' && init?.method === 'POST') {
          window.duplicateCreation = JSON.parse(init.body);
          window.fetch = fetch;
          return fetch(input, init).then(async response => {
            window.scopeAtCreation = (await response.clone().json()).bot.toolScope; return response;
          });
        } return fetch(input, init);
      }; return true;
    })()`);
    // The card's menu, from the keyboard: it opens on a real key, not on a scripted click.
    await evaluate(`(() => { document.querySelector(${JSON.stringify(`${card(first.id)} [aria-haspopup=menu]`)}).focus(); return true; })()`);
    await ui("press", "--keys", "Enter");
    await until(studioMenuItem("Duplicate"));
    await expect.poll(() => evaluate("window.scopeAtCreation"), { timeout: 10_000 }).toEqual({ allow: ["native:*"], deny: [] });
    // One request, and the server copies the limits: patched in afterwards, the copy would be open until then.
    expect(await evaluate("window.duplicateCreation")).toEqual({ copyOf: first.id });
    await expect.poll(async () => (await bots()).find(bot => bot.name === `${first.name} copy`)?.toolScope, { timeout: 10_000 }).toEqual({ allow: ["native:*"], deny: [] });

    await openSelection(first.id);
    await runControlDmz(["send", "--bot", first.id, "--text", "Stay active for the settings test.", "--url", info.url], { env: asOwner(info).env });
    await expect.poll(async () => (await bots()).find(bot => bot.id === first.id)?.busy).toBe(true);
    await expect.poll(async () => await snapshot()).toContain("Added access applies from its next turn");
    expect(await evaluate("document.querySelector('select[aria-label=\"Tool selection\"]')?.disabled")).toBe(false);
    await runControlDmz(["interrupt", "--bot", first.id, "--url", info.url], { env: asOwner(info).env });
    await runControlDmz(["wait", "--bot", first.id, "--timeout", "30", "--url", info.url], { env: asOwner(info).env });
    await expect.poll(async () => await snapshot()).not.toContain("Added access applies from its next turn");
  } finally {
    if (child?.connected) child.send("stop");
    await waitForExit(child, { graceMs: 30_000 });
  }
}, 900_000);
