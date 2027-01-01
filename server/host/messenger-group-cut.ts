// What a member deleted after the bot read it leaves the row of the line it went in (spec 2026-12-27-96, section 5).
// Security invariant: no words of a member open or close a block (messenger-words.ts, `defuse`), and the heading of a
// block is the server's, so the block cut is the one the server wrote for that message.
const DATA = "[UNTRUSTED GROUP MESSAGE]", END = "[/UNTRUSTED GROUP MESSAGE]";

/** The row with the words of one block replaced by `marker`; null where there is nothing to change. `position`: the
 * number in "Message n of m". `quoted`: the block of what that message answers, and not its own. */
export function cutBlock(text: string, position: number, quoted: boolean, marker: string): string | null {
  const heading = [...text.matchAll(new RegExp(`^Message ${position} of \\d+, .+, member \\d+, (?:linked|from outside):\\n(?=\\[UNTRUSTED GROUP MESSAGE\\]$)`, "gm"))].at(-1);
  if (!heading) return null;
  let from = heading.index + heading[0].length;
  if (quoted) {
    const own = text.indexOf(`\n${END}`, from), next = `\n\nIt answers this, `;
    if (own < 0 || !text.startsWith(next, own + END.length + 1)) return null;
    from = text.indexOf(`${DATA}\n`, own + END.length + 1);
    if (from < 0) return null;
  }
  const start = from + DATA.length + 1, end = text.indexOf(`\n${END}`, start);
  if (end < 0 || text.slice(start, end) === marker) return null;
  return `${text.slice(0, start)}${marker}${text.slice(end)}`;
}
