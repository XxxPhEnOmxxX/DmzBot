// Which rows of the usage ledger are turns (2026-12-27-92), on a real server: every turn that ends leaves exactly one row
// marked `turn`, whoever asked for it and however it ended. Cut turns are in cut-turn-usage.e2e.test.ts; the calls that are no
// turn, in helper-model, context-compaction, cache-keepwarm-stopped and event-channel-cycle.
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-dmz.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const FAKE_ACP = fileURLToPath(new URL("./testing/fake-acp-cli.ts", import.meta.url));
const WAIT = { timeout: hostTimeout(30_000), interval: 100 };

describe.skipIf(process.platform === "win32")("the usage ledger's rows of turns", () => {
  let fixture: VerificationServer, home: string;
  beforeAll(async () => {
    chmodSync(FAKE_ACP, 0o755);
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, [], undefined, undefined, (config, dataDir) => {
      home = dataDir;
      Object.assign(config.instances, {
        acpFails: { driver: "customAcp", environment: { FAKE_ACP_MODE: "fail-after-text", FAKE_ACP_MODELS: "fake-model" }, config: { cli: FAKE_ACP, fullAuto: true } },
      });
    });
  }, hostTimeout(120_000));
  afterAll(async () => { await fixture?.close(); });

  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await fixture.api!(method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body as any;
  };
  const rows = (botId: string): Array<{ turn?: true; threadId: string; driverKind: string; trigger: { kind: string } }> => {
    const file = join(home, "usage", `${new Date().toISOString().slice(0, 7)}.jsonl`);
    if (!existsSync(file)) return [];
    const text = readFileSync(file, "utf8");
    return text.slice(0, text.lastIndexOf("\n") + 1).split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((row) => row.botId === botId);
  };
  const turns = (botId: string) => rows(botId).filter((row) => row.turn === true);
  const idle = async (botId: string) => (await ok("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === botId).busy === false;
  const newBot = async (name: string, instanceId?: string) =>
    (await ok("POST", "/api/bots", { name, ...(instanceId ? { modelSelection: { instanceId, model: "fake-model" } } : {}) })).bot as { id: string; threadId: string };
  /** One row for the turn just asked for, still one once the bot is idle. */
  const oneMore = async (botId: string, before: number) => {
    await expect.poll(() => turns(botId).length, WAIT).toBe(before + 1);
    await expect.poll(() => idle(botId), WAIT).toBe(true);
    expect(turns(botId)).toHaveLength(before + 1);
    return turns(botId).at(-1)!;
  };

  it("a conversation's turns, one row each, and a routine's", async () => {
    const bot = await newBot("Talks");
    for (const [index, text] of ["hello", "and again"].entries()) {
      await ok("POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId });
      expect(await oneMore(bot.id, index)).toMatchObject({ threadId: bot.threadId, driverKind: "claudeAgent", trigger: { kind: "user" } });
    }
    const { routine } = await ok("POST", "/api/routines", { name: "Daily", botId: bot.id, prompt: "Report", schedule: { type: "daily", time: "03:00" }, enabled: false });
    await ok("POST", `/api/routines/${routine.id}/run`);
    expect(await oneMore(bot.id, 2)).toMatchObject({ trigger: { kind: "routine" } });
  }, hostTimeout(90_000));

  it("a room member's turn", async () => {
    const bot = await newBot("In a room");
    const room = (await ok("POST", "/api/groups", { name: "Room", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } })).group;
    await ok("POST", `/api/groups/${room.id}/messages`, { text: "hello", threadId: room.threadId });
    expect(await oneMore(bot.id, 0)).toMatchObject({ threadId: room.threadId });
  }, hostTimeout(60_000));

  it("a turn that failed", async () => {
    const bot = await newBot("Fails", "acpFails");
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: "hello", threadId: bot.threadId });
    expect(await oneMore(bot.id, 0)).toMatchObject({ driverKind: "customAcp" });
  }, hostTimeout(60_000));
});
