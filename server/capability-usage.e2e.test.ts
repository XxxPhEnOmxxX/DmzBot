// End to end on a disposable server and the fake Claude engine: a turn's calls land in the bot's daily counts, once each
// and with nothing they carried, and leave with the bot.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { turnedOffText } from "./drivers/agents-tool-groups.ts";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";

it("counts a turn's calls by capability and day, and forgets a deleted bot", async () => {
  const session = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([
    { name: "Bash", input: { command: "echo private-words" }, output: "private-words" },
    { name: "WebSearch", input: { query: "private-words" }, output: "none" },
    { name: "mcp__agents__list_triggers", input: {}, output: "[]" },
    { name: "mcp__agents__list_triggers", input: {}, output: "[]" },
    { name: "mcp__agents__trigger", input: {}, ok: false, output: turnedOffText("trigger", ["automations"]) },
  ]) }, undefined, undefined, undefined, { scripted: false }, []);
  try {
    const cli = (...args: string[]) => runControlDmz(args, { env: session.auth!.env }) as Promise<any>;
    const file = join(session.info.dataDir, "capability-usage.json");
    const bots = () => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).bots : {};
    const { bot } = await cli("new-bot", "--name", "Counter");
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Go.");
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const today = new Date().toISOString().slice(0, 10);
    await expect.poll(() => bots()[bot.id], { timeout: 10_000 }).toEqual({
      files: { calls: { [today]: 1 } }, web: { calls: { [today]: 1 } }, automations: { calls: { [today]: 2 }, refused: { [today]: 1 } },
    });
    expect(readFileSync(file, "utf8")).not.toMatch(/private-words|Counter/);
    const { capabilities, since } = (await session.api!("GET", `/api/bots/${bot.id}/capabilities`)).body as any;
    expect(capabilities.find((one: any) => one.id === "automations")).toMatchObject({ on: true, calls: 2, refused: 1 });
    expect(since).toBe(today);

    expect((await session.api!("DELETE", `/api/bots/${bot.id}`)).status).toBeLessThan(300);
    await expect.poll(() => Object.keys(bots()), { timeout: 10_000 }).not.toContain(bot.id);
  } finally {
    await session.close();
  }
}, 120_000);
