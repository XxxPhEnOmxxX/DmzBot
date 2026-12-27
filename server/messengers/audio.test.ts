import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { oggBytes, wavBytes } from "../testing/audio-fixtures.ts";
import { readWav } from "../tts/deepseek.ts";
import type { Hearing } from "../tts/hearing.ts";
import { oggOpusSeconds } from "../tts/ogg-opus.ts";
import { hear, toVoice, toWav } from "./audio.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dmz-messenger-audio-test-"));
  mkdirSync(join(root, "tmp"));
  vi.stubEnv("TMPDIR", join(root, "tmp"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const saved = (name: string, bytes: Uint8Array | string) => { const path = join(root, name); writeFileSync(path, bytes); return path; };
/** Nothing of a conversion stays behind, whatever its end. */
const leftovers = () => readdirSync(join(root, "tmp"));

/** Stands in for the converter: keeps what it was called with, then runs `body` (`out` is the file it must write). */
function converter(body: string): string {
  const path = saved("ffmpeg", `#!${process.execPath}
const fs = require("node:fs"), args = process.argv.slice(2), out = args.at(-1);
fs.writeFileSync(${JSON.stringify(join(root, "call.json"))}, JSON.stringify({ args, env: Object.keys(process.env) }));
${body}
`);
  chmodSync(path, 0o755);
  return path;
}
const writes = (bytes: Buffer) => converter(`fs.writeFileSync(out, fs.readFileSync(${JSON.stringify(saved("made", bytes))}));`);
const call = () => JSON.parse(readFileSync(join(root, "call.json"), "utf8")) as { args: string[]; env: string[] };
const ran = () => existsSync(join(root, "call.json"));
const beforeInput = () => { const { args } = call(); return args.slice(0, args.indexOf("-i") + 2); };

function listener(over: Partial<Hearing> = {}) {
  const heard: Array<{ audio: Buffer; mime: string }> = [];
  const hearing: Hearing = {
    maxBytes: 1024 * 1024,
    takes: () => true,
    transcribe: async (audio, mime) => { heard.push({ audio: Buffer.from(audio), mime }); return "bom dia"; },
    ...over,
  };
  return { hearing, heard };
}

describe("hearing an audio that came in", () => {
  it("gives the original to a transcriber that takes it, and converts nothing", async () => {
    const audio = oggBytes(1), { hearing, heard } = listener();
    expect(await hear({ path: saved("a.ogg", audio), mime: "audio/ogg; codecs=opus" }, hearing, { ffmpeg: writes(wavBytes(1)) })).toEqual({ text: "bom dia" });
    expect(heard).toEqual([{ audio, mime: "audio/ogg" }]);
    expect(ran()).toBe(false);
  });

  it("gives the converted audio to one that does not", async () => {
    const wav = wavBytes(1), { hearing, heard } = listener({ takes: () => false });
    expect(await hear({ path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" }, hearing, { ffmpeg: writes(wav) })).toEqual({ text: "bom dia" });
    expect(heard).toEqual([{ audio: wav, mime: "audio/wav" }]);
    expect(leftovers()).toEqual([]);
  });

  it("falls back to WAV once when the transcriber refuses the format it was said to take", async () => {
    const wav = wavBytes(1), seen: string[] = [], file = { path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" };
    const picky = (status: number) => listener({ transcribe: async (_audio, mime) => { seen.push(mime); if (mime !== "audio/wav") throw Object.assign(new Error("format"), { status }); return "bom dia"; } }).hearing;
    for (const status of [400, 415, 422]) expect(await hear(file, picky(status), { ffmpeg: writes(wav) })).toEqual({ text: "bom dia" });
    expect(seen).toEqual(Array(3).fill(["audio/ogg", "audio/wav"]).flat());
    expect(await hear(file, picky(400), { ffmpeg: join(root, "none") })).toMatchObject({ unheard: "no-converter" });
    for (const status of [401, 402, 429, 500]) expect(await hear(file, picky(status), { ffmpeg: writes(wav) })).toMatchObject({ unheard: "failed" });
  });

  it("says why it was not heard: no key, no converter, no words", async () => {
    const file = { path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" }, missing = { ffmpeg: join(root, "none") };
    expect(await hear(file, null, missing)).toEqual({ unheard: "no-voice-key" });
    expect(await hear(file, listener({ takes: () => false }).hearing, missing)).toMatchObject({ unheard: "no-converter" });
    expect(await hear(file, listener({ transcribe: async () => "  " }).hearing, missing)).toEqual({ unheard: "silent" });
    expect(leftovers()).toEqual([]);
  });

  it("does not need the converter when the transcriber takes the original", async () => {
    expect(await hear({ path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" }, listener().hearing, { ffmpeg: join(root, "none") })).toEqual({ text: "bom dia" });
  });

  it("tells a too long audio from a transcriber that failed", async () => {
    const file = { path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" };
    const failing = (error: Error) => listener({ transcribe: async () => { throw error; } }).hearing;
    const down = new Error("down");
    expect(await hear(file, listener({ maxBytes: 10 }).hearing)).toEqual({ unheard: "too-long" });
    expect(await hear(file, failing(Object.assign(new Error("long"), { status: 413 })))).toMatchObject({ unheard: "too-long" });
    expect(await hear(file, failing(down))).toEqual({ unheard: "failed", error: down });
    expect(await hear({ ...file, path: join(root, "gone.ogg") }, listener().hearing)).toMatchObject({ unheard: "failed" });
  });
});

describe("converting to WAV", () => {
  it("names the reader by the type the server accepted, and lets it read local files only", async () => {
    const path = saved("a.bin", "#EXTM3U\n/etc/passwd\n");
    for (const [mime, reader] of [["audio/ogg", "ogg"], ["audio/opus", "ogg"], ["audio/mpeg", "mp3"], ["audio/x-m4a", "mov"], ["audio/amr", "amr"]] as const) {
      await toWav({ path, mime }, { maxBytes: 1024 * 1024 }, { ffmpeg: writes(wavBytes(1)) });
      expect(beforeInput().slice(-6)).toEqual(["-protocol_whitelist", "file", "-f", reader, "-i", `file:${path}`]);
    }
  });

  it("refuses a type it has no reader for, without running", async () => {
    for (const mime of ["application/vnd.apple.mpegurl", "audio/x-mpegurl", "text/plain", "", "constructor"]) {
      await expect(toWav({ path: saved("a", "x"), mime }, { maxBytes: 1024 }, { ffmpeg: writes(wavBytes(1)) })).rejects.toMatchObject({ why: "unreadable" });
    }
    expect(ran()).toBe(false);
  });

  it("gives the converter none of the server's environment but where programs are", async () => {
    vi.stubEnv("DMZ_SYNTHETIC_SECRET", "synthetic");
    await toWav({ path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" }, { maxBytes: 1024 * 1024 }, { ffmpeg: writes(wavBytes(1)) });
    expect(call().env.filter((name) => name !== "PATH" && !name.startsWith("__"))).toEqual([]);
  });

  it("stops at the time limit and leaves nothing behind", async () => {
    const ffmpeg = converter(`fs.writeFileSync(out, "half"); setInterval(() => {}, 1000);`);
    await expect(toWav({ path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" }, { maxBytes: 1024 }, { ffmpeg, timeoutMs: 1_000 })).rejects.toMatchObject({ why: "failed" });
    expect(leftovers()).toEqual([]);
  });

  it("refuses what comes out past the bytes or the seconds, instead of cutting it", async () => {
    const file = { path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" }, wav = wavBytes(3);
    await expect(toWav(file, { maxBytes: wav.length - 1 }, { ffmpeg: writes(wav) })).rejects.toMatchObject({ why: "too-long" });
    await expect(toWav(file, { maxBytes: wav.length, maxSeconds: 2 }, { ffmpeg: writes(wav) })).rejects.toMatchObject({ why: "too-long" });
    const { args } = call();
    expect(Number(args[args.indexOf("-t") + 1])).toBeGreaterThan(2);
    expect(Number(args[args.indexOf("-fs") + 1])).toBeGreaterThan(wav.length);
    await expect(toWav(file, { maxBytes: wav.length, maxSeconds: 3 }, { ffmpeg: writes(wav) })).resolves.toEqual(wav);
  });

  it("refuses a file too large to convert, without running", async () => {
    const path = saved("a.ogg", Buffer.alloc(32 * 1024 * 1024 + 1));
    await expect(toWav({ path, mime: "audio/ogg" }, { maxBytes: 1024 }, { ffmpeg: writes(wavBytes(1)) })).rejects.toMatchObject({ why: "too-long" });
    expect(ran()).toBe(false);
  });

  it("does not pass on what is not a WAV, or a conversion that failed", async () => {
    const file = { path: saved("a.ogg", oggBytes(1)), mime: "audio/ogg" };
    await expect(toWav(file, { maxBytes: 1024 }, { ffmpeg: writes(Buffer.from("no")) })).rejects.toMatchObject({ why: "unreadable" });
    await expect(toWav(file, { maxBytes: 1024 }, { ffmpeg: converter("process.exit(1);") })).rejects.toMatchObject({ why: "unreadable" });
    expect(leftovers()).toEqual([]);
  });
});

describe("converting to a voice note", () => {
  it("always converts, Ogg/Opus included, and gives Ogg/Opus back", async () => {
    const note = oggBytes(1);
    for (const [name, bytes, mime] of [["a.mp3", Buffer.from("x"), "audio/mpeg"], ["a.wav", wavBytes(1), "audio/wav"], ["a.ogg", oggBytes(1), "audio/ogg"]] as const) {
      rmSync(join(root, "call.json"), { force: true });
      expect(await toVoice({ path: saved(name, bytes), mime }, { maxBytes: 1024 * 1024 }, { ffmpeg: writes(note) })).toEqual({ bytes: note, mime: "audio/ogg; codecs=opus" });
      expect(ran()).toBe(true);
    }
    expect(call().args).toEqual(expect.arrayContaining(["libopus"]));
    expect(leftovers()).toEqual([]);
  });

  it("without the converter, or past the connection's bytes, says so: the audio goes as a file", async () => {
    const file = { path: saved("a.wav", wavBytes(1)), mime: "audio/wav" }, note = oggBytes(1);
    await expect(toVoice(file, { maxBytes: 1024 }, { ffmpeg: join(root, "none") })).rejects.toMatchObject({ why: "no-converter" });
    await expect(toVoice(file, { maxBytes: note.length - 1 }, { ffmpeg: writes(note) })).rejects.toMatchObject({ why: "too-long" });
    await expect(toVoice(file, { maxBytes: 1024 }, { ffmpeg: writes(wavBytes(1).subarray(0, 100)) })).rejects.toMatchObject({ why: "unreadable" });
  });
});

function hasFfmpeg(): boolean {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
}

// The real converter, where the machine has one; nothing above proves its arguments mean what they say.
describe.skipIf(!hasFfmpeg())("with the real converter", () => {
  const limits = { maxBytes: 1024 * 1024 };

  it("makes a voice note out of a WAV and an MP3, and a WAV out of the note", async () => {
    const wav = saved("a.wav", wavBytes(1)), mp3 = join(root, "a.mp3");
    expect(spawnSync("ffmpeg", ["-nostdin", "-i", wav, "-y", mp3]).status).toBe(0);
    for (const file of [{ path: wav, mime: "audio/wav" }, { path: mp3, mime: "audio/mpeg" }]) {
      const note = await toVoice(file, limits);
      expect(oggOpusSeconds(note.bytes)).toBeCloseTo(1, 0);
      const back = readWav(await toWav({ path: saved("b.ogg", note.bytes), mime: "audio/ogg" }, limits));
      expect(back).toMatchObject({ format: 1, channels: 1, sampleRate: 16_000, bitsPerSample: 16 });
      expect(back!.seconds).toBeCloseTo(1, 0);
    }
  });

  it.each([["m4a", "audio/mp4", "aac"], ["aac", "audio/aac", "aac"], ["flac", "audio/flac", "flac"], ["webm", "audio/webm", "libopus"], ["ogg", "audio/ogg", "flac"]])("reads %s by the reader of its type", async (ending, mime, codec) => {
    const path = join(root, `made.${ending}`);
    expect(spawnSync("ffmpeg", ["-nostdin", "-i", saved("a.wav", wavBytes(1)), "-c:a", codec, "-y", path]).status).toBe(0);
    expect(readWav(await toWav({ path, mime }, limits))!.seconds).toBeCloseTo(1, 0);
    expect(oggOpusSeconds((await toVoice({ path, mime }, limits)).bytes)).toBeCloseTo(1, 0);
  });

  it("refuses a playlist disguised as audio", async () => {
    saved("a.wav", wavBytes(1));
    for (const [name, text] of [["list.ogg", "ffconcat version 1.0\nfile 'a.wav'\n"], ["hls.ogg", "#EXTM3U\n#EXTINF:1,\na.wav\n#EXT-X-ENDLIST\n"]] as const) {
      await expect(toWav({ path: saved(name, text), mime: "audio/ogg" }, limits)).rejects.toMatchObject({ why: "unreadable" });
    }
  });

  it("refuses an audio past the bytes or the seconds", async () => {
    const file = { path: saved("a.wav", wavBytes(4)), mime: "audio/wav" };
    await expect(toWav(file, { ...limits, maxSeconds: 2 })).rejects.toMatchObject({ why: "too-long" });
    await expect(toWav(file, { maxBytes: 20_000 })).rejects.toMatchObject({ why: "too-long" });
  });
});
