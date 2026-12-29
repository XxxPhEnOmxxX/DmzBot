// What the WhatsApp connection opened and the core does not have yet. The library tells WhatsApp a message is here before
// it hands it over, and its key is spent once it is open, so nobody sends it again: it is kept here with that key.
import type { DriverContext, SessionEntry } from "../driver.ts";

const KIND = "journal", RETRY_MS = 1000, TRIES = 5;

export interface JournalEntry { conversation: string; value: Buffer }

export interface JournalOptions {
  session: DriverContext["session"];
  /** Rejects when the core could not keep it; the same entry is given again. */
  deliver(value: Buffer): Promise<void>;
  /** The core failed to keep an entry `TRIES` times. It stays here. */
  stuck(): void;
  /** Whether an entry of this conversation may be written before the core has it. Absent: every one may. */
  keeps?(conversation: string): boolean;
  now?: () => number;
  /** Resolves early once `signal` is aborted. */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
  if (signal.aborted) return done();
  const timer = setTimeout(end, ms);
  function end() { clearTimeout(timer); signal.removeEventListener("abort", end); done(); }
  signal.addEventListener("abort", end);
});

export function createJournal({ session, deliver, stuck, keeps, now = Date.now, wait = sleep }: JournalOptions) {
  const turns = new Map<string, Promise<void>>(), stop = new AbortController();
  // The names are the order of arrival, so one is never before another that is already there, whatever the clock says.
  const left = session.names(KIND).sort();
  let last = Number(left.at(-1)?.slice(KIND.length + 1) ?? 0);

  async function hand(name: string | null, value: Buffer): Promise<void> {
    for (let tries = 1; !stop.signal.aborted; tries += 1) {
      try {
        await deliver(value);
        // Closed too late to write, it is left for the next opening: the core knows it by its id.
        if (name !== null) session.commit({ remove: [name] });
        return;
      } catch {
        if (tries === TRIES) { stop.abort(); stuck(); return; }
        await wait(RETRY_MS * 2 ** (tries - 1), stop.signal);
      }
    }
  }
  /** One of a conversation at a time, in order; the conversations do not wait for each other. */
  function take(conversation: string, name: string | null, value: Buffer): void {
    const mine = (turns.get(conversation) ?? Promise.resolve()).then(() => hand(name, value)).finally(() => { if (turns.get(conversation) === mine) turns.delete(conversation); });
    turns.set(conversation, mine);
  }

  return {
    /** What to write, in the same `commit` as the key it spends, and what to call once that is on disk. Security: of what
     * may not be kept nothing is written, and it is lost if the server falls before the core has it. */
    entry({ conversation, value }: JournalEntry): { write: SessionEntry | undefined; kept(): void } {
      if (keeps && !keeps(conversation)) return { write: undefined, kept: () => take(conversation, null, value) };
      last = Math.max(last + 1, now() * 1000);
      const name = `${KIND}/${String(last).padStart(17, "0")}`, packed = pack(conversation, value);
      return { write: { name, value: packed, conversation }, kept: () => take(conversation, name, value) };
    },
    /** Hands over what an earlier opening left. */
    async empty(): Promise<void> {
      const found = session.read(left);
      for (const name of left.splice(0)) {
        const packed = found.get(name);
        if (packed) { const { conversation, value } = unpack(packed); take(conversation, name, value); }
      }
      await Promise.all(turns.values());
    },
    /** Waits for what is being handed over; the rest stays for the next opening. */
    async close(): Promise<void> {
      stop.abort();
      await Promise.all(turns.values());
    },
  };
}
export type Journal = ReturnType<typeof createJournal>;

function pack(conversation: string, value: Buffer): Buffer {
  const text = Buffer.from(conversation), size = Buffer.alloc(4);
  size.writeUInt32BE(text.length);
  return Buffer.concat([size, text, value]);
}
function unpack(packed: Buffer): JournalEntry {
  const end = 4 + packed.readUInt32BE(0);
  return { conversation: packed.subarray(4, end).toString(), value: packed.subarray(end) };
}
