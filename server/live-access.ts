// Who may hold a Live call through Azure OpenAI, a custom endpoint, Fish Audio, Gemini or ElevenLabs. LIVE_DATA_CHANNEL in live-call.ts says why Azure is
// limited; on the relayed providers the harness hears the call only through its client's own reports (FishRelay in live-fish.ts).
import type { AppConfig } from "./config.ts";
import { may, type RequestAuth } from "./request-auth.ts";
import { liveProvider } from "./live-config.ts";

export const LIVE_CODEX_REFUSAL = "Codex Live calls require the local desktop app on macOS or Windows with Codex set up in Settings → AI.";
export const LIVE_AZURE_REFUSAL = "Live calls here go through Azure OpenAI, so only an admin or the owner of this server can start one. Ask an admin if you need a call.";
export const LIVE_CUSTOM_REFUSAL = "Live calls here go through a custom endpoint, so only an admin or the owner of this server can start one. Ask an admin if you need a call.";
export const LIVE_FISH_REFUSAL = "Live calls here go through Fish Audio, so only an admin or the owner of this server can start one. Ask an admin if you need a call.";
export const LIVE_GEMINI_REFUSAL = "Live calls here go through Gemini, so only an admin or the owner of this server can start one. Ask an admin if you need a call.";
export const LIVE_ELEVENLABS_REFUSAL = "Live calls here go through ElevenLabs, so only an admin or the owner of this server can start one. Ask an admin if you need a call.";

/** Null only for an admin or the single owner. A caller this does not recognise is refused. */
export function azureLiveCallRefusal(auth: RequestAuth, refusal: string = LIVE_AZURE_REFUSAL): string | null {
  if (!may(auth, "providers.manage")) return refusal;
  if (auth.kind === "session") return auth.session.teamRole === "member" || auth.session.moveIn ? refusal : null;
  return refusal;
}

/** A relayed provider's call is any person's in server mode: the client gets a session of that call alone, never the key.
 * Azure and a custom endpoint stay limited everywhere (LIVE_DATA_CHANNEL in live-call.ts). */
function relayedLiveCallRefusal(auth: RequestAuth, refusal: string): string | null {
  return auth.kind === "session" && auth.principal ? null : azureLiveCallRefusal(auth, refusal);
}

export function fishLiveCallRefusal(auth: RequestAuth): string | null {
  return relayedLiveCallRefusal(auth, LIVE_FISH_REFUSAL);
}

export function geminiLiveCallRefusal(auth: RequestAuth): string | null {
  return relayedLiveCallRefusal(auth, LIVE_GEMINI_REFUSAL);
}

export function elevenLabsLiveCallRefusal(auth: RequestAuth): string | null {
  return relayedLiveCallRefusal(auth, LIVE_ELEVENLABS_REFUSAL);
}

/** Codex Live calls ran only from the desktop app's own window, which this server no longer has: always refused. */
export function codexLiveCallRefusal(): string {
  return LIVE_CODEX_REFUSAL;
}

/** The words for a session without the admin scope, which never reaches a Live route. Only the words: the request is refused either way. */
export function liveScopeRefusal(cfg: Pick<AppConfig, "live">, method: string, path: string): string | null {
  if (method.toUpperCase() !== "POST" || path !== "/api/live/session") return null;
  const provider = liveProvider(cfg.live);
  return provider === "codex" ? LIVE_CODEX_REFUSAL : provider === "azure" ? LIVE_AZURE_REFUSAL : provider === "fish" ? LIVE_FISH_REFUSAL : provider === "gemini" ? LIVE_GEMINI_REFUSAL
    : provider === "elevenlabs" ? LIVE_ELEVENLABS_REFUSAL : provider === "custom" ? LIVE_CUSTOM_REFUSAL : null;
}
