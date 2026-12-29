// The files that come by a channel: fetched only with the permission, within the limits of the connection, kept as
// attachments, and transcribed when they are sound. What was done is kept sealed with the message until it is delivered,
// so a delivery that comes again fetches and transcribes nothing twice. Security: the log never has a name or a reference.
import { createHash } from "node:crypto";
import { once } from "node:events";
import { PassThrough } from "node:stream";

import type { AudioFile, Unheard } from "./audio.ts";
import type { MessengerDb } from "./db.ts";
import { mediaSink, MediaTooLargeError, type IncomingMedia, type MediaKind, type MediaLimits, type MessengerConnection } from "./driver.ts";
import type { Who } from "./who.ts";

export type NotTaken = "not-allowed" | "unsupported" | "too-large" | "no-room" | "failed";
/** Either `path`, where it is kept, or `not`, why it is not. */
export interface TakenFile {
  kind: MediaKind;
  name: string;
  path?: string;
  mime?: string;
  bytes?: number;
  not?: NotTaken;
  /** What was said in it. */
  words?: string;
  unheard?: Unheard | "over-limit";
}
/** The messages whose files are taken; with no `who`, they are of a group. */
export interface WithFiles { channel: string; conversation: string; bot: string; who?: Who; messages: readonly { key: string; media?: readonly IncomingMedia[] }[] }
/** By the `key` of the message. */
export type Taken = ReadonlyMap<string, readonly TakenFile[]>;

export interface MediaDeps {
  store: Pick<MessengerDb, "db" | "seal" | "open">;
  /** Whether files may come by this link. */
  allowed(item: WithFiles): boolean;
  limits(channel: string): MediaLimits;
  /** Null while the channel is not on. */
  media(channel: string): MessengerConnection["media"] | null;
  /** Keeps one file, always the same under the same `uploadId`. Refuses with a `status`. */
  save(chunks: AsyncIterable<Uint8Array>, name: string, mime: string, uploadId: string): Promise<{ path: string; name: string; mime: string; bytes: number }>;
  hear(file: AudioFile): Promise<{ text: string } | { unheard: NonNullable<TakenFile["unheard"]>; error?: unknown }>;
  remove(paths: readonly string[]): void;
  /** Says there that files are not taken. */
  tell(conversation: string, bot: string): void;
  log?(line: string): void;
}

const FETCH_MS = 2 * 60_000;
/** From the first failure: past it, the message goes on without the file. */
const GIVE_UP_MS = 3 * 60_000;

const nameOf = ({ name, kind }: IncomingMedia) => name?.replace(/[\\/]|%(?:00|2f|5c)/gi, "_").trim().slice(0, 200) || kind;
const uploadIdOf = (...parts: string[]) => {
  const hex = createHash("sha256").update(parts.join("/")).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

export function createMedia(deps: MediaDeps) {
  const { store: { db, seal, open } } = deps, log = deps.log ?? ((line: string) => console.warn(line));
  const failing = new Map<string, number>();

  /** The message as it waits, with what was already done for it. */
  function waiting(conversation: string, key: string) {
    const row = db.prepare("SELECT number, sealed FROM inbox WHERE conversation = ? AND ref = ? AND sealed IS NOT NULL").get(conversation, key);
    const place = row && `inbox/${Number(row.number)}`, opened = row && open("incoming", place!, row.sealed as Uint8Array);
    if (!row || !opened) return null;
    const news = JSON.parse(opened.toString("utf8")) as { taken?: TakenFile[] };
    return {
      taken: news.taken ?? [],
      keep(taken: readonly TakenFile[]): void { db.prepare("UPDATE inbox SET sealed = ? WHERE number = ?").run(seal("incoming", place!, JSON.stringify({ ...news, taken })), row.number!); },
    };
  }

  async function fetched(channel: string, media: IncomingMedia, max: number, mime: string, uploadId: string) {
    const bring = deps.media(channel);
    if (!bring) throw new Error("The channel is not on.");
    const pipe = new PassThrough(), over = new AbortController();
    pipe.on("error", () => {});
    const timer = setTimeout(() => pipe.destroy(new Error("The file took too long.")), FETCH_MS);
    const sink = mediaSink(max, async (part) => {
      if (pipe.destroyed) throw pipe.errored ?? new Error("Nobody takes this file any more.");
      if (!pipe.write(Buffer.from(part))) await once(pipe, "drain", { signal: over.signal });
    });
    void bring(media.ref, sink).then(() => { pipe.end(); }, (error: Error) => { pipe.destroy(error); });
    try { return await deps.save(pipe, nameOf(media), mime, uploadId); }
    finally { clearTimeout(timer); over.abort(); pipe.destroy(); }
  }

  /** Throws for the message to come again. */
  async function one(item: WithFiles, key: string, media: IncomingMedia, at: number): Promise<TakenFile> {
    const { kind } = media, file = { kind, name: nameOf(media) }, max = deps.limits(item.channel)[kind];
    if (max <= 0) return { ...file, not: "unsupported" };
    const mime = media.mime ?? (kind === "voice" ? "audio/ogg" : "application/octet-stream");
    let kept: Awaited<ReturnType<MediaDeps["save"]>>;
    try { kept = await fetched(item.channel, media, max, mime, uploadIdOf(item.conversation, key, String(at))); }
    catch (error) {
      const { status } = Object(error) as { status?: unknown };
      if (error instanceof MediaTooLargeError || status === 413) return { ...file, not: "too-large" };
      if (status === 507) return { ...file, not: "no-room" };
      const since = failing.get(key) ?? Date.now();
      failing.set(key, since);
      log(`messengers: a file did not come (${error instanceof Error ? error.name : "unknown"})`);
      if (typeof status !== "number" && Date.now() - since < GIVE_UP_MS) throw error;
      return { ...file, not: "failed" };
    }
    const taken: TakenFile = { ...file, ...kept };
    if (kind !== "audio" && kind !== "voice") return taken;
    const heard = await deps.hear({ path: kept.path, mime });
    if ("text" in heard) return { ...taken, words: heard.text };
    if (heard.error !== undefined) log(`messengers: an audio was not heard, ${heard.unheard} (${heard.error instanceof Error ? heard.error.name : "unknown"})`);
    return { ...taken, unheard: heard.unheard };
  }

  return {
    async take(item: WithFiles): Promise<Taken> {
      const all = new Map<string, readonly TakenFile[]>();
      let refused = false;
      for (const { key, media } of item.messages) {
        if (!media?.length) continue;
        const row = waiting(item.conversation, key), taken = [...row?.taken ?? []];
        for (const [at, file] of media.entries()) {
          if (at < taken.length) continue;
          if (deps.allowed(item)) taken.push(await one(item, key, file, at));
          else { taken.push({ kind: file.kind, name: nameOf(file), not: "not-allowed" }); refused = true; }
          row?.keep(taken);
        }
        failing.delete(key);
        all.set(key, taken);
      }
      if (refused) deps.tell(item.conversation, item.bot);
      return all;
    },

    /** These messages are nobody's in the end, and neither are their files. Call it before they are forgotten. */
    drop(conversation: string, keys: readonly string[]): void {
      for (const key of keys) {
        failing.delete(key);
        const paths = waiting(conversation, key)?.taken.flatMap(({ path }) => path ?? []) ?? [];
        if (paths.length) deps.remove(paths);
      }
    },
  };
}
