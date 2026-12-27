// The review of what a bot did in a line of work (ADR 0034, item 8): what it is told instead of a conversation, and what of
// its answer may leave the line. Its steps come from procedure.ts, and the guard over its answer from key-guard.ts.
import type { LessonSignal, ReviewChange, ReviewRefusal } from "../skill-review.ts";

/** What a review of a line of work gets instead of its conversation (host/line-review.ts). */
export interface LineProcedure {
  steps: string;
  instructions: string;
  /** Whether a text repeats what is the line's alone. `known`: what the skill said before. */
  repeats(text: string, known: string): boolean;
}
const LINE_VALUE = "it repeats something that belongs to this line of work alone";

/** Nobody's correction is known to a review that hears nobody. */
export const LINE_SIGNALS: readonly LessonSignal[] = ["technique", "outdated"];

/** What replaces the lessons of a conversation where only what the bot did is known. */
export const lineReviewRules = (botName: string): string[] => [
  `${botName} worked alone on one item of a process. Below are its own instructions and the steps it took: each tool, its action, whether it worked and the code of its error. What anybody said, what the tools were given and what they answered are left out on purpose.`,
  "",
  `Decide whether the steps show a way of working that ${botName} would use again on ANY other item, and write only that. Changing nothing is a good answer, and the usual one.`,
  "- Write only procedure: which tools, in which order, what to do after which error. Never state a person's wish or preference, or a rule somebody would have given: you did not see one.",
  "- Never guess what was left out. Where a value goes, name its kind, such as <the item's id>. No name of a person, company or item, no address, phone, link or long number.",
  "- One skill per kind of work, each a SKILL.md of always-on rules for it. Its name says the kind of work. Prefer to update a learned skill named in the steps, then another learned one for the same work, and create one only when nothing covers it.",
  "",
  'Signals that call for a change. Name the one behind each change as its "signal":',
  '- "technique": tries that failed were followed by a way that worked, or a long run of steps has a clear order worth keeping.',
  '- "outdated": a skill named in the steps was read, and what worked after it differs from what it says.',
];

/** What of a line's review may leave it. A refused name is said only when the bot already had that skill. */
export function lineChanges(parsed: { changes: ReviewChange[]; refused?: ReviewRefusal[] }, line: LineProcedure, bodyOf: (name: string) => string | null | undefined): { changes: ReviewChange[]; note: string; refused?: ReviewRefusal[] } {
  const shown = (name: string) => (bodyOf(name) === undefined ? "a new skill" : name);
  const refused = (parsed.refused ?? []).map(({ name, reason }) => ({ name: shown(name), reason }));
  const changes = parsed.changes.filter((change) => {
    if (!line.repeats(`${change.name}\n${change.skillMd}\n${change.gist}`, bodyOf(change.name) ?? "")) return true;
    refused.push({ name: shown(change.name), reason: LINE_VALUE });
    return false;
  });
  return { changes, note: "", ...(refused.length ? { refused } : {}) };
}
