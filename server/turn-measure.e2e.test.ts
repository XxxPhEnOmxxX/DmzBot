import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import type { UsageRow } from "./usage-ledger.ts";

it("books each direct and room turn's sections, adding up to its prompt bytes, with its start and no text", async () => {
  const fixture = await launchVerificationServer(process.env);
  const control = (...args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
  const rows = (): UsageRow[] => {
    const dir = join(fixture.info.dataDir, "usage");
    try {
      return readdirSync(dir).filter((name) => name.endsWith(".jsonl")).flatMap((name) => readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as UsageRow));
    } catch { return []; }
  };
  try {
    const { bot } = await control("new-bot", "--name", "Measured bot");
    const patched = await fixtureFetch(`${fixture.info.url}/api/bots/${bot.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ modelSelection: { ...bot.modelSelection, effort: "low" } }) }, fixture.auth!);
    expect(patched.ok, await patched.text()).toBe(true);
    await control("send", "--bot", bot.id, "--text", "PRIVATE-DIRECT-TEXT");
    expect((await control("wait", "--bot", bot.id, "--timeout", "60")).status).toBe("settled");
    const { channel } = await control("new-channel", "--name", "Measured room", "--members", bot.id);
    await control("send-channel", "--channel", channel.id, "--text", "PRIVATE-ROOM-TEXT");
    expect((await control("wait", "--channel", channel.id, "--timeout", "60")).status).toBe("settled");
    await expect.poll(() => rows().length, { timeout: 10_000 }).toBe(2);
    for (const row of rows()) {
      const sections = Object.values(row.sections ?? {});
      expect(sections.length, row.threadId).toBeGreaterThan(3);
      expect(sections.reduce((n, [bytes]) => n + bytes, 0)).toBe(row.promptBytes!.stable + row.promptBytes!.volatile);
      expect(row.effort, row.threadId).toBe("low");
      expect(row.start?.firstTokenMs).toBeGreaterThanOrEqual(0);
    }
    expect(JSON.stringify(rows())).not.toContain("PRIVATE-");
    expect(JSON.stringify(rows())).not.toContain("You are Measured bot");
  } finally { await fixture.close(); }
}, 120_000);
