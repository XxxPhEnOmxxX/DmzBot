// What a bot says first in a group, with nobody calling (spec 2026-12-27-96, section 8; G5, G9, G11).
// Security invariants: it only speaks; what cannot be read refuses; what was put to leave is asked again as it leaves; and
// there is no await between counting and putting one to leave, so two for the last place do not both go.
import type { DatabaseSync } from "node:sqlite";

import type { MessengerGroups } from "../identity/messenger-groups.ts";
import type { OutItem } from "./outbox.ts";

export const INITIATIVE = "initiative";
const MOST_AN_HOUR = 4, HOUR = 60 * 60_000, LIMITED_LOOK_MS = 60_000;

export type SpeechRefusal = "mode" | "quiet" | "limit" | "unknown";
/** `afterMs`: of a "limit", when there is a place again. */
export type Spoken = { ok: true; id: string } | { ok: false; why: SpeechRefusal; afterMs: number | null };

export interface GroupPaceDeps {
  db: DatabaseSync;
  enqueue(item: OutItem): string;
  groups: Pick<MessengerGroups, "standing" | "group">;
  /** Whether the service holds the channel of this group back. */
  limited(group: string): boolean;
  now?(): number;
  /** How long one waits before it leaves: 30 to 60 seconds. */
  between?(): number;
}

export function createGroupPace({ db, enqueue, groups, limited, now = Date.now, between = () => 30_000 + Math.floor(Math.random() * 30_000) }: GroupPaceDeps) {
  /** Why the bot may not speak first there; `bot`: the one that asks, where somebody does. */
  function barred(group: string, bot?: string): "mode" | "quiet" | "unknown" | null {
    try {
      const standing = groups.standing(group);
      if (standing?.is !== "active" || standing.mode !== "acts" || standing.readsSince === null || (bot !== undefined && standing.bots[0] !== bot)) return "mode";
      return groups.group(group)?.initiativePausedAt === null ? null : "quiet";
    } catch { return "unknown"; }
  }
  /** The presentation and what was said first, in the last hour, that left or may still leave. */
  const lately = (group: string): number[] => db.prepare("SELECT due_at AS at FROM outbox WHERE conversation = ? AND purpose = 'to-group' AND state != 'failed' AND due_at > ? ORDER BY due_at").all(group, now() - HOUR).map((row) => Number(row.at));

  return {
    /** `wait`: with no place left, it is put to leave when there is one, instead of being refused. */
    speak(group: string, bot: string, text: string, { wait = false } = {}): Spoken {
      const why = barred(group, bot) ?? (text.trim() ? null : "unknown");
      if (why) return { ok: false, why, afterMs: null };
      const said = lately(group);
      const afterMs = said.length >= MOST_AN_HOUR ? said[said.length - MOST_AN_HOUR]! + HOUR - now() : 0;
      if (afterMs && !wait) return { ok: false, why: "limit", afterMs };
      return { ok: true, id: enqueue({ conversation: group, purpose: "to-group", bot, about: INITIATIVE, text, waitsUntil: now() + afterMs + between() }) };
    },

    /** Asked as it leaves; null when it may. `written`: when it was put to leave. */
    mayLeave(group: string, written: number): { why: "no-permission"; at: null } | { why: "paced"; at: number | null } | null {
      if (barred(group)) return { why: "no-permission", at: null };
      if (now() - written >= HOUR) return { why: "paced", at: null };
      return limited(group) ? { why: "paced", at: now() + LIMITED_LOOK_MS } : null;
    },
  };
}
export type GroupPace = ReturnType<typeof createGroupPace>;
