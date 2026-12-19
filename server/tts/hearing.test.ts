import { describe, expect, it } from "vitest";
import type { AppConfig } from "../config.ts";
import { hearingReady } from "./hearing.ts";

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
