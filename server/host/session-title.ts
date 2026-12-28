// The title of a conversation that something from outside opened. Privacy: a title is kept outside the conversation's own
// file, so nothing that came from outside may be in it: whoever calls gives a name of the configuration.
/** A title is cut at 80 characters (task-record.ts), and what follows the name tells one conversation from another. */
const NAME_MAX = 54;
const two = (value: number) => String(value).padStart(2, "0");
const hour = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;

/** Those opened in the same minute are numbered, so no two of the bot's conversations read alike. */
export function sessionTitle(name: string, at: number, titles: Iterable<string>): string {
  const base = `${name.slice(0, NAME_MAX).trim()} · ${hour(new Date(at))}`, taken = new Set(titles);
  let title = base;
  for (let number = 2; taken.has(title); number += 1) title = `${base} · ${number}`;
  return title;
}
