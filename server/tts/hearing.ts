// Which credential POST /api/tts/transcribe hears with, and whether there is one at all (the app's dictation button).
import type { AppConfig } from "../config.ts";
import { voiceCredential } from "../included-services.ts";
import * as tts from "./index.ts";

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
