// What a usage row records about a turn beyond its tokens: sizes, digests and names, never prompt or message text.
import { createHash } from "node:crypto";
import type { TurnTiming } from "./perf/turn-record.ts";
import type { UsageRow } from "./usage-ledger.ts";

export type TurnMeasure = Pick<UsageRow, "promptBytes" | "sections" | "effort" | "start" | "skills">;

type BuiltPrompt = { sections: ReadonlyArray<{ id: string; text: string }>; stable: string; volatile: string };

const digest8 = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 8);
/** A skill body opens with this tag (skill-library.ts renderSkillInstructions). */
const SKILL_TAG = /(?:^|<\/dmzbot-skill>)\s*<dmzbot-skill id="([^"]+)" version=/g;

function promptMeasure(prompt: BuiltPrompt, effort: string | undefined): TurnMeasure {
  const texts = new Map<string, string>();
  for (const { id, text } of prompt.sections) texts.set(id, (texts.get(id) ?? "") + text);
  const skills = [...(texts.get("skill-instructions") ?? "").matchAll(SKILL_TAG)].map((match) => match[1]!);
  return {
    promptBytes: { stable: Buffer.byteLength(prompt.stable), volatile: Buffer.byteLength(prompt.volatile) },
    sections: Object.fromEntries([...texts].map(([id, text]) => [id, [Buffer.byteLength(text), digest8(text)]])),
    ...(effort ? { effort } : {}),
    ...(skills.length ? { skills } : {}),
  };
}

/** The timing recorder keeps only its latest turns, so the row copies how this one started. */
function startOf(timing: TurnTiming | undefined): TurnMeasure["start"] {
  const { how, firstToken, sendToFirstToken } = timing?.start ?? {};
  const start = {
    ...(how ? { how } : {}),
    ...(firstToken !== undefined ? { firstTokenMs: firstToken } : {}),
    ...(sendToFirstToken !== undefined ? { sendToFirstTokenMs: sendToFirstToken } : {}),
  };
  return Object.keys(start).length ? start : undefined;
}

/** Holds what each thread's dispatched turn was sent until that turn is booked. */
export function createTurnMeasures(timings: (threadId: string) => readonly TurnTiming[]) {
  const sent = new Map<string, TurnMeasure>();
  return {
    note(threadId: string, prompt: BuiltPrompt, effort?: string): void {
      sent.set(threadId, promptMeasure(prompt, effort));
    },
    take(threadId: string, turnId: string | undefined): TurnMeasure {
      const measure = sent.get(threadId) ?? {};
      sent.delete(threadId);
      const start = turnId ? startOf(timings(threadId).findLast((timing) => timing.turnId === turnId)) : undefined;
      return { ...measure, ...(start ? { start } : {}) };
    },
  };
}
