// The server's end of the thread that runs the WhatsApp library. The thread has neither the database nor its key: it asks
// here for each part of the session, and goes on only once it is told a step is on disk.
// Security invariant: what WhatsApp sends is read in the thread alone, and an error or a line of its log comes out as a
// level and a code, never as text: the library has put keys in both.
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

import { resolveProxy } from "../../proxy-paths.ts";
import type { DriverContext, MediaKind, SessionEntry } from "../driver.ts";
import { onDay, type Entry, type FileRef } from "./whatsapp-qr-news.ts";
import type { CapStatus } from "./whatsapp-qr-pace.ts";
import type { Sending } from "./whatsapp-qr-send.ts";
import type { Arrived } from "./whatsapp-qr-unopened.ts";

/** What the thread asks; `ask` is answered under the same `id`. A commit carries whole values, never what changed in them. */
export type LineAsks =
  | { id: number; ask: "read"; names: string[] }
  | { id: number; ask: "names"; kind: string }
  /** What is about to leave as `sent`, to be kept before it does. */
  | { id: number; ask: "keep"; sent: string; value: Uint8Array }
  /** What left as `sent`, for a device of who has these addresses. */
  | { id: number; ask: "copy"; sent: string; who: string[] }
  | { id: number; ask: "commit"; write: { name: string; value: Uint8Array; of?: { conversation: string; at: number }; until?: number }[]; remove: string[]; opened?: (Omit<Arrived, "value"> & { value: Uint8Array })[] };
/** A file that goes out. `seconds`: how long a voice note lasts. */
export interface LineFile { kind: MediaKind; name: string; mime: string; seconds?: number }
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
  /** Something was written in this group. */
  | { say: "group"; id: string }
  /** The account came into a group, or is out of it, or what it may do there changed. `by`: who did it, by their address. */
  | { say: "room"; id: string; what: "joined" | "left" | "state"; by?: string; name?: string; writes?: boolean }
  /** Others than the account came into the group. */
  | { say: "entered"; id: string; entries: Entry[] }
  /** The answer to the order of the same `ask`. */
  | { say: "asked"; ask: number; value: boolean | { id: string; name: string }[] | null }
  /** How the message of that id went. `gone`: nobody at WhatsApp has the address. `failed`: it did not leave. `unknown`: it
   * may have. `token`: WhatsApp wanted a proof of the conversation, which the library has asked for since. `locked` and
   * `capped`: the account is under a limit, told of just before. */
  | { say: "sent"; id: string; how: "sent" | "gone" | "refused" | "failed" | "unknown" | "token" | "locked" | "capped" }
  /** WhatsApp lets the account start nothing until then, or how its quota stands. `until` null: it does not say. */
  | { say: "limits"; lock?: { until: number | null }; cap?: CapStatus }
  /** The next bytes of a file that comes. Nothing more of it is read until `more`. */
  | { say: "part"; file: number; part: Uint8Array }
  /** How a file that comes ended. `larger`: than its message says. `gone`: asked for again, it would not come either. */
  | { say: "file"; file: number; how: "whole" | "larger" | "gone" | "failed" }
  /** The next bytes of the file that goes as `id`. */
  | { say: "want"; id: string }
  /** Every code went by and none was used. */
  | { say: "connection"; is: "unpaired" }
  | { say: "connection"; is: "closed"; status: number | null }
  /** The last thing said by a thread that ends itself. */
  /** The account has this device no more. */
  | { say: "left" }
  | { say: "over"; why: LineOver };
export type LineAnswer = { id: number; values: [string, Uint8Array][] } | { id: number; names: string[] } | { id: number; copy: Uint8Array | null } | { id: number; done: true };
export type LineOrder =
  /** `leave`: the one thing it does is take itself off the devices of the account. Said before anything else. */
  | { do: "close" } | { do: "leave" } | { do: "code"; phone: string }
  | { do: "send"; id: string; to: string; text: string; file?: LineFile }
  /** What `want` asked for: null at the end of the file, undefined when it cannot be read. */
  | { do: "part"; id: string; part: Uint8Array | null | undefined }
  | { do: "fetch"; file: number; ref: FileRef } | { do: "more"; file: number } | { do: "drop"; file: number }
  | { do: "typing"; to: string } | { do: "read"; to: string; ids: string[] }
  | { do: "leave-group"; ask: number; id: string } | { do: "groups"; ask: number }
  /** Who has that phone, digits alone: one with its hidden id in `id`, none, or null when it could not be asked. */
  | { do: "find"; ask: number; phone: string }
  /** Asks WhatsApp how the account stands, which `limits` tells. */
  | { do: "limits" };
export type LogLevel = "warn" | "error";
/** `closed`: it was asked to. Whatever else it is, the session is as good as it was. */
export type LineOver = "closed" | "commit" | "late" | "unkept" | "crashed";

export interface LinkOptions {
  session: DriverContext["session"];
  /** What to write of a message the thread opened, in the same commit as the key it spends. */
  journal: { entry(arrived: Arrived): { write: SessionEntry | undefined; remove?: readonly string[]; kept(): void } };
  sending: Pick<Sending, "keep" | "copy">;
  said(what: Exclude<LineSays, { say: "over" }>): void;
  /** Pairs by a code typed on this phone, digits alone, in place of the QR code. */
  phone?: string;
  /** It opens only to take itself off the devices of the account. */
  leave?: true;
  /** Only the tests pass another thread. */
  thread?: { file: URL; data: unknown };
}

const CLOSE_MS = 5000;
/** The library in one thread takes about a tenth of this. */
const MEMORY_MB = 256;

export const lineFile = (): URL => pathToFileURL(resolveProxy("messengers/drivers/whatsapp-qr.worker"));

export function openLink({ session, journal, sending, said, phone, leave, thread }: LinkOptions) {
  // A file waits here, under its cipher, while it goes out; whatever ends the thread, nothing of it stays.
  const folder = join(tmpdir(), `dmzbot-whatsapp-${randomUUID()}`);
  let made = false;
  const worker = new Worker(thread?.file ?? lineFile(), {
    // Security: the variables of the server hold secrets, and its flags may load code; the thread gets neither.
    workerData: thread?.data, execArgv: [], env: { TMPDIR: folder },
    // Read and dropped: nothing the library prints is worth its risk.
    stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
  });
  worker.stdout.resume();
  worker.stderr.resume();
  // Before any answer, so the thread has it when it opens.
  if (phone) worker.postMessage({ do: "code", phone } satisfies LineOrder);
  if (leave) worker.postMessage({ do: "leave" } satisfies LineOrder);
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
    if (asked.ask === "copy") return answer({ id: asked.id, copy: sending.copy(asked.sent, asked.who) });
    if (asked.ask === "keep") {
      sending.keep(asked.sent, Buffer.from(asked.value));
      return answer({ id: asked.id, done: true });
    }
    const entries = (asked.opened ?? []).map((one) => journal.entry({ ...one, value: Buffer.from(one.value) }));
    session.commit({ write: [...asked.write.map(({ of, ...one }) => ({ ...one, value: Buffer.from(one.value), ...(of ? { conversation: onDay(of.conversation, of.at) } : {}) })), ...entries.flatMap(({ write }) => write ?? [])], remove: [...asked.remove, ...entries.flatMap(({ remove }) => remove ?? [])] });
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
  worker.on("exit", () => { rmSync(folder, { recursive: true, force: true }); over ??= closing ? "closed" : "crashed"; end(over); });

  return {
    /** Resolves once the thread is no more. */
    ended,
    order(one: LineOrder): void {
      if (over) return;
      if (one.do === "send" && one.file && !made) {
        mkdirSync(folder, { mode: 0o700 });
        made = true;
      }
      worker.postMessage(one);
    },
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
