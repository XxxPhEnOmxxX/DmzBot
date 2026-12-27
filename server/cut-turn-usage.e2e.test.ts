// Proof of 2026-12-27-32, items 2 and 9: what the usage ledger records for a turn that was cut, on a real server.
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-dmz.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_ACP = join(SERVER_DIR, "testing", "fake-acp-cli.ts");

describe.skipIf(process.platform === "win32")("the usage ledger of a cut turn", () => {
  let fixture: VerificationServer;
  let home: string;

  beforeAll(async () => {
    chmodSync(FAKE_ACP, 0o755);
    fixture = await launchVerificationServer({ ...process.env, DMZ_TEST_STALL_CLOCK: "1", FAKE_CLAUDE_MODE: "hang" },
      undefined, undefined, undefined, undefined, [], undefined, undefined, (config, dataDir) => {
        home = dataDir;
        Object.assign(config.instances, {
          acpCrash: { driver: "customAcp", environment: { FAKE_ACP_MODE: "crash-in-prompt", FAKE_ACP_MODELS: "fake-model" }, config: { cli: FAKE_ACP, fullAuto: true } },
        });
      });
  }, hostTimeout(120_000));
  afterAll(async () => { await fixture?.close(); });

  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await fixture.api!(method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const rows = (botId: string) => {
    const file = join(home, "usage", `${new Date().toISOString().slice(0, 7)}.jsonl`);
    if (!existsSync(file)) return [];
    const text = readFileSync(file, "utf8");
    return text.slice(0, text.lastIndexOf("\n") + 1).split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((row) => row.botId === botId);
  };
  const newBot = async (name: string, modelSelection?: { instanceId: string; model: string }) =>
    (await ok("POST", "/api/bots", { name, ...(modelSelection ? { modelSelection } : {}) })).bot as { id: string; threadId: string };
  const send = (bot: { id: string; threadId: string }) => ok("POST", `/api/bots/${bot.id}/messages`, { text: "hello", threadId: bot.threadId });
  const transcript = async (bot: { threadId: string }) => JSON.stringify(await ok("GET", `/api/threads/${bot.threadId}/messages?limit=50`));
  const started = (bot: { threadId: string }) => expect.poll(() => {
    try { return readFileSync(join(home, "native", `${bot.threadId}.ndjson`), "utf8").includes('"subtype":"init"'); } catch { return false; }
  }, { timeout: hostTimeout(30_000) }).toBe(true);

  it("books a turn the person stopped", async () => {
    const bot = await newBot("Stopped");
    await send(bot);
    await started(bot);
    await ok("POST", "/api/turns/stop", { botIds: [bot.id] });
    await expect.poll(() => rows(bot.id).length, { timeout: hostTimeout(20_000) }).toBe(1);
  }, hostTimeout(90_000));

  // `it.fails` marks a confirmed defect: swap for `it` when fixed.
  it.fails("books a turn the watchdog stopped", async () => {
    const bot = await newBot("Stalled");
    await send(bot);
    await started(bot);
    writeFileSync(join(home, "stall-turns"), "");
    await expect.poll(() => transcript(bot), { timeout: hostTimeout(15_000) }).toContain("the turn was stopped");
    // Past the watchdog's release of the conversation (6 s), when nothing of the turn is left to report.
    await new Promise((resolve) => setTimeout(resolve, 8_000));
    expect(rows(bot.id)).toHaveLength(1);
  }, hostTimeout(90_000));

  it("books an ACP turn whose process died before its result", async () => {
    const bot = await newBot("Crashed", { instanceId: "acpCrash", model: "fake-model" });
    await send(bot);
    await expect.poll(() => rows(bot.id).length, { timeout: hostTimeout(30_000) }).toBe(1);
  }, hostTimeout(90_000));
});
