// What a new session of a line of work is told as it opens: how the sessions before it ended. The line's notes are not
// here, since every turn already loads them (thread-notes.ts).
import type { LineSession, WorkLines } from "./lines.ts";

const SHOWN = 3;
const WORDS = { done: "done", "handed-over": "handed over", failed: "failed", cancelled: "cancelled" } as const;
const when = (at: number) => new Date(at).toISOString().slice(0, 16).replace("T", " ");
const lineText = ({ openedAt, endedAt, outcome }: LineSession) => `- ${when(openedAt)} to ${when(endedAt!)} UTC: ${WORDS[outcome!]}`;

/** Empty in a line's first session. A session that came from another bot is also told how that one ended, and nothing else
 * of that bot's line: its notes stay with whoever handed over. */
export function lineIntro(lines: Pick<WorkLines, "lineOfThread" | "sessionsOf">, thread: string): string {
  const sessionsWith = (one: string) => { const line = lines.lineOfThread(one); return line ? lines.sessionsOf(line.id) : []; };
  const own = sessionsWith(thread), from = own.find((session) => session.thread === thread)?.from;
  const passed = from ? sessionsWith(from).find((session) => session.thread === from && session.outcome) : undefined;
  const ended = own.filter((session) => session.thread !== thread && session.outcome).slice(-SHOWN).reverse();
  return [
    ...(passed ? [`Another bot handed this over to you. Its session:\n${lineText(passed)}`] : []),
    ...(ended.length ? [`Earlier sessions of this line of work, newest first:\n${ended.map(lineText).join("\n")}`] : []),
  ].join("\n\n");
}
