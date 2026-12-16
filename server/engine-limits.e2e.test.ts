import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

it("a bot's turn reads its accounts' usage limits through its own capability, and nothing else may", async () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-engine-limits-"));
  const gate = join(folder, "finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate }, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { serverMode: true });
  try {
    const request = (path: string, init: RequestInit = {}) => fixtureFetch(fixture.info.url + path, { ...init, headers: { "content-type": "application/json", ...init.headers } }, fixture.auth!);
    const { bot } = await (await request("/api/bots", { method: "POST", body: JSON.stringify({ name: "Scout" }) })).json() as { bot: { id: string; threadId: string } };
    await runControlDmz(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "How much Claude is left?"], { env: fixture.auth!.env });
    let token = "";
    await expect.poll(() => {
      try { token = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN; } catch { return false; }
      return Boolean(token);
    }, { timeout: 15_000 }).toBe(true);

    expect((await request("/api/internal/engine-limits", { headers: { authorization: "Bearer wrong" } })).status).toBeGreaterThanOrEqual(400);
    const answer = await request("/api/internal/engine-limits", { headers: { authorization: `Bearer ${token}` } });
    expect(answer.status).toBe(200);
    const { text } = await answer.json() as { text: string };
    const accounts = JSON.parse(text).accounts as Array<{ engine: string; status: string; windows: unknown[]; why?: string }>;
    const claude = accounts.find((account) => account.engine === "claudeAgent");
    expect(claude, text).toMatchObject({ status: "unknown", windows: [] });
    expect(claude!.why, text).toBeTruthy();
    writeFileSync(gate, "finish");
  } finally {
    await fixture.close();
    await removeTempDir(folder);
  }
});
