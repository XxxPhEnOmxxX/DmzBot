// The one file of a stranger that is fetched: a voice note, heard by the transcriber the product has (spec 2026-12-27-97,
// section 7). Security invariants: it is on disk only while it is heard, whatever comes of it; the log has nothing of it.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { rmSync } from "node:fs";
import { join } from "node:path";

import { oggOpusSeconds } from "../tts/ogg-opus.ts";
import { AudioRefused, toWav, type AudioFile } from "./audio.ts";
import { mediaSink, type IncomingMedia, type MessengerConnection } from "./driver.ts";

export interface LeftVoiceDeps {
  /** Its own folder: what a stop left there goes when this is made. */
  dir: string;
  /** The largest voice note the connection takes; 0: none. */
  max(channel: string): number;
  /** Null while the channel is not on. */
  media(channel: string): MessengerConnection["media"] | null;
  /** `tmp`: where it converts what the service does not take. */
  hear(file: AudioFile, tmp: string): Promise<{ text: string } | { unheard: string; error?: unknown }>;
}

const SECONDS = 120, FETCH_MS = 2 * 60_000;

export function createLeftVoice({ dir, max, media, hear }: LeftVoiceDeps) {
  rmSync(dir, { recursive: true, force: true });

  async function downloaded(channel: string, ref: string): Promise<Buffer | null> {
    const bring = media(channel), limit = max(channel);
    if (!bring || limit <= 0) return null;
    const parts: Buffer[] = [];
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        bring(ref, mediaSink(limit, async (part) => { parts.push(Buffer.from(part)); })),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, FETCH_MS, new Error("The file took too long.")); }),
      ]);
    } finally { clearTimeout(timer); }
    return Buffer.concat(parts);
  }

  /** The words said in it; `tooLong`, past what is transcribed; null when nobody heard them. Never throws. */
  return async (channel: string, { ref, mime = "audio/ogg" }: IncomingMedia): Promise<string | null | { tooLong: true }> => {
    let folder: string | undefined;
    try {
      const bytes = await downloaded(channel, ref);
      if (!bytes) return null;
      const seconds = oggOpusSeconds(bytes);
      if (seconds !== undefined && seconds > SECONDS) return { tooLong: true };
      await mkdir(dir, { recursive: true, mode: 0o700 });
      folder = await mkdtemp(join(dir, "v-"));
      let file: AudioFile = { path: join(folder, "note"), mime };
      await writeFile(file.path, bytes, { mode: 0o600 });
      // What does not say how long it is, is converted, which refuses what is too long.
      if (seconds === undefined) {
        const wav = await toWav(file, { maxBytes: SECONDS * 32_000 + 1_024, maxSeconds: SECONDS }, { tmp: folder });
        file = { path: join(folder, "note.wav"), mime: "audio/wav" };
        await writeFile(file.path, wav, { mode: 0o600 });
      }
      const heard = await hear(file, folder);
      return "text" in heard ? heard.text : heard.unheard === "too-long" ? { tooLong: true } : null;
    } catch (error) {
      if (error instanceof AudioRefused && error.why === "too-long") return { tooLong: true };
      console.warn(`messengers: a voice note left was not heard (${error instanceof Error ? error.name : "unknown"})`);
      return null;
    } finally {
      if (folder) await rm(folder, { recursive: true, force: true });
    }
  };
}
