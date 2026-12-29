// The files of WhatsApp, on the server's side of the thread: each part goes to who takes the file, or comes from who has
// it, before the next is asked for. whatsapp-qr-media.ts is the other side.
import { oggOpusSeconds } from "../../tts/ogg-opus.ts";
import { MediaTooLargeError, type MediaSink, type MessengerConnection, type OutMedia } from "../driver.ts";
import type { LineFile, LineOrder, LineSays } from "./whatsapp-qr-link.ts";
import type { FileRef } from "./whatsapp-qr-news.ts";

/** That asking for the file again would change nothing. */
const GONE = 410;

export function createIncomingFiles(order: (one: LineOrder) => void) {
  const open = new Map<number, { to: MediaSink; most: number; done(): void; fail(error: Error): void }>();
  let ids = 0, closed = false;

  return {
    media: (async (ref, to) => {
      if (closed) throw new Error("This connection is over.");
      const file = ++ids, from = JSON.parse(ref) as FileRef;
      try {
        await new Promise<void>((done, fail) => {
          open.set(file, { to, most: from.fileLength ?? 0, done, fail });
          order({ do: "fetch", file, ref: from });
        });
      } finally { open.delete(file); }
    }) satisfies MessengerConnection["media"],

    said(what: Extract<LineSays, { say: "part" | "file" }>): void {
      const one = open.get(what.file);
      if (!one) return;
      if (what.say === "part") {
        void one.to.write(what.part).then(() => { if (open.has(what.file)) order({ do: "more", file: what.file }); }, (error: Error) => {
          order({ do: "drop", file: what.file });
          one.fail(error);
        });
      } else if (what.how === "whole") one.done();
      else if (what.how === "larger") one.fail(new MediaTooLargeError(one.most));
      else one.fail(Object.assign(new Error("The file did not come from WhatsApp."), what.how === "gone" ? { status: GONE } : {}));
    },

    close(): void {
      closed = true;
      for (const { fail } of open.values()) fail(new Error("This connection is over."));
    },
  };
}

/** What the thread asks of a file that goes out. A voice note is read at once, for its length: it is small, and the core
 * has it whole. */
export async function outgoingFile(media: OutMedia): Promise<{ file: LineFile; next(): Promise<Uint8Array | null | undefined>; close(): void }> {
  const { kind, name, mime } = media;
  let parts = media.read()[Symbol.asyncIterator](), seconds: number | undefined;
  if (kind === "voice") {
    const all: Uint8Array[] = [];
    for await (const part of media.read()) all.push(part);
    const whole = Buffer.concat(all), length = oggOpusSeconds(whole);
    if (length !== undefined) seconds = Math.max(1, Math.round(length));
    parts = (async function* () { yield whole; })();
  }
  return {
    file: { kind, name, mime, ...(seconds === undefined ? {} : { seconds }) },
    /** Null at its end; undefined when it cannot be read. */
    async next() {
      try { const { value, done } = await parts.next(); return done ? null : value as Uint8Array; }
      catch { return undefined; }
    },
    close(): void { void Promise.resolve(parts.return?.()).catch(() => {}); },
  };
}
export type OutgoingFile = Awaited<ReturnType<typeof outgoingFile>>;
