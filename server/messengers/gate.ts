// Whether a message may leave, asked each time one is about to (spec, section 9). Security invariant: what was allowed
// when it was written counts for nothing here, and in doubt it stays.
import type { MessengerPermission } from "../../shared/messengers.ts";
import type { MessengerChannel, MessengerLink, Messengers } from "../identity/messengers.ts";
import { permissionGaps } from "./abilities.ts";
import type { MessengerDb } from "./db.ts";
import type { MessengerAbilities } from "./driver.ts";

/** Why something is said: an answer, a question of a bot's, a word of the server's own, or what a bot starts. */
export type Purpose = "reply" | "question" | "notice" | "notify-user" | "to-contact" | "to-group";
/** Said to someone who wrote, and expected by them. */
export const answers = (purpose: Purpose): boolean => purpose === "reply" || purpose === "question" || purpose === "notice";

export interface Leaving { conversation: string; purpose: Purpose; /** None: the server speaks. */ bot?: string; /** Whom it was written for; none: a contact, or a group. */ person?: string }
export type Kept = "channel-off" | "no-link" | "no-permission" | "blocked" | "not-owner" | "not-linked";
export type Leave = { ok: true; channel: string; link: MessengerLink | null; media: boolean } | { ok: false; why: Kept };

export interface GateDeps {
  store: Pick<MessengerDb, "db">;
  messengers: { channel(id: string): Pick<MessengerChannel, "id" | "on"> | null; linkFor: Messengers["linkFor"] };
  service(channel: string): { space: string; can: MessengerAbilities };
  personOf(space: string, ref: string): string | null;
}

const PERMISSION: Record<Exclude<Purpose, "to-group">, MessengerPermission> = {
  reply: "reply-direct", question: "reply-direct", notice: "reply-direct", "notify-user": "start-user", "to-contact": "write-contact",
};

export function createGate({ store: { db }, messengers, service, personOf }: GateDeps) {
  const no = (why: Kept): Leave => ({ ok: false, why });
  const placeOf = (conversation: string) => db.prepare("SELECT v.channel, v.kind, v.owner, v.pending, k.ref FROM conversations v LEFT JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(conversation);

  return {
    /** Who the conversation is with, while they are linked. */
    personIn(conversation: string): string | null {
      const place = placeOf(conversation);
      return place && typeof place.ref === "string" ? personOf(service(String(place.channel)).space, place.ref) : null;
    },

    mayLeave({ conversation, purpose, bot, person }: Leaving): Leave {
      const place = placeOf(conversation), channel = place ? messengers.channel(String(place.channel)) : null;
      if (!place || !channel?.on) return no("channel-off");
      const { space, can } = service(channel.id), direct = place.kind === "direct", ref = place.ref as string | null;

      let link: MessengerLink | null = null;
      if (bot !== undefined) {
        link = messengers.linkFor(channel.id, bot, person);
        if (!link) return no("no-link");
        const permission = direct && purpose !== "to-group" ? PERMISSION[purpose] : "groups";
        if (!link.permissions.includes(permission) || permissionGaps(can)[permission] || place.pending === 1) return no("no-permission");
        if (direct && answers(purpose) && person === undefined && !link.strangers) return no("no-permission");
      } else if (purpose !== "notice") return no("no-link");
      // The phone may have changed hands since this was written.
      if (person !== undefined && (ref === null || personOf(space, ref) !== person)) return no("not-linked");

      if (ref !== null) {
        const why = db.prepare("SELECT why FROM blocks WHERE channel = ? AND ref = ?").all(channel.id, ref).map((row) => row.why);
        if (why.includes("admin") || (why.length > 0 && !answers(purpose))) return no("blocked");
      }
      if (direct && bot !== undefined && place.owner !== bot && !(place.owner === null && !answers(purpose))) return no("not-owner");
      return { ok: true, channel: channel.id, link, media: link?.permissions.includes("media") ?? false };
    },
  };
}
export type Gate = ReturnType<typeof createGate>;
