// The files of WhatsApp, in the thread: brought from it and opened on the way, or closed and taken there. A file goes
// between the thread and the server one part at a time, each asked for once the last is dealt with, so none is ever whole
// in memory; and what is on disk while it goes out is under its cipher, whose key is not there.
// Security invariant: a file is whole only once its cipher and its digest were checked to the last byte, and nothing said
// of one that failed has its address, its key or whose it is.
import { createHash } from "node:crypto";
import { unlink } from "node:fs/promises";
import type { Agent } from "node:https";
import { Readable } from "node:stream";
import { decryptMediaRetryData, downloadContentFromMessage, encryptedStream, encryptMediaRetryRequest, getStatusCodeForMediaRetry, proto, type WASocket } from "baileys";

import { FIXED_BLOCK_CODE } from "../../safe-fetch.ts";
import type { LineFile, LineOrder, LineSays } from "./whatsapp-qr-link.ts";
import { NOT_WHATSAPP_CODE } from "./whatsapp-qr-net.ts";
import type { FileRef } from "./whatsapp-qr-news.ts";

/** With no byte in this long, a file is not coming now; nor is the answer of the phone. */
const WAIT_MS = 30_000;
/** The messages whose file the phone was asked for, and is not asked again. */
const ASKED = 500;
/** WhatsApp let go of the file, and the phone may still have it. */
const LET_GO = new Set([404, 410]);
/** What the library, or WhatsApp, says of an address or of a file that is no good. */
const NO_GOOD = 400;
const VOICE = "audio/ogg; codecs=opus";

type Ended = Extract<LineSays, { say: "file" }>["how"];
interface Coming { over: AbortController; more(): void; stop(): void }
type Orders = Extract<LineOrder, { do: "fetch" | "more" | "drop" | "part" }>;

/** Why a file did not come, in words that may be said. */
class NotBrought extends Error {
  readonly how: Exclude<Ended, "whole">;
  constructor(how: Exclude<Ended, "whole">) { super(how); this.how = how; }
}

const statusOf = (error: unknown): number | undefined => {
  const status = (error as { output?: { statusCode?: unknown } } | null)?.output?.statusCode;
  return typeof status === "number" ? status : undefined;
};
const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code;

export interface FilesDeps {
  /** The one of now: after a restart it is another, and a file under way goes on. */
  socket(): WASocket;
  say(what: LineSays): void;
  agent: Agent | undefined;
  waitMs?: number | undefined;
}

export function createFiles({ socket: current, say, agent, waitMs = WAIT_MS }: FilesDeps) {
  const coming = new Map<number, Coming>(), going = new Map<string, (part: Uint8Array | null | undefined) => void>();
  const asked = new Map<string, Promise<string | null>>();
  let askedBy: WASocket | null = null;

  /** The answer of the phone may come long after who waits for it gave up, and is good for the next one who asks. */
  function askPhone({ id, chat, fromMe, participant, mediaKey }: FileRef): Promise<string | null> {
    const socket = current();
    // What was asked by one that is no more has no answer coming.
    if (askedBy !== socket) asked.clear();
    askedBy = socket;
    const had = asked.get(id);
    if (had) return had;
    const answer = new Promise<string | null>((done) => {
      const take = (updates: { key: { id?: string | null }; media?: { ciphertext: Uint8Array; iv: Uint8Array }; error?: unknown }[]) => {
        const one = updates.find(({ key }) => key.id === id);
        if (!one) return;
        socket.ev.off("messages.media-update", take);
        let path: string | null = null;
        try {
          const told = one.media && decryptMediaRetryData(one.media, mediaKey, id);
          if (told && getStatusCodeForMediaRetry(told.result ?? 0) === 200) path = told.directPath || null;
        } catch { /* It is not of the file that was asked for. */ }
        done(path);
      };
      socket.ev.on("messages.media-update", take);
    });
    asked.set(id, answer);
    if (asked.size > ASKED) asked.delete(asked.keys().next().value!);
    void socket.sendNode(encryptMediaRetryRequest({ id, remoteJid: chat, fromMe, ...(participant ? { participant } : {}) }, mediaKey, socket.authState.creds.me!.id)).catch(() => { asked.delete(id); });
    return answer;
  }
  async function again(ref: FileRef, signal: AbortSignal): Promise<string> {
    let timer!: NodeJS.Timeout;
    const late = new Promise<never>((_done, fail) => {
      timer = setTimeout(() => fail(new NotBrought("failed")), waitMs);
      signal.addEventListener("abort", () => fail(new NotBrought("failed")), { once: true });
    });
    try {
      const path = await Promise.race([askPhone(ref), late]);
      if (path === null) throw new NotBrought("gone");
      return path;
    } finally { clearTimeout(timer); }
  }

  async function read(file: number, ref: FileRef, one: Coming): Promise<void> {
    const { over } = one, { signal } = over, digest = createHash("sha256");
    let taken = 0, timer = setTimeout(() => over.abort(), waitMs);
    try {
      for await (const part of await downloadContentFromMessage({ ...ref, mediaKey: Buffer.from(ref.mediaKey, "base64") }, ref.type, { ...(agent ? { agent } : {}), options: { signal } }) as AsyncIterable<Buffer>) {
        clearTimeout(timer);
        taken += part.length;
        if (ref.fileLength !== undefined && taken > ref.fileLength) throw new NotBrought("larger");
        digest.update(part);
        await new Promise<void>((done, fail) => {
          one.more = done;
          one.stop = () => fail(new NotBrought("failed"));
          if (signal.aborted) return one.stop();
          // A copy of its own: a view would take along everything under it.
          say({ say: "part", file, part: Uint8Array.from(part) });
        });
        timer = setTimeout(() => over.abort(), waitMs);
      }
    } finally { clearTimeout(timer); }
    if (ref.fileSha256 !== undefined && digest.digest("base64") !== ref.fileSha256) throw new NotBrought("gone");
  }

  async function fetch(file: number, ref: FileRef): Promise<void> {
    const over = new AbortController(), one: Coming = { over, more() {}, stop() {} };
    over.signal.addEventListener("abort", () => one.stop(), { once: true });
    coming.set(file, one);
    let how: Ended = "whole";
    try {
      try { await read(file, ref, one); }
      catch (error) {
        if (!LET_GO.has(statusOf(error) ?? 0)) throw error;
        const { url: _old, ...rest } = ref;
        await read(file, { ...rest, directPath: await again(ref, over.signal) }, one);
      }
    } catch (error) {
      const status = statusOf(error), refused = codeOf(error) === NOT_WHATSAPP_CODE || codeOf(error) === FIXED_BLOCK_CODE;
      how = error instanceof NotBrought ? error.how : refused || status === NO_GOOD || LET_GO.has(status ?? 0) ? "gone" : "failed";
    }
    // Dropped, nobody waits for it.
    if (coming.delete(file)) say({ say: "file", file, how });
  }

  /** What the server reads of the file that goes as `id`. */
  async function* partsOf(id: string): AsyncGenerator<Uint8Array> {
    try {
      for (;;) {
        const part = await new Promise<Uint8Array | null | undefined>((done) => { going.set(id, done); say({ say: "want", id }); });
        if (part === undefined) throw new Error("The file could not be read.");
        if (part === null) return;
        yield part;
      }
    } finally { going.delete(id); }
  }

  /** The message that brings the file, which is at WhatsApp by then. */
  async function put(id: string, { kind, name, mime, seconds }: LineFile, caption: string): Promise<proto.IMessage> {
    const type = kind === "voice" ? "audio" : kind;
    const { encFilePath, mediaKey, fileSha256, fileEncSha256, fileLength, streamingSidecar } = await encryptedStream({ stream: Readable.from(partsOf(id), { highWaterMark: 1 }) }, type);
    try {
      const { mediaUrl: url, directPath } = await current().waUploadToServer(encFilePath, { mediaType: type, fileEncSha256B64: fileEncSha256.toString("base64") });
      const at = { url, directPath, mediaKey, fileSha256, fileEncSha256, fileLength, mediaKeyTimestamp: Math.floor(Date.now() / 1000) }, said = caption ? { caption } : {};
      if (kind === "image") return { imageMessage: { ...at, mimetype: mime, ...said } };
      if (type === "audio") return { audioMessage: { ...at, mimetype: kind === "voice" ? VOICE : mime, ptt: kind === "voice", ...(seconds === undefined ? {} : { seconds }), ...(streamingSidecar ? { streamingSidecar } : {}) } };
      const documentMessage = { ...at, mimetype: mime, fileName: name, title: name, ...said };
      return caption ? { documentWithCaptionMessage: { message: { documentMessage } } } : { documentMessage };
    } finally { await unlink(encFilePath).catch(() => {}); }
  }

  return {
    put,
    do(order: Orders): void {
      if (order.do === "fetch") void fetch(order.file, order.ref);
      else if (order.do === "more") coming.get(order.file)?.more();
      else if (order.do === "part") going.get(order.id)?.(order.part);
      else {
        const one = coming.get(order.file);
        coming.delete(order.file);
        one?.over.abort();
      }
    },
  };
}
export type Files = ReturnType<typeof createFiles>;
