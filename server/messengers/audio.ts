// Audio of a messenger, both ways: what came in is heard as it is when the transcriber takes it, and converted to WAV only
// when it does not; what goes out as a voice note is always converted. The converter is ffmpeg on PATH; without it the
// audio stays a file, and whoever asked learns why.
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { execFileInGroupAsync } from "../group-exec.ts";
import { readWav } from "../tts/deepseek.ts";
import type { Hearing } from "../tts/hearing.ts";
import { oggOpusSeconds } from "../tts/ogg-opus.ts";

const TIMEOUT_MS = 20_000;
/** The largest file worth reading: past it, no transcriber takes what comes out. */
const INPUT_MAX_BYTES = 32 * 1024 * 1024;
/** Room past a limit, so what is over it comes out over it and is refused, never cut and taken for whole. */
const OVER_BYTES = 64 * 1024, OVER_SECONDS = 1;

const REFUSED_FORMAT: ReadonlySet<unknown> = new Set([400, 415, 422]);

export interface AudioFile { path: string; mime: string }
export interface AudioLimits { maxBytes: number; maxSeconds?: number }
export type NotConverted = "no-converter" | "unreadable" | "too-long" | "failed";
export type Unheard = NotConverted | "no-voice-key" | "silent";

export class AudioRefused extends Error {
  readonly why: NotConverted;
  constructor(why: NotConverted, options?: ErrorOptions) {
    super(`audio not converted: ${why}`, options);
    this.why = why;
  }
}

/** `tmp`: where it works, for a caller whose folder is deleted after a stop; the system's by default. */
export interface Converter { ffmpeg?: string; timeoutMs?: number; signal?: AbortSignal; tmp?: string }

// Security invariant, as in turn-video.ts: the file comes from a stranger, and ffmpeg otherwise picks its reader from the
// contents, so a playlist named .ogg could read other files or the network into what the bot is told was said.
const READERS: ReadonlyMap<string, string> = new Map([
  ["audio/ogg", "ogg"], ["audio/opus", "ogg"], ["audio/mpeg", "mp3"], ["audio/mp3", "mp3"], ["audio/mp4", "mov"], ["audio/x-m4a", "mov"],
  ["audio/aac", "aac"], ["audio/amr", "amr"], ["audio/wav", "wav"], ["audio/x-wav", "wav"], ["audio/wave", "wav"],
  ["audio/flac", "flac"], ["audio/x-flac", "flac"], ["audio/webm", "matroska"],
]);

const bare = (mime: string) => mime.split(";")[0]!.trim().toLowerCase();

async function converted(file: AudioFile, output: readonly string[], ending: string, limits: AudioLimits, tools: Converter): Promise<Buffer> {
  const reader = READERS.get(bare(file.mime));
  if (!reader) throw new AudioRefused("unreadable");
  let dir: string | undefined;
  try {
    if ((await stat(file.path)).size > INPUT_MAX_BYTES) throw new AudioRefused("too-long");
    dir = await mkdtemp(join(tools.tmp ?? tmpdir(), "dmz-messenger-audio-"));
    const out = join(dir, `out.${ending}`);
    await execFileInGroupAsync(tools.ffmpeg ?? "ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-threads", "1",
      "-protocol_whitelist", "file", "-f", reader, "-i", `file:${file.path}`,
      "-map", "0:a:0", "-map_metadata", "-1", "-ac", "1", ...output,
      ...(limits.maxSeconds === undefined ? [] : ["-t", String(limits.maxSeconds + OVER_SECONDS)]),
      "-fs", String(limits.maxBytes + OVER_BYTES), "-y", out,
      // Security: it reads a stranger's file, so it gets none of the server's environment, where keys may be.
    ], { timeout: tools.timeoutMs ?? TIMEOUT_MS, signal: tools.signal, env: { PATH: process.env.PATH } });
    if ((await stat(out)).size > limits.maxBytes) throw new AudioRefused("too-long");
    return await readFile(out);
  } catch (error) {
    if (error instanceof AudioRefused) throw error;
    const { code, killed } = error as { code?: unknown; killed?: boolean };
    // A number is ffmpeg's own exit: it could not read the file.
    const why = !killed && typeof code === "number" ? "unreadable" : dir && (code === "ENOENT" || code === "EACCES") ? "no-converter" : "failed";
    throw new AudioRefused(why, { cause: error });
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

/** 16 kHz mono 16-bit PCM, which every transcriber takes. Throws AudioRefused. */
export async function toWav(file: AudioFile, limits: AudioLimits, tools: Converter = {}): Promise<Buffer> {
  const bytes = await converted(file, ["-ar", "16000", "-c:a", "pcm_s16le"], "wav", limits, tools);
  const wav = readWav(bytes);
  if (!wav) throw new AudioRefused("unreadable");
  if (limits.maxSeconds !== undefined && wav.seconds > limits.maxSeconds) throw new AudioRefused("too-long");
  return bytes;
}

/** A voice note as messengers play it. Throws AudioRefused, and then the audio goes as a file. */
export async function toVoice(file: AudioFile, limits: AudioLimits, tools: Converter = {}): Promise<{ bytes: Buffer; mime: string }> {
  const bytes = await converted(file, ["-ar", "48000", "-c:a", "libopus", "-b:a", "32k", "-application", "voip"], "ogg", limits, tools);
  if (!oggOpusSeconds(bytes)) throw new AudioRefused("unreadable");
  return { bytes, mime: "audio/ogg; codecs=opus" };
}

/** What was said in the audio, or why nobody heard it: the bot then gets the file and that reason. Never throws, and
 * always ends: the conversion and each transcriber have a time limit of their own. */
export async function hear(file: AudioFile, hearing: Hearing | null, tools: Converter = {}): Promise<{ text: string } | { unheard: Unheard; error?: unknown }> {
  if (!hearing) return { unheard: "no-voice-key" };
  try {
    if ((await stat(file.path)).size > INPUT_MAX_BYTES) return { unheard: "too-long" };
    const mime = bare(file.mime);
    let audio: Buffer = await readFile(file.path), heardAs = mime;
    if (!hearing.takes(mime, audio)) {
      audio = await toWav(file, hearing, tools);
      heardAs = "audio/wav";
    } else if (audio.byteLength > hearing.maxBytes) return { unheard: "too-long" };
    let said: string;
    try { said = await hearing.transcribe(audio, heardAs, tools.signal); }
    catch (error) {
      // What a service takes comes from its documentation, and it may refuse the format after all: WAV every one takes.
      if (heardAs === "audio/wav" || !REFUSED_FORMAT.has((error as { status?: unknown }).status)) throw error;
      said = await hearing.transcribe(await toWav(file, hearing, tools), "audio/wav", tools.signal);
    }
    const text = said.trim();
    return text ? { text } : { unheard: "silent" };
  } catch (error) {
    if (error instanceof AudioRefused) return { unheard: error.why, ...(error.cause === undefined ? {} : { error: error.cause }) };
    return { unheard: (error as { status?: unknown }).status === 413 ? "too-long" : "failed", error };
  }
}
