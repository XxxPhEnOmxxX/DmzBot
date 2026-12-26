// Which bearers a sandboxed process may be launched with (2026-12-14-27, F12). Security invariant: only a value the
// server minted for the bot being launched and still holds, so a launch of one bot never carries another's, and a launch
// of no bot carries none. Besides a live turn's record, a conversation's own bearer passes: an engine started ahead of
// its turn carries it while no turn is live (engine-prestart.ts). What a bearer may do is still judged per request,
// against the live turn's record alone.
import type { SessionCredentials } from "../engine-prestart.ts";

export function mintedTurnBearers(conversations: SessionCredentials, live: ReadonlyMap<string, { botId: string }>): (value: string, botId: string | null) => boolean {
  return (value, botId) => {
    if (!botId) return false;
    if (live.get(value)?.botId === botId) return true;
    // A conversation's slots are named for their bot first (host/session-bearer.ts).
    return [...conversations.values()].some((slots) => [...slots].some(([slot, held]) => held.token === value && slot.startsWith(`${botId} `)));
  };
}
