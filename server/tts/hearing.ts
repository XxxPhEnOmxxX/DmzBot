// Which credential POST /api/tts/transcribe hears with, and whether there is one at all (the app's dictation button).
import type { AppConfig } from "../config.ts";
import { voiceCredential } from "../included-services.ts";
import * as deepseek from "./deepseek.ts";
import * as elevenlabs from "./elevenlabs.ts";
import * as fish from "./fish.ts";
import { isHeardType } from "./heard-types.ts";
import * as tts from "./index.ts";

/** About six minutes of 16 kHz mono 16-bit PCM. */
export const HEARING_MAX_BYTES = 12 * 1024 * 1024;

/** The transcriber the settings choose, and what it takes. */
export interface Hearing {
  maxBytes: number;
  maxSeconds?: number;
  /** Whether it hears this audio as it is; any other must be a 16-bit PCM WAV first. */
  takes(mime: string, audio: Uint8Array): boolean;
  transcribe(audio: Uint8Array, mime: string, signal?: AbortSignal): Promise<string>;
}

/** Scribe when the person chose it and their own ElevenLabs key is saved; else DeepSeek voice hears with DeepSeek
 * alone; otherwise Fish Audio first, then the person's own ElevenLabs key (never the plan's included voice). */
export function hearingSource(cfg: AppConfig) {
  const ownEleven = voiceCredential(cfg.tts?.key);
  const scribeChosen = cfg.tts?.hearWith === "elevenlabs" && ownEleven !== null && !ownEleven.included;
  const deepseekKey = !scribeChosen && tts.voiceProvider(cfg) === "deepseek" ? (cfg.deepseek?.key ?? "") : null;
  const key = deepseekKey === null && !scribeChosen ? cfg.tts?.fishKey : undefined;
  const own = key || deepseekKey !== null ? null : ownEleven;
  const eleven = own?.included ? null : own;
  return { scribeChosen, deepseekKey, key, eleven };
}

/** Whether transcription has a key to use; the app gets this boolean, never the key or its provider. */
export function hearingReady(cfg: AppConfig): boolean {
  const { deepseekKey, key, eleven } = hearingSource(cfg);
  return deepseekKey !== null ? deepseekKey !== "" : Boolean(key || eleven);
}

/** Null when no key is saved to hear with. */
export function hearingOf(cfg: AppConfig): Hearing | null {
  const { scribeChosen, deepseekKey, key, eleven } = hearingSource(cfg);
  if (deepseekKey) {
    return {
      maxBytes: deepseek.ASR_MAX_BYTES, maxSeconds: deepseek.ASR_MAX_SECONDS,
      takes: (_mime, audio) => deepseek.asrAudio(audio) !== undefined,
      transcribe: (audio, _mime, signal) => deepseek.transcribe(audio, deepseekKey, signal),
    };
  }
  if (deepseekKey === "") return null;
  const common = { maxBytes: HEARING_MAX_BYTES, takes: isHeardType };
  if (key) return { ...common, transcribe: (audio, mime, signal) => fish.transcribe(audio, mime, key, signal) };
  if (eleven) return { ...common, transcribe: (audio, mime, signal) => elevenlabs.transcribe(audio, mime, eleven.token, eleven.api, scribeChosen ? cfg.tts?.hearLanguage : undefined, signal) };
  return null;
}
