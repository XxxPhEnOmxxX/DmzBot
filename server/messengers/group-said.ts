// What the server takes from the end of a turn in a group of a messenger (spec 2026-12-27-96, sections 7 and 8).
// Security invariant: the two marks can only say something in the group, within the pace, or keep the bot quiet there.
export const SAY = "[SAY TO THE GROUP]", SAY_END = "[/SAY TO THE GROUP]", SILENCE = "[SILENCE ASKED]";

/** `rest`: the text without the line that asks for quiet, which nobody is meant to read. */
export function readSaid(text: string): { say: string | null; quiet: boolean; rest: string } {
  const from = text.indexOf(SAY), to = from < 0 ? -1 : text.indexOf(SAY_END, from + SAY.length);
  const lines = text.split("\n"), kept = lines.filter((line) => line.trim() !== SILENCE);
  return { say: to < 0 ? null : text.slice(from + SAY.length, to).trim() || null, quiet: kept.length < lines.length, rest: kept.join("\n").trim() };
}
