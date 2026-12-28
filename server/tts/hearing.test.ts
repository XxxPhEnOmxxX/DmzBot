import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../config.ts";
import { mp3Bytes, oggBytes, wavBytes } from "../testing/audio-fixtures.ts";
import { hearingOf, hearingReady } from "./hearing.ts";

const cfg = (value: Partial<AppConfig>) => value as AppConfig;

describe("hearingReady", () => {
  it("is false without any key", () => {
    expect(hearingReady(cfg({}))).toBe(false);
    expect(hearingReady(cfg({ tts: { provider: "fish" } as AppConfig["tts"] }))).toBe(false);
  });

  it("is true with a Fish Audio key", () => {
    expect(hearingReady(cfg({ tts: { fishKey: "fish-synthetic" } as AppConfig["tts"] }))).toBe(true);
  });

  it("is true with the person's own ElevenLabs key, with or without Scribe chosen", () => {
    expect(hearingReady(cfg({ tts: { key: "eleven-synthetic" } as AppConfig["tts"] }))).toBe(true);
    expect(hearingReady(cfg({ tts: { key: "eleven-synthetic", hearWith: "elevenlabs" } as AppConfig["tts"] }))).toBe(true);
  });

  it("with DeepSeek voice, needs the DeepSeek key and ignores the other providers' keys", () => {
    const tts = { provider: "deepseek", fishKey: "fish-synthetic" } as AppConfig["tts"];
    expect(hearingReady(cfg({ tts }))).toBe(false);
    expect(hearingReady(cfg({ tts, deepseek: { key: "deepseek-synthetic" } as AppConfig["deepseek"] }))).toBe(true);
  });
});

describe("hearingOf", () => {
  const fishCfg = cfg({ tts: { fishKey: "fish-synthetic" } as AppConfig["tts"] });
  const elevenCfg = cfg({ tts: { key: "eleven-synthetic" } as AppConfig["tts"] });
  const deepseekCfg = cfg({ tts: { provider: "deepseek" } as AppConfig["tts"], deepseek: { key: "deepseek-synthetic" } as AppConfig["deepseek"] });
  afterEach(() => vi.unstubAllGlobals());

  function answered() {
    const files: Array<{ url: string; name: string; type: string; bytes: Buffer }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      const form = init.body as FormData, file = (form.get("audio") ?? form.get("file")) as File;
      files.push({ url: String(url), name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) });
      return new Response(JSON.stringify({ text: " ok " }), { status: 200 });
    }));
    return files;
  }

  it("is null exactly when transcription is not ready", () => {
    for (const each of [cfg({}), cfg({ tts: { provider: "deepseek", fishKey: "fish-synthetic" } as AppConfig["tts"] })]) {
      expect(hearingReady(each)).toBe(false);
      expect(hearingOf(each)).toBeNull();
    }
    for (const each of [fishCfg, elevenCfg, deepseekCfg]) expect(hearingOf(each)).not.toBeNull();
  });

  it("takes Ogg/Opus as it is with every provider, under a name that says so", async () => {
    const files = answered(), audio = oggBytes(1);
    for (const each of [fishCfg, elevenCfg, deepseekCfg]) {
      const hearing = hearingOf(each)!;
      expect(hearing.takes("audio/ogg", audio)).toBe(true);
      expect(hearing.takes("audio/opus", audio)).toBe(true);
      expect(await hearing.transcribe(audio, "audio/ogg")).toBe("ok");
    }
    expect(files.map(({ name, type }) => [name, type])).toEqual([["speech.ogg", "audio/ogg"], ["speech.ogg", "audio/ogg"], ["speech.ogg", "audio/ogg"]]);
    for (const file of files) expect(file.bytes).toEqual(audio);
  });

  it("says with which status the service refused, so another format can be tried", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })));
    for (const each of [fishCfg, elevenCfg, deepseekCfg]) await expect(hearingOf(each)!.transcribe(oggBytes(1), "audio/ogg")).rejects.toMatchObject({ status: 400 });
  });

  it("stops hearing when it is told to, with every provider", async () => {
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      if (init.signal?.aborted) reject(init.signal.reason);
      init.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    })));
    for (const each of [fishCfg, elevenCfg, deepseekCfg]) await expect(hearingOf(each)!.transcribe(oggBytes(1), "audio/ogg", AbortSignal.abort())).rejects.toThrow();
  }, 3_000);

  it("with DeepSeek takes only 16-bit WAV and Ogg/Opus, by what the file is", () => {
    const hearing = hearingOf(deepseekCfg)!;
    expect(hearing.takes("audio/wav", wavBytes(1))).toBe(true);
    expect(hearing.takes("audio/ogg", oggBytes(1, "vorbis"))).toBe(false);
    expect(hearing.takes("audio/mpeg", mp3Bytes(10))).toBe(false);
    expect(hearing).toMatchObject({ maxBytes: 8 * 1024 * 1024, maxSeconds: 120 });
  });

  it("with Fish and Scribe takes the common types and not one their documentation leaves out", () => {
    for (const each of [fishCfg, elevenCfg]) {
      const hearing = hearingOf(each)!;
      for (const mime of ["audio/mpeg", "audio/mp4", "audio/aac", "audio/flac", "audio/webm", "audio/wav"]) expect(hearing.takes(mime, Buffer.alloc(4)), mime).toBe(true);
      for (const mime of ["audio/amr", "application/octet-stream", "text/plain"]) expect(hearing.takes(mime, Buffer.alloc(4)), mime).toBe(false);
    }
  });
});
