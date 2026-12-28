// The server's end of the thread that runs the WhatsApp library. The thread has neither the database nor its key: it asks
// here for each part of the session, and goes on only once it is told a step is on disk.
// Security invariant: what WhatsApp sends is read in the thread alone, and an error or a line of its log comes out as a
// level and a code, never as text: the library has put keys in both.
import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";

import type { DriverContext } from "../driver.ts";
import type { Journal } from "./whatsapp-qr-journal.ts";

/** What the thread asks; `ask` is answered under the same `id`. A commit carries whole values, never what changed in them. */
export type LineAsks =
  | { id: number; ask: "read"; names: string[] }
  | { id: number; ask: "names"; kind: string }
  | { id: number; ask: "commit"; write: { name: string; value: Uint8Array }[]; remove: string[]; opened?: { conversation: string; value: Uint8Array } };
export type LineSays =
  | { say: "log"; level: LogLevel; code: string | null }
  | { say: "connection"; is: "open" }
  | { say: "connection"; is: "closed"; status: number | null }
  /** The last thing said by a thread that ends itself. */
  | { say: "over"; why: LineOver };
export type LineAnswer = { id: number; values: [string, Uint8Array][] } | { id: number; names: string[] } | { id: number; done: true };
export type LineOrder = { do: "close" };
export type LogLevel = "warn" | "error";
/** `closed`: it was asked to. Whatever else it is, the session is as good as it was. */
export type LineOver = "closed" | "commit" | "late" | "unkept" | "crashed";

export interface LinkOptions {
  session: DriverContext["session"];
  journal: Journal;
  said(what: Exclude<LineSays, { say: "over" }>): void;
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

export function openLink({ session, journal, said, thread }: LinkOptions) {
  const worker = new Worker(thread?.file ?? threadFile(), {
    // Security: the variables of the server hold secrets, and its flags may load code; the thread gets neither.
    workerData: thread?.data, execArgv: [], env: {},
    // Read and dropped: nothing the library prints is worth its risk.
    stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
  });
  worker.stdout.resume();
  worker.stderr.resume();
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
    const entry = asked.opened && journal.entry({ conversation: asked.opened.conversation, value: Buffer.from(asked.opened.value) });
    session.commit({ write: [...asked.write.map(({ name, value }) => ({ name, value: Buffer.from(value) })), ...(entry ? [entry.write] : [])], remove: asked.remove });
    answer({ id: asked.id, done: true });
    entry?.kept();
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
