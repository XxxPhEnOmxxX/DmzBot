// The messages of WhatsApp that came and did not open. Whoever wrote is asked for them again, by the library; when they do
// not come in time, the sender is told that it was not read. What is told has an id of its own, so that the true one,
// should it come later, is not taken for the same.
import type { DriverContext, SessionEntry } from "../driver.ts";
import type { Journal, JournalEntry } from "./whatsapp-qr-journal.ts";
import { onDay } from "./whatsapp-qr-news.ts";

const KIND = "unopened", DAY = 86_400_000;
export const UNOPENED_MS = 2 * 60_000;
/** The library asks the phone of the account for nothing older. */
const KEPT_MS = 14 * DAY;

/** What the thread opened. `phone`: it came by the phone of the account, which says less of who wrote it. */
export interface Arrived extends JournalEntry { id: string; at: number; phone?: boolean }
interface Kept { due: number | null; conversation: string; said: Record<string, unknown> & { key: Record<string, unknown>; at: number } }

export function createUnopened({ session, journal, waitMs = UNOPENED_MS }: { session: DriverContext["session"]; journal: Pick<Journal, "entry">; waitMs?: number }) {
  const timers = new Map<string, NodeJS.Timeout>();
  let closed = false;
  /** Without the day: sent again, a message may be of the next. */
  const nameOf = (conversation: string, id: string) => `${KIND}/${conversation}/${id}`;
  const read = (name: string): Kept | null => { const value = session.read([name]).get(name); return value ? JSON.parse(value.toString()) as Kept : null; };
  const kept = (name: string, value: Kept): SessionEntry => ({ name, value: Buffer.from(JSON.stringify(value)), conversation: value.conversation, until: Date.now() + KEPT_MS });

  function tell(name: string): void {
    timers.delete(name);
    if (closed) return;
    try {
      const one = read(name);
      if (one?.due == null) return;
      const { conversation, said } = one, entry = journal.entry({ conversation, value: Buffer.from(JSON.stringify({ ...said, key: { ...said.key, id: `unopened/${String(said.key.id)}` }, unopened: true })) });
      session.commit({ write: [...(entry.write ? [entry.write] : []), kept(name, { ...one, due: null })] });
      entry.kept();
    } catch { wait(name, waitMs); }
  }
  function wait(name: string, ms: number): void {
    clearTimeout(timers.get(name));
    timers.set(name, setTimeout(tell, Math.max(0, ms), name).unref());
  }

  return {
    /** Takes up what an earlier opening left. */
    resume(): void {
      for (const name of session.names(KIND)) { const due = read(name)?.due; if (due != null) wait(name, due - Date.now()); }
    },
    /** It did not open. Said again of the same message, its time goes on. */
    add(conversation: string, said: Kept["said"]): void {
      const name = nameOf(conversation, String(said.key.id));
      if (closed || read(name)) return;
      session.commit({ write: [kept(name, { due: Date.now() + waitMs, conversation: onDay(conversation, said.at), said })] });
      wait(name, waitMs);
    },
    /** What to write of a message that opened, with what is no longer waited for. */
    entry({ id, at, conversation, value, phone }: Arrived): { write: SessionEntry | undefined; remove: string[]; kept(): void } {
      const name = phone ? session.names(KIND).find((one) => one.endsWith(`/${id}`)) : nameOf(conversation, id), one = name === undefined ? null : read(name);
      const given = phone && one ? { conversation: one.conversation, value: Buffer.from(JSON.stringify({ ...JSON.parse(value.toString()) as object, ...one.said })) } : { conversation: onDay(conversation, at), value };
      const entry = journal.entry(given);
      return { write: entry.write, remove: one ? [name!] : [], kept() { if (name !== undefined) { clearTimeout(timers.get(name)); timers.delete(name); } entry.kept(); } };
    },
    close(): void {
      closed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}
