import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlDmz } from "../control-dmz.ts";
import { UI_TOOLS_DIR, type UiHandle } from "./control-dmz-ui.ts";
import { stopAfterTest } from "./ui-launcher.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const enabled = process.env.DMZ_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));

describe("dictation in the isolated real browser", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); });

  (enabled ? it : it.skip)("dictates by the page's own recorder and the server's transcription, and stops on send", async () => {
    let output = "";
    let errors = "";
    let info!: { ui: string; url: string; botId: string };
    child = spawn(process.execPath, ["--experimental-strip-types", join(root, "scripts/control-dmz.ts"), "ui", "launch", "--entry", "dictation"], {
      cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    stopAfterTest(child);
    child.stdout!.on("data", chunk => { output += String(chunk); });
    child.stderr!.on("data", chunk => { errors += String(chunk); });
    child.on("error", error => { errors += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`Fixture exited: ${errors}`);
      try { info = JSON.parse(output); return Boolean(info.ui); } catch { return false; }
    }, { timeout: 180_000 }).toBe(true);
    const handle = JSON.parse(readFileSync(info.ui, "utf8")) as UiHandle;
    const ui = (verb: string, ...args: string[]) => runControlDmz(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const input = () => evaluate('document.querySelector("textarea")?.value');
    const button = (label: string) => evaluate(`Boolean(document.querySelector('button[aria-label="${label}"]'))`);
    const click = (label: string) => ui("click", "--name", label);
    const stats = () => evaluate("window.dictationFixture.stats()");
    /** Records a loud synthetic clip, then stops the way the person does; the page uploads it and the fixture answers `text`. */
    const dictate = async (text: string) => {
      await evaluate(`window.dictationFixture.nextText(${JSON.stringify(text)}); window.dictationFixture.speak(true); true`);
      await click("Start dictation");
      await expect.poll(async () => (await stats()).capturing, { timeout: 20_000 }).toBe(true);
      await new Promise(resolve => setTimeout(resolve, 1500));
      await evaluate("window.dictationFixture.speak(false); true");
      await click("Stop dictation");
    };

    // With the server's key (hearing) and a secure context, the button is there and a spoken clip lands in the textarea.
    await expect.poll(() => button("Start dictation"), { timeout: 30_000 }).toBe(true);
    await dictate("架空の一文目。");
    await expect.poll(input, { timeout: 20_000 }).toBe("架空の一文目。");
    await expect.poll(async () => (await stats()).capturing).toBe(false);
    await expect.poll(() => button("Start dictation")).toBe(true);
    await dictate("架空の二文目。");
    await expect.poll(input, { timeout: 20_000 }).toBe("架空の一文目。 架空の二文目。");
    expect((await stats()).uploads).toBe(2);

    // Sending stops the capture, and a transcription that answers after the send never comes back into the box.
    await evaluate('window.dictationFixture.hold(true); window.dictationFixture.nextText("送信後の独り言。"); window.dictationFixture.speak(true); true');
    await click("Start dictation");
    await expect.poll(async () => (await stats()).capturing, { timeout: 20_000 }).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    await evaluate("window.dictationFixture.speak(false); true");
    await click("Stop dictation");
    await expect.poll(async () => (await stats()).held, { timeout: 20_000 }).toBe(1);
    await click("Send message");
    await expect.poll(input).toBe("");
    expect((await stats()).capturing).toBe(false);
    await evaluate("window.dictationFixture.release(); true");
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(await input()).toBe("");
    await expect.poll(async () => {
      const result = await runControlDmz(["messages", "--url", info.url, "--bot", info.botId], { env: { ...process.env, DMZBOT_URL: info.url, DMZBOT_TOKEN: handle.token! } }) as { messages: Array<{ role: string; text?: string }> };
      return result.messages.filter(message => message.role === "user").map(message => message.text);
    }, { timeout: 20_000 }).toEqual(["架空の一文目。 架空の二文目。"]);

    // Without the server's flag the button is not offered at all.
    await evaluate('location.search = "?hearing=0"; true');
    await expect.poll(() => evaluate('Boolean(document.querySelector("textarea"))'), { timeout: 30_000 }).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(await button("Start dictation")).toBe(false);

    // Without a microphone API (no secure context, say) it is hidden even when the server could transcribe.
    await evaluate('location.search = "?mic=0"; true');
    await expect.poll(() => evaluate('Boolean(document.querySelector("textarea"))'), { timeout: 30_000 }).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(await button("Start dictation")).toBe(false);
  }, 300_000);
});
