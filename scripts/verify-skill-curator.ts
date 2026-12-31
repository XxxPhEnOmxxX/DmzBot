// The Studio's Skills node with what the curator says of each skill (2026-12-27-92), in the real app over a real server and
// the fake engine: no skill, idle, archived switched on and off, only archived ones and a long name, at 1440 and 390, in
// Midnight and Daylight; "Restore" with the keyboard alone; and a member on their own DmzBot.
//   node --experimental-strip-types scripts/verify-skill-curator.ts <folder for the screenshots>
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { type IdentityServer, startIdentityServer } from "../server/testing/identity-server.ts";
import { ensureUiBrowser } from "./testing/control-dmz-ui.ts";
import type { HeadlessPage } from "./testing/headless-chrome.ts";
import { type MountedPreview, mountPreview } from "./testing/preview-fixture.ts";

const out = process.argv[2];
assert(out, "give the folder for the screenshots");
mkdirSync(out, { recursive: true });

const LONG = "conciliar-notas-fiscais-de-fornecedores-com-o-extrato-mensal";
const DAY = 86_400_000;
interface Seed { bot: string; name: string; state: "in-use" | "idle" | "archived" }

/** What the curator would have written after weeks of turns, made by the server's own functions on its data folder. */
function seed(dataDir: string, skills: Seed[]): void {
  const at = (path: string) => JSON.stringify(new URL(path, import.meta.url).href);
  const code = `
    const { learnSkill } = await import(${at("../server/testing/learned-skills.ts")});
    const { markArchived, noteIdle, restartCount } = await import(${at("../server/skill-curator/state.ts")});
    const skills = ${JSON.stringify(skills)}, idle = {}, now = Date.now();
    for (const { bot, name, state } of skills) {
      learnSkill(bot, name);
      restartCount(bot, name, now - 40 * ${DAY});
      if (state === "idle") (idle[bot] ??= {})[name] = 14;
      if (state === "archived") markArchived(bot, name, { at: now - 3 * ${DAY}, workDays: 30 });
    }
    for (const [bot, days] of Object.entries(idle)) noteIdle(bot, days);
  `;
  execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { env: { ...process.env, DMZ_DATA_DIR: dataDir }, stdio: ["ignore", "inherit", "inherit"], timeout: 60_000 });
}

const has = (selector: string) => `Boolean(document.querySelector(${JSON.stringify(selector)}))`;
const press = (selector: string, label: string) => `(() => { const one = [...document.querySelectorAll(${JSON.stringify(`${selector} button`)})].find((button) => (button.getAttribute("aria-label") ?? button.textContent).trim().startsWith(${JSON.stringify(label)})); if (!one || one.disabled) return false; one.click(); return true; })()`;
const node = (id: string) => `[data-studio-node][data-key$="/${id}"]`;
const row = (name: string) => `[data-studio-item$="/${name}"]`;

let page: HeadlessPage | undefined;
async function main(): Promise<void> {
  const { chrome } = await ensureUiBrowser();
  if (chrome && !process.env.DMZ_CDP_CHROME) process.env.DMZ_CDP_CHROME = chrome;
  const { openHeadlessChrome } = await import("./testing/headless-chrome.ts");
  const profile = mkdtempSync(join(tmpdir(), "dmz-curator-chrome-"));
  let server: IdentityServer | undefined;
  const previews: MountedPreview[] = [];
  const results: string[] = [];
  try {
    server = await startIdentityServer({}, { language: "pt-br" });
    const owner = server.ownerCookie(), member = server.cookieFor([]);
    const ok = async (method: string, path: string, body: unknown = {}, who = owner): Promise<any> => {
      const answer = await server!.answer(method, path, who, {}, body);
      assert(answer.status < 300, `${method} ${path}: ${answer.status} ${JSON.stringify(answer.body)}`);
      return answer.body;
    };
    const make = async (name: string) => (await ok("POST", "/api/bots", { name, connections: ["skill-authoring"] })).bot.id as string;
    const empty = await make("Vazio"), ledger = await make("Contas"), shelved = await make("Guardadas");
    let own = { id: "", name: "" };
    for (const who of [owner, member]) for (const one of (await ok("GET", "/api/bots?messages=0", {}, who)).bots) {
      if (!one.defaultBot) continue;
      await ok("PATCH", `/api/bots/${one.id}`, { welcomed: true }, who);
      if (who === member) own = { id: one.id, name: one.name };
    }
    assert(own.id, "the member has a DmzBot of their own");

    await server.restart((dataDir) => seed(dataDir, [
      { bot: ledger, name: "enviar-fatura", state: "in-use" },
      { bot: ledger, name: "resumo-semanal", state: "idle" },
      { bot: ledger, name: "cobrar-atraso", state: "archived" },
      { bot: ledger, name: "fechar-caixa", state: "archived" },
      { bot: ledger, name: LONG, state: "idle" },
      { bot: shelved, name: "arquivo-ligado", state: "archived" },
      { bot: shelved, name: "arquivo-desligado", state: "archived" },
      { bot: shelved, name: `${LONG}-b`.slice(0, 64), state: "archived" },
      { bot: own.id, name: "resumo-semanal", state: "idle" },
      { bot: own.id, name: "cobrar-atraso", state: "archived" },
    ]));
    await ok("PATCH", `/api/bots/${ledger}/skills/fechar-caixa`, { enabled: false });
    await ok("PATCH", `/api/bots/${shelved}/skills/arquivo-desligado`, { enabled: false });
    const stored = async (bot: string, name: string, who = owner) => (await ok("GET", `/api/bots/${bot}/skills`, {}, who)).skills.find((one: { name: string }) => one.name === name) as { enabled: boolean; curation?: { state: string } };

    const as = async (cookie: string) => {
      const preview = await mountPreview({ info: { url: `http://127.0.0.1:${server!.port()}` }, auth: { cookie } }, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Skills", logLevel: "warn" });
      previews.push(preview);
      return preview.previewUrl;
    };
    const mine = await as(owner), theirs = await as(member);
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until, capture } = page;
    const size = (width: number) => send("Emulation.setDeviceMetricsOverride", { width, height: width < 768 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    const key = async (name: string, code: number) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code, ...(name === "Enter" && type === "keyDown" && { text: "\r" }) }); };

    /** Both appearances of what is on screen. */
    const shot = async (name: string) => {
      for (const skin of ["midnight", "daylight"]) {
        await evaluate(`document.documentElement.dataset.skin = ${JSON.stringify(skin)}; true`);
        await delay(800); // the colours take a moment to cross over
        writeFileSync(join(out!, `${name}-${skin}.png`), await capture());
      }
    };

    /** The Skills node of a bot, open on the map on a desk and as a page on a phone; answers the selector that holds it. */
    const openSkills = async (url: string, width: number, bot: string, name: string) => {
      await size(width);
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url });
      const HOME = `(() => {
        if (document.querySelector("[data-studio-list] [data-studio-row]")) { document.querySelector("[data-studio-swap]").click(); return false; }
        if (document.querySelector("[data-studio-map]:not([hidden]) [data-studio-node]")) return true;
        const item = [...document.querySelectorAll("[role=menu] [role^=menuitem]")].find((one) => one.textContent.trim() === "Studio");
        if (item) item.click();
        else (document.querySelector('[data-studio-back-to-chat]') ? null : document.querySelector('[data-sidebar-phone-bar] button[title="Ferramentas"]') ?? document.querySelector("[data-phone-corner]") ?? document.querySelector('button[data-studio-rail], button[aria-label="Studio"]'))?.click();
        return false;
      })()`;
      await until(HOME, 180_000);
      await key("Escape", 27);
      const search = 'input[aria-label="Buscar no mapa"]';
      await until(has(search), 30_000);
      await evaluate(`(() => { const one = document.querySelector(${JSON.stringify(search)}); one.focus(); one.select(); return true; })()`);
      await send("Input.insertText", { text: name });
      await delay(500);
      await key("Enter", 13);
      await until(has(node(`bot:${bot}`)), 30_000);
      await delay(800); // the map glides to the node
      await until(`(() => { const one = document.querySelector(${JSON.stringify(node(`bot:${bot}`))}); if (!one) return false; one.focus(); one.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); return true; })()`, 20_000);
      await until(`(() => { const one = [...document.querySelectorAll("[role=menu] [role=menuitem]")].find((item) => item.textContent.trim() === "Configurar"); one?.click(); return Boolean(one); })()`, 10_000);
      const card = width < 768 ? "[data-bot-page]" : `[data-studio-open="bot:${bot}"][data-studio-what=card]`;
      const held = width < 768 ? "[data-bot-page] [data-card-family=skills]" : `[data-studio-open="bot:${bot}"][data-studio-what=skills]`;
      await until(press(`${card} [data-card-families]`, "Habilidades"), 30_000);
      await until(`${has(held)} && !${has(`${held} [data-studio-waiting]`)}`, 30_000);
      await delay(1_200); // the bot's own skills route answers after the map's reading
      return held;
    };

    const rows = (held: string) => evaluate(`[...document.querySelectorAll(${JSON.stringify(`${held} [data-studio-item]`)})].map((one) => one.innerText.replace(/\\s+/g, " ").trim())`) as Promise<string[]>;
    const scrollTo = (selector: string) => evaluate(`(document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: "center" }), true)`);
    const sideways = () => evaluate("document.documentElement.scrollWidth <= innerWidth");

    for (const width of [1440, 390]) {
      for (const [bot, name, label, last] of [[empty, "Vazio", "vazio", ""], [ledger, "Contas", "estados", "fechar-caixa"], [shelved, "Guardadas", "so-arquivadas", ""]] as const) {
        const held = await openSkills(mine, width, bot, name);
        if (label !== "vazio") await until(`document.querySelector(${JSON.stringify(held)}).innerText.includes("Arquivada em")`, 30_000);
        if (last) await scrollTo(`${held} ${row(last)}`); else await scrollTo(held);
        assert(await sideways(), `${label} ${width}: nothing scrolls sideways`);
        results.push(`${label} ${width}: ${JSON.stringify(await rows(held))}`);
        await shot(`${label}-${width}`);
        if (label === "estados") {
          await scrollTo(`${held} ${row(LONG)}`);
          await shot(`nome-longo-${width}`);
        }
      }
      const held = await openSkills(theirs, width, own.id, own.name);
      await until(`document.querySelector(${JSON.stringify(held)}).innerText.includes("Arquivada em")`, 30_000);
      await scrollTo(`${held} ${row("cobrar-atraso")}`);
      results.push(`bot pessoal, dono sem permissões ${width}: ${JSON.stringify(await rows(held))}`);
      await shot(`bot-pessoal-${width}`);
    }

    /** "Restore" with Tab, Enter and the arrows alone, from the first control of the node. */
    const restoreByKeys = async (url: string, width: number, bot: string, botName: string, skill: string, who: string, label: string) => {
      const held = await openSkills(url, width, bot, botName);
      await until(has(`${held} ${row(skill)} [aria-haspopup=menu]`), 30_000);
      await evaluate(`document.querySelector(${JSON.stringify(`${held} :is(button, [role=switch])`)}).focus(); true`);
      const onTrigger = () => evaluate(`document.activeElement === document.querySelector(${JSON.stringify(`${held} ${row(skill)} [aria-haspopup=menu]`)})`);
      let tabs = 0;
      while (!(await onTrigger())) { assert(tabs++ < 80, `${label}: the menu of ${skill} is not reached by Tab`); await key("Tab", 9); }
      await key("Enter", 13);
      await until(has("[role=menu] [role=menuitem]"), 10_000);
      let arrows = 0;
      while (!(await evaluate(`document.activeElement?.textContent.trim() === "Restaurar"`))) { assert(arrows++ < 10, `${label}: "Restaurar" is not reached in the menu`); await key("ArrowDown", 40); }
      await shot(`${label}-menu-${width}`);
      await key("Enter", 13);
      const until_ = Date.now() + 20_000;
      while ((await stored(bot, skill, who)).curation) { assert(Date.now() < until_, `${label}: ${skill} stays archived`); await delay(200); }
      await until(`!(document.querySelector(${JSON.stringify(`${held} ${row(skill)}`)})?.innerText ?? "").includes("Arquivada")`, 20_000);
      await delay(500);
      const off = (await stored(bot, skill, who)).enabled === false;
      await until(`document.querySelector(${JSON.stringify(`${held} ${row(skill)}`)}).innerText.includes(${JSON.stringify(off ? "saiu do arquivo e segue desligada" : "voltou a valer")})`, 10_000);
      await shot(`${label}-depois-${width}`);
      const after = await stored(bot, skill, who);
      const focus = await evaluate(`document.activeElement === document.body ? "body" : (document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent.trim().slice(0, 60))`);
      results.push(`restaurar por teclado, ${label} ${width}: ${tabs} Tabs, ${arrows} setas, ligada=${after.enabled}, foco depois=${JSON.stringify(focus)}`);
      return after;
    };

    // The switch of an archived one changes only whether it is on (A11b).
    const held = await openSkills(mine, 1440, ledger, "Contas");
    const toggle = `${held} ${row("cobrar-atraso")} [role=switch]`;
    await until(has(`${toggle}[aria-checked=true]`), 30_000);
    await scrollTo(toggle);
    await evaluate(`document.querySelector(${JSON.stringify(toggle)}).click(); true`);
    await until(`document.querySelector(${JSON.stringify(`${held} ${row("cobrar-atraso")}`)}).innerText.includes("e desligada")`, 30_000);
    assert.equal((await stored(ledger, "cobrar-atraso")).curation?.state, "archived");
    await delay(500);
    await shot("chave-desligada-segue-arquivada-1440");
    await until(has(`${toggle}[aria-checked=false]`), 20_000);
    await evaluate(`document.querySelector(${JSON.stringify(toggle)}).click(); true`);
    // Turning one back on is previewed, as for any skill.
    await until(has("[data-studio-inline-preview]"), 30_000);
    await scrollTo("[data-studio-inline-preview]");
    await shot("religar-arquivada-confirmacao-1440");
    results.push(`confirmação ao religar uma arquivada: ${JSON.stringify(await evaluate(`document.querySelector("[data-studio-inline-preview]").innerText.replace(/\\s+/g, " ")`))}`);
    await until(`document.querySelector("[data-studio-inline-preview]").innerText.includes("Ela segue arquivada")`, 5_000);
    await until(press("[data-studio-inline-preview]", "Aplicar"), 20_000);
    await until(has(`${toggle}[aria-checked=true]`), 30_000);
    assert.equal((await stored(ledger, "cobrar-atraso")).curation?.state, "archived");
    results.push("a chave liga e desliga uma arquivada, que segue arquivada: ok");

    assert.equal((await restoreByKeys(mine, 1440, ledger, "Contas", "cobrar-atraso", owner, "ligada")).enabled, true);
    assert.equal((await restoreByKeys(mine, 1440, ledger, "Contas", "fechar-caixa", owner, "desligada")).enabled, false);
    assert.equal((await restoreByKeys(mine, 390, shelved, "Guardadas", "arquivo-ligado", owner, "telefone")).enabled, true);
    assert.equal((await restoreByKeys(theirs, 1440, own.id, own.name, "cobrar-atraso", member, "bot-pessoal")).enabled, true);
  } catch (error) {
    if (page) await page.capture().then((image) => writeFileSync(join(out!, "falha.png"), image)).catch(() => {});
    throw error;
  } finally {
    writeFileSync(join(out!, "resultados.txt"), `${results.join("\n")}\n`);
    console.log(results.join("\n"));
    page?.close();
    await page?.exited(10_000);
    for (const preview of previews) await preview.close();
    await server?.stop();
    rmSync(profile, { recursive: true, force: true });
  }
}

const limit = setTimeout(() => { console.error("verify-skill-curator: over 9 minutes"); page?.close(); process.exit(1); }, 540_000);
await main();
clearTimeout(limit);
process.exit(0);
