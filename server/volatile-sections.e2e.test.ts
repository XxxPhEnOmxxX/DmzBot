// 2026-12-16-01 end to end, in server mode on a disposable fixture with the fake Claude engine: a warm process gets
// only the volatile sections that changed, a bot's mention or recap does not mount dmzbot-docs while a question about
// the app does, and the usage ledger books the cache write Claude reports, with no reasoning figure.
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { VOLATILE_SECTIONS_NOTE_PREFIX } from "./drivers/prompt-split.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import type { WireBot } from "../shared/wire.ts";

const WHOLE_BLOCK = "This part of your instructions changes from turn to turn";

it("sends a warm Claude process only the changed volatile sections, keeps dmzbot-docs out of a bot's recap, and books the cache write", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dmz-volatile-e2e-"));
  const prompts = join(scratch, "claude-prompts.jsonl");
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "model-call", FAKE_CLAUDE_PROMPTS: prompts },
    undefined, undefined, undefined, undefined, [], undefined, undefined, undefined, { serverMode: true });
  const control = (...args: string[]) => runControlDmz([...args, "--url", fixture.info.url], { env: fixture.auth!.env });
  try {
    const { bots } = (await fixture.api!("GET", "/api/bots")).body as { bots: WireBot[] };
    const bot = bots.find((candidate) => candidate.name === "DmzBot")!;
    const turn = async (text: string) => {
      await control("send", "--bot", bot.id, "--text", text);
      expect(await control("wait", "--bot", bot.id, "--timeout", "30")).toMatchObject({ status: "settled" });
      const sent = readFileSync(prompts, "utf8").trim().split("\n").at(-1)!;
      return (JSON.parse(sent) as { message: { content: string } }).message.content;
    };

    const first = await turn("hello");
    expect(first).toContain(WHOLE_BLOCK);
    expect(first).toContain("File locations for this bot");
    const later = [await turn("again"), await turn("third")];
    for (const prompt of later) {
      expect(prompt).not.toContain(WHOLE_BLOCK);
      expect(prompt).not.toContain("File locations for this bot");
      if (prompt.includes("<system-reminder>")) expect(prompt).toContain(VOLATILE_SECTIONS_NOTE_PREFIX);
    }
    expect(later.at(-1)).not.toContain("<system-reminder>");

    const recap = await turn('What @DmzBot said: "The chart is ready."');
    expect(recap).toContain(VOLATILE_SECTIONS_NOTE_PREFIX);
    expect(recap).toContain("[Skill instructions]");
    expect(recap).not.toContain('id="dmzbot-docs"');
    expect(recap).not.toContain("File locations for this bot");
    const question = await turn("como configuro o DmzBot?");
    expect(question).toContain('id="dmzbot-docs"');

    const usage = join(fixture.info.dataDir, "usage");
    expect(existsSync(usage)).toBe(true);
    const rows = readdirSync(usage).filter((name) => name.endsWith(".jsonl"))
      .flatMap((name) => readFileSync(join(usage, name), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>));
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row).toMatchObject({ driverKind: "claudeAgent", cacheWrite: 300, cachedInput: 2 });
      expect(row).not.toHaveProperty("reasoning");
    }
  } finally {
    await fixture.close();
    await removeTempDir(scratch);
  }
}, 120_000);
