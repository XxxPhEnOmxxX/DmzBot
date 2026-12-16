// A warm Claude process gets only the volatile sections that changed; a new process, a compacted conversation and a
// turn without the section list get the whole volatile half, as before.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SendTurnInput } from "../contracts.ts";
import { useClaudeTurns } from "../testing/claude-driver-turns.ts";

type Section = { id: string; label: string; text: string };
const STABLE = "You are Testy.";
const availability = (who: string): Section => ({ id: "availability", label: "Team availability", text: `\n\nAvailability: ${who}` });
const mentions: Section = { id: "mentions", label: "Mentions", text: "\n\nTagged: @Testy" };
const memory: Section = { id: "memory", label: "Memory", text: "\n\nMemory: likes tea" };

const halves = (sections: Section[]): Pick<SendTurnInput, "system" | "systemStable" | "systemVolatile" | "systemVolatileSections"> => {
  const volatile = sections.map((section) => section.text).join("");
  return { system: STABLE + volatile, systemStable: STABLE, systemVolatile: volatile, systemVolatileSections: sections };
};

describe("Claude volatile sections", () => {
  const fx = useClaudeTurns();
  const prompts = () => readFileSync(join(fx.scratch, "prompts.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line).message.content as string);
  const send = async (threadId: string, text: string, extra: Partial<SendTurnInput>) => {
    fx.recorder.events.length = 0;
    await fx.instance.adapter.sendTurn({ threadId, text, ...extra });
    await fx.recorder.until((event) => event.type === "turn.completed");
  };

  it("sends a warm process only the changed sections, the mentions of a tagged turn, and a withdrawn section's notice", async () => {
    await fx.create();
    process.env.FAKE_CLAUDE_PROMPTS = join(fx.scratch, "prompts.jsonl");
    process.env.FAKE_CLAUDE_DUMP = join(fx.scratch, "dump.json");
    await send("t-warm", "one", halves([availability("Ada is free"), mentions, memory]));
    const launched = JSON.parse(readFileSync(join(fx.scratch, "dump.json"), "utf8"));
    await send("t-warm", "two", halves([availability("Ada is busy"), mentions, memory]));
    await send("t-warm", "three", halves([availability("Ada is busy"), mentions, memory]));
    await send("t-warm", "four", { ...halves([availability("Ada is busy"), mentions, memory]), mentionTurn: true });
    await send("t-warm", "five", halves([availability("Ada is busy"), mentions]));
    const sent = prompts();
    expect(sent).toHaveLength(5);
    expect(JSON.parse(readFileSync(join(fx.scratch, "dump.json"), "utf8")).pid).toBe(launched.pid);
    expect(launched.systemPromptFile).toBe(STABLE);

    // A new process: the whole volatile half in its first message.
    for (const part of ["Ada is free", "Tagged: @Testy", "likes tea"]) expect(sent[0]).toContain(part);
    // Only availability changed.
    expect(sent[1]).toMatch(/^<system-reminder>\n/);
    expect(sent[1]).toContain("Team availability");
    expect(sent[1]).toContain("Ada is busy");
    expect(sent[1]).toContain("replaces");
    expect(sent[1]).not.toContain("Tagged: @Testy");
    expect(sent[1]).not.toContain("likes tea");
    expect(sent[1].endsWith("two")).toBe(true);
    // Nothing changed: no reminder.
    expect(sent[2]).toBe("three");
    // A tagged turn: the mentions alone.
    expect(sent[3]).toContain("Tagged: @Testy");
    expect(sent[3]).not.toContain("Ada is busy");
    expect(sent[3]).not.toContain("likes tea");
    // Memory taken out: its notice, nothing else.
    expect(sent[4]).toMatch(/no longer[^\n]*Memory/i);
    expect(sent[4]).not.toContain("Ada is busy");
    expect(sent[4]).not.toContain("Tagged: @Testy");
    expect(sent[4].endsWith("five")).toBe(true);
  });

  it("sends the whole volatile half on a turn without the section list", async () => {
    await fx.create();
    process.env.FAKE_CLAUDE_PROMPTS = join(fx.scratch, "prompts.jsonl");
    await send("t-bare", "one", halves([availability("Ada is free"), mentions, memory]));
    const { systemVolatileSections: _sections, ...whole } = halves([availability("Ada is busy"), mentions, memory]);
    await send("t-bare", "two", whole);
    const sent = prompts();
    for (const part of ["Ada is busy", "Tagged: @Testy", "likes tea"]) expect(sent[1]).toContain(part);
  });

  it("sends the whole volatile half again after a compaction, with the same system prompt", async () => {
    await fx.create();
    process.env.FAKE_CLAUDE_PROMPTS = join(fx.scratch, "prompts.jsonl");
    process.env.FAKE_CLAUDE_DUMP = join(fx.scratch, "dump.json");
    process.env.FAKE_CLAUDE_COMPACT = "1";
    try {
      await send("t-compact", "one", halves([availability("Ada is free"), mentions, memory]));
      // The second turn compacts before it answers.
      await send("t-compact", "two", halves([availability("Ada is free"), mentions, memory]));
      await send("t-compact", "three", halves([availability("Ada is busy"), mentions, memory]));
    } finally {
      delete process.env.FAKE_CLAUDE_COMPACT;
    }
    const sent = prompts();
    expect(sent[1]).toBe("two");
    for (const part of ["Ada is busy", "Tagged: @Testy", "likes tea"]) expect(sent[2]).toContain(part);
    expect(JSON.parse(readFileSync(join(fx.scratch, "dump.json"), "utf8")).systemPromptFile).toBe(STABLE);
  });

  it("sends a new process the whole volatile half, with the same system prompt", async () => {
    await fx.create();
    process.env.FAKE_CLAUDE_PROMPTS = join(fx.scratch, "prompts.jsonl");
    process.env.FAKE_CLAUDE_DUMP = join(fx.scratch, "dump.json");
    process.env.FAKE_CLAUDE_EXIT_AFTER_TURN = "1";
    try {
      await send("t-new", "one", halves([availability("Ada is free"), mentions, memory]));
      const first = JSON.parse(readFileSync(join(fx.scratch, "dump.json"), "utf8"));
      const announced = (fx.recorder.events.find((event) => event.type === "session.started") as { sessionId: string }).sessionId;
      await send("t-new", "two", { ...halves([availability("Ada is busy"), mentions, memory]), resumeCursor: announced });
      const second = JSON.parse(readFileSync(join(fx.scratch, "dump.json"), "utf8"));
      expect(second.pid).not.toBe(first.pid);
      expect(second.systemPromptFile).toBe(first.systemPromptFile);
    } finally {
      delete process.env.FAKE_CLAUDE_EXIT_AFTER_TURN;
    }
    const sent = prompts();
    for (const part of ["Ada is busy", "Tagged: @Testy", "likes tea"]) expect(sent[1]).toContain(part);
  });
});
