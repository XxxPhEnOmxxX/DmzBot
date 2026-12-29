// The server's end of the thread that runs the WhatsApp library. The thread has neither the database nor its key: it asks
// here for each part of the session, and goes on only once it is told a step is on disk.
// Security invariant: what WhatsApp sends is read in the thread alone, and an error or a line of its log comes out as a
// level and a code, never as text: the library has put keys in both.
import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";

import type { DriverContext, SessionEntry } from "../driver.ts";
import { onDay } from "./whatsapp-qr-news.ts";
import type { Arrived } from "./whatsapp-qr-unopened.ts";

/** What the thread asks; `ask` is answered under the same `id`. A commit carries whole values, never what changed in them. */
export type LineAsks =
  | { id: number; ask: "read"; names: string[] }
  | { id: number; ask: "names"; kind: string }
  | { id: number; ask: "commit"; write: { name: string; value: Uint8Array; of?: { conversation: string; at: number }; until?: number }[]; remove: string[]; opened?: (Omit<Arrived, "value"> & { value: Uint8Array })[] };
export type LineSays =
  | { say: "log"; level: LogLevel; code: string | null }
  /** Whose session it is. Of an account just paired, it comes before the session is written, and the phone is told after. */
  | { say: "account"; lid: string; phone: string }
  /** Security: `value` opens the account to whoever reads it. */
  | { say: "pairing"; show: "qr" | "code"; value: string; until: number }
  /** WhatsApp gave no code for that phone; the QR code goes on. */
  | { say: "pairing"; show: "refused" }
  | { say: "connection"; is: "open" }
  /** A message came and does not open; `value` is what is known of it, as in the journal. */
  | { say: "unopened"; conversation: string; value: { key: Record<string, unknown>; at: number; name?: string } }
  /** Something was written in this group, and let go. */
  | { say: "group"; id: string }
  /** Every code went by and none was used. */
  | { say: "connection"; is: "unpaired" }
  | { say: "connection"; is: "closed"; status: number | null }
  /** The last thing said by a thread that ends itself. */
  | { say: "over"; why: LineOver };
export type LineAnswer = { id: number; values: [string, Uint8Array][] } | { id: number; names: string[] } | { id: number; done: true };
export type LineOrder = { do: "close" } | { do: "code"; phone: string };
export type LogLevel = "warn" | "error";
/** `closed`: it was asked to. Whatever else it is, the session is as good as it was. */
export type LineOver = "closed" | "commit" | "late" | "unkept" | "crashed";

export interface LinkOptions {
  session: DriverContext["session"];
  /** What to write of a message the thread opened, in the same commit as the key it spends. */
  journal: { entry(arrived: Arrived): { write: SessionEntry; remove?: readonly string[]; kept(): void } };
  said(what: Exclude<LineSays, { say: "over" }>): void;
  /** Pairs by a code typed on this phone, digits alone, in place of the QR code. */
  phone?: string;
  /** Only the tests pass another thread. */
  thread?: { file: URL; data: unknown };
}

const CLOSE_MS = 5000;
/** The library in one thread takes about a tenth of this. */
const MEMORY_MB = 256;

function threadFile(): URL {
  const source = new URL("./whatsapp-qr.worker.ts", import.meta.url);
  return existsSync(source) ? source : new URL("./whatsapp-qr.worker.js", import.meta.url);
}

export function openLink({ session, journal, said, phone, thread }: LinkOptions) {
  const worker = new Worker(thread?.file ?? threadFile(), {
    // Security: the variables of the server hold secrets, and its flags may load code; the thread gets neither.
    workerData: thread?.data, execArgv: [], env: {},
    // Read and dropped: nothing the library prints is worth its risk.
    stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
  });
  worker.stdout.resume();
  worker.stderr.resume();
  // Before any answer, so the thread has it when it opens.
  if (phone) worker.postMessage({ do: "code", phone } satisfies LineOrder);
  let over: LineOver | null = null, closing = false;
  let end: (why: LineOver) => void;
  const ended = new Promise<LineOver>((done) => { end = done; });

  /** From here on nothing it asked is done, even what was on its way. */
  function stop(why: LineOver): void {
    if (over) return;
    over = why;
    void worker.terminate();
  }
  function handle(asked: LineAsks): void {
    const answer = (value: LineAnswer) => worker.postMessage(value);
    if (asked.ask === "read") return answer({ id: asked.id, values: [...session.read(asked.names)] });
    if (asked.ask === "names") return answer({ id: asked.id, names: session.names(asked.kind) });
    const entries = (asked.opened ?? []).map((one) => journal.entry({ ...one, value: Buffer.from(one.value) }));
    session.commit({ write: [...asked.write.map(({ of, ...one }) => ({ ...one, value: Buffer.from(one.value), ...(of ? { conversation: onDay(of.conversation, of.at) } : {}) })), ...entries.map(({ write }) => write)], remove: [...asked.remove, ...entries.flatMap(({ remove }) => remove ?? [])] });
    answer({ id: asked.id, done: true });
    for (const { kept } of entries) kept();
  }

  worker.on("message", (message: LineAsks | LineSays) => {
    if (over) return;
    if ("say" in message) {
      if (message.say === "over") stop(message.why); else said(message);
      return;
    }
    // Not answered with an error: the library would ask whoever wrote to send the message again, and let go of this one.
    try { handle(message); } catch { stop("commit"); }
  });
  worker.on("error", () => stop("crashed"));
  // Only now is it surely doing nothing more, and another may take the session.
  worker.on("exit", () => { over ??= closing ? "closed" : "crashed"; end(over); });

  return {
    /** Resolves once the thread is no more. */
    ended,
    async close(): Promise<void> {
      closing = true;
      if (!over) worker.postMessage({ do: "close" } satisfies LineOrder);
      const late = setTimeout(() => stop("closed"), CLOSE_MS);
      await ended;
      clearTimeout(late);
    },
    /** At once, whatever it is doing. */
    kill(): Promise<LineOver> { stop("closed"); return ended; },
  };
}
export type Link = ReturnType<typeof openLink>;
