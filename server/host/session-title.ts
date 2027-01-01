// The title of a conversation that something from outside opened. Privacy: a title is kept outside the conversation's own
// file, so nothing that came from outside may be in it: whoever calls gives a name of the configuration.
/** A title is cut at 80 characters (task-record.ts), and what follows the name tells one conversation from another. */
const NAME_MAX = 54;
const two = (value: number) => String(value).padStart(2, "0");
const serverHour = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;

/** In this zone; in the server's with none, or with one the runtime does not know. */
function hour(at: Date, timeZone: string | undefined): string {
  if (!timeZone) return serverHour(at);
  try {
    const read = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
    const part = (type: Intl.DateTimeFormatPartTypes) => read.find((one) => one.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
  } catch {
    return serverHour(at);
  }
}

/** Those opened in the same minute are numbered, so no two of the bot's conversations read alike. `timeZone`: of whoever
 * answers for what opened it. */
export function sessionTitle(name: string, at: number, titles: Iterable<string>, timeZone?: string): string {
  const base = `${name.slice(0, NAME_MAX).trim()} · ${hour(new Date(at), timeZone)}`, taken = new Set(titles);
  let title = base;
  for (let number = 2; taken.has(title); number += 1) title = `${base} · ${number}`;
  return title;
}
