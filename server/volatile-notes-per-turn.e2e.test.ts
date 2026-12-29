// 2026-12-14-26: what leading system-reminder blocks a resumed turn carries, turn after turn, in server mode
// with the fake engine, when nothing in the instructions changed between the turns.
import { withOnly } from "./testing/bot-with-everything.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { withoutTurnClock } from "./testing/turn-clock-text.ts";

const LEADING = /^(?:<system-reminder>\n[\s\S]*?<\/system-reminder>\n\n)+/;

it("sends the instruction reminders once, not on every turn, when nothing changed", async () => {
  const fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, undefined, ["codex"]);
  const table: unknown[] = [];
  const control = async (...args: string[]) => runControlDmz([...args, "--url", fixture.info.url], { env: fixture.auth!.env }) as Promise<any>;
  try {
    const bot = ((await fixture.api!("POST", "/api/bots", withOnly({ name: "Notes probe" }, "files", "browser", "computer"))).body as any).bot;
    const thread: string = bot.threadId;
    for (const n of [1, 2, 3, 4]) {
      await control("send", "--bot", bot.id, "--task", thread, "--text", `TURN_${n} hello`);
      expect((await control("wait", "--bot", bot.id, "--task", thread, "--timeout", "30")).status).toBe("settled");
      const text = withoutTurnClock(String(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt.message.content));
      const lead = text.match(LEADING)?.[0] ?? "";
      const blocks = lead ? lead.split(/(?<=<\/system-reminder>)\n\n/).filter(Boolean) : [];
      table.push({ turn: n, leadingBytes: Buffer.byteLength(lead), blocks: blocks.map(b => ({ bytes: Buffer.byteLength(b), head: b.split("\n").slice(1, 2)[0]!.slice(0, 80), labels: [...b.matchAll(/^\[([^\]\n]+)\]$/gm)].map(m => m[1]) })), full: lead });
    }
    writeFileSync(`${fixture.info.logPath}.notes.json`, JSON.stringify(table, null, 2));
    const rows = table as Array<{ leadingBytes: number; blocks: Array<{ head: string; labels: string[] }> }>;
    // Turn 1 carries the whole volatile half once (launch). Turn 2 carries the Surface once, because the first turn pinned
    // the conversation to the built-in browser. From turn 3 on, with nothing changed, no reminder goes at all.
    expect(rows[0]!.blocks.map(b => b.head)).toEqual([expect.stringContaining("changes from turn to turn")]);
    expect(rows[1]!.blocks.map(b => b.labels)).toEqual([["Surface"]]);
    expect(rows[2]!.leadingBytes).toBe(0);
    expect(rows[3]!.leadingBytes).toBe(0);
  } finally { await fixture.close(); }
  expect(existsSync(fixture.info.dataDir)).toBe(false);
}, 120_000);
