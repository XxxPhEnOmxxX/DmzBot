// The Chrome engine's Chrome in the real bot box, where both can run: Linux with an unprivileged bubblewrap and a Chrome
// named by DMZ_CDP_CHROME (or DMZ_CDP_E2E=1 for the installed one). Elsewhere the suite says so and skips; launch.test.ts
// checks the command, and backends.test.ts and engines.test.ts the box asked for and refused.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { BotBox } from "../../bot-box/box.ts";
import { detectBox } from "../../bot-box/detect.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { CdpBrowser } from "../cdp/browser.ts";
import { CHROME } from "../cdp/testing/real-chrome.ts";
import { sandboxDisabled } from "./host-setup.ts";
import { CHROME_SECCOMP_FD, FIRST_START_MS, launchChrome } from "./launch.ts";

const env: NodeJS.ProcessEnv = { ...process.env, DMZ_MODE: "server", DMZ_BOT_BOX: "required" };
const detection = detectBox({ env });
const available = detection.box === "bwrap" && detection.tools !== null && CHROME !== null;
const root = mkdtempSync(join(tmpdir(), "dmz-chrome-box-"));
afterAll(() => removeTempDir(root));

describe.skipIf(!available)(`the Chrome engine's Chrome in the real box (${available ? "bubblewrap and Chrome here" : `skipped: ${CHROME ? detection.reason : "no Chrome named"}`})`, () => {
  it("answers on its pipe, sees its profile and its downloads, and neither the data folder nor the server's keys", async () => {
    const dataDir = join(root, "home", ".dmzbot");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, "config.json"), "secret-config");
    const profile = join(dataDir, "browser", "profiles", "p1");
    const downloads = join(dataDir, "browser", "downloads", "p1");
    mkdirSync(profile, { recursive: true });
    mkdirSync(downloads, { recursive: true });
    writeFileSync(join(downloads, "visible.txt"), "visible-download");
    const box = new BotBox();
    await box.start({ dataDir, home: dirname(dataDir), port: 0, denyEnv: new Set(), env, log: () => {}, detect: () => detection });
    try {
      const chromeBox = box.browserBox(CHROME_SECCOMP_FD, [dirname(CHROME!)]);
      expect(chromeBox).not.toBeNull();
      const chrome = await launchChrome({
        executablePath: CHROME!, userDataDir: profile, mode: "headless", host: "server", box: chromeBox, boxWritable: [downloads],
        sandbox: !sandboxDisabled(process.env), env: { ...process.env, DMZ_ANTHROPIC_API_KEY: "sk-ant-test-key" }, handshakeTimeoutMs: FIRST_START_MS,
      });
      try {
        expect(readFileSync(`/proc/${chrome.pid}/environ`, "utf8")).not.toContain("sk-ant-test-key");
        const browser = await CdpBrowser.connect(chrome.transport, { identity: null, headless: true, permissions: false });
        const tab = await browser.waitForPage(() => true, 15_000);
        // Chrome's own view of a file:// address, through CDP: the driver opens none for a bot (cdp/page.ts), and this
        // checks what the box lets Chrome see, not the driver.
        const shown = async (url: string) => {
          const loaded = tab.session.waitFor("Page.frameStoppedLoading", { timeoutMs: 15_000 }).catch(() => undefined);
          await tab.session.send("Page.navigate", { url }).catch(() => undefined);
          await loaded;
          return String(await tab.evaluate("document.body ? document.body.innerText : ''").catch(() => ""));
        };
        expect(await shown(`file://${join(downloads, "visible.txt")}`)).toContain("visible-download");
        expect(await shown(`file://${join(dataDir, "config.json")}`)).not.toContain("secret-config");
        await browser.close();
      } finally {
        await chrome.close(3_000);
      }
    } finally {
      await box.stop();
    }
  }, 120_000);
});
