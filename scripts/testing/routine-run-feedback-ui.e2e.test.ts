import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { runControlDmz } from "../control-dmz.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { fixtureFetch } from "../../server/testing/fixture-fetch.ts";
import { asOwner } from "./ui-owner.ts";
import { stopAfterTest } from "./ui-launcher.ts";
import { openFromSidebar } from "./ui-nav.ts";

let child: ChildProcess | undefined;
afterAll(() => waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }));

(process.env.DMZ_UI_E2E === "1" ? it : it.skip)("Run now shows pending, its exact result, and retryable request errors", async () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  let output = "";
  child = spawn(process.execPath, ["--experimental-strip-types", "scripts/control-dmz.ts", "ui", "launch", "--server-mode"], { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  stopAfterTest(child);
  child.stdout!.on("data", chunk => { output += chunk; });
  let fixture: { ui: string; url: string; botId: string };
  await expect.poll(() => {
    try { fixture = JSON.parse(output); return Boolean(fixture.ui); } catch { return false; }
  }, { timeout: 120_000 }).toBe(true);
  const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", fixture.ui, ...args]) as Promise<any>;
  const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
  const response = await fixtureFetch(`${fixture!.url}/api/routines`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Feedback fixture", prompt: "Reply with the fixture response.", botId: fixture!.botId, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } }) }, asOwner(fixture!));
  expect(response.ok).toBe(true);
  const { routine } = await response.json();
  await expect.poll(() => evaluate(openFromSidebar("Automations")), { timeout: 15_000 }).toBe(true);
  // The Automations page: the row opens the automation's panel, where Run now and its recent runs are.
  const row = `li[data-automation="${routine.id}"] button`;
  await expect.poll(() => evaluate(`Boolean(document.querySelector('${row}'))`), { timeout: 15_000 }).toBe(true);
  await evaluate(`document.querySelector('${row}').click()`);
  const panel = () => evaluate('document.querySelector(\'aside[aria-label="Automation"]\')?.innerText ?? ""');
  const runButton = "[...document.querySelectorAll('aside[aria-label=\"Automation\"] button')].find(b => b.textContent.trim() === 'Run now')";
  await expect.poll(() => evaluate(`Boolean(${runButton})`)).toBe(true);
  // Delay only this fixture's run POST; two queued clicks must still send once.
  await evaluate(`window.fixtureFetch = window.fetch; window.runPosts = 0; window.fetch = async (...args) => { if (String(args[0]).endsWith('/${routine.id}/run')) { window.runPosts++; await new Promise(resolve => window.releaseRun = resolve); } return window.fixtureFetch(...args); }; const button = ${runButton}; button.click(); button.click();`);
  await expect.poll(panel).toContain("Starting…");
  await expect.poll(() => evaluate('window.runPosts')).toBe(1);
  await evaluate('window.releaseRun()');
  await expect.poll(panel, { timeout: 30_000 }).toContain("hello from fake claude");
  expect(await panel()).toContain("✓");
  const { runs } = await fixtureFetch(`${fixture!.url}/api/routines`, {}, asOwner(fixture!)).then(r => r.json());
  expect(runs.filter((run: any) => run.routineId === routine.id)).toHaveLength(1);
  // An unsuccessful new attempt must show its error beside the button, and start no run.
  await evaluate(`window.fetch = (...args) => String(args[0]).endsWith('/${routine.id}/run') ? Promise.resolve(new Response(JSON.stringify({error:'Fixture run rejected'}), {status:409, headers:{'Content-Type':'application/json'}})) : window.fixtureFetch(...args)`);
  const alert = () => evaluate('document.querySelector(\'aside[aria-label="Automation"] [role=alert]\')?.innerText ?? ""');
  await evaluate(`${runButton}.click()`);
  await expect.poll(alert).toContain("Fixture run rejected");
  await evaluate('window.fetch = window.fixtureFetch');
  await evaluate(`${runButton}.click()`);
  await expect.poll(alert, { timeout: 30_000 }).toBe("");
  await expect.poll(async () => (await fixtureFetch(`${fixture!.url}/api/routines`, {}, asOwner(fixture!)).then(r => r.json())).runs
    .filter((run: any) => run.routineId === routine.id && run.status === "completed").length, { timeout: 30_000 }).toBe(2);
  if (process.env.DMZ_RUN_FEEDBACK_SCREENSHOT) await ui("screenshot", "--out", process.env.DMZ_RUN_FEEDBACK_SCREENSHOT);
}, 180_000);
