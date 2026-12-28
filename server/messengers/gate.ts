// Whether a message may leave, asked each time one is about to (spec, section 9). Security invariant: what was allowed
// when it was written counts for nothing here, and in doubt it stays.
import type { MessengerPermission } from "../../shared/messengers.ts";
import type { MessengerChannel, MessengerLink, Messengers } from "../identity/messengers.ts";
import { permissionGaps } from "./abilities.ts";
import type { MessengerDb } from "./db.ts";
import type { MessengerAbilities } from "./driver.ts";

/** Why something is said: an answer, a question of a bot's, a word of the server's own, or what a bot starts. */
export type Purpose = "reply" | "question" | "notice" | "notify-user" | "to-contact" | "to-group";
/** Said to someone who wrote, and expected by them. To who asked for no more that is not enough (`answersAfter`). */
export const answers = (purpose: Purpose): boolean => purpose === "reply" || purpose === "question" || purpose === "notice";

export interface Leaving { conversation: string; purpose: Purpose; /** None: the server speaks. */ bot?: string; /** Whom it was written for; none: a contact, or a group. */ person?: string;
  /** When what it answers was received here (`received_at`); null or none: nobody there wrote for it to exist. */ answering?: number | null;
  /** When it was written. */
  written?: number;
}
export type Kept = "channel-off" | "no-link" | "no-permission" | "blocked" | "not-owner" | "not-linked" | "other-account";
export type Leave = { ok: true; channel: string; link: MessengerLink | null; media: boolean } | { ok: false; why: Kept };

export interface GateDeps {
  store: Pick<MessengerDb, "db">;
  messengers: { channel(id: string): Pick<MessengerChannel, "id" | "on"> | null; linkFor: Messengers["linkFor"] };
  service(channel: string): { space: string; can: MessengerAbilities };
  /** Who an identity speaks for on the channel now. */
  personOf(channel: string, space: string, ref: string): string | null;
  /** Whether that was in the time of the account the channel had before (accounts.ts). */
  accountBefore(channel: string, at: number): boolean;
}

const PERMISSION: Record<Exclude<Purpose, "to-group">, MessengerPermission> = {
  reply: "reply-direct", question: "reply-direct", notice: "reply-direct", "notify-user": "start-user", "to-contact": "write-contact",
};

/** Security invariant: a purpose is only a name, and a turn the server woke has questions and answers too. The server's own
 * word may be about the very message that asked for no more. */
const answersAfter = (stopped: number, { purpose, bot, answering }: Leaving): boolean =>
  answers(purpose) && typeof answering === "number" && (answering > stopped || (answering === stopped && bot === undefined));

export function createGate({ store: { db }, messengers, service, personOf, accountBefore }: GateDeps) {
  const no = (why: Kept): Leave => ({ ok: false, why });
  const placeOf = (conversation: string) => db.prepare("SELECT v.channel, v.kind, v.owner, v.pending, k.ref FROM conversations v LEFT JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(conversation);

  /** When they asked for no more; null: they did not. The one place that says how far that reaches: this channel. */
  const stoppedAt = (channel: string, ref: string): number | null =>
    (db.prepare("SELECT at FROM blocks WHERE channel = ? AND ref = ? AND why = 'asked'").get(channel, ref)?.at as number | undefined) ?? null;
  const barred = (channel: string, ref: string): boolean => db.prepare("SELECT 1 FROM blocks WHERE channel = ? AND ref = ? AND why = 'admin'").get(channel, ref) !== undefined;

  return {
    /** Who the conversation is with, while they are linked. */
    personIn(conversation: string): string | null {
      const place = placeOf(conversation);
      return place && typeof place.ref === "string" ? personOf(String(place.channel), service(String(place.channel)).space, place.ref) : null;
    },

    /** Whether what a connection sent as `id` may go again to who could not read it. Once it is settled its row no longer
     * says what it answered, so to who asked for no more goes only what left after they did, which was an answer. */
    mayResend(channel: string, id: string): boolean {
      const [, row] = /^(.+)-\d+$/.exec(id) ?? [];
      const went = row === undefined ? undefined : db.prepare("SELECT o.person, o.created_at AS at, k.ref FROM outbox o JOIN conversations v ON v.id = o.conversation LEFT JOIN contacts k ON k.id = v.contact WHERE o.id = ? AND v.channel = ?").get(row, channel);
      if (!went || accountBefore(channel, Number(went.at))) return false;
      const ref = went.ref as string | null;
      if (went.person !== null && (ref === null || personOf(channel, service(channel).space, ref) !== went.person)) return false;
      if (ref === null) return true;
      const stopped = stoppedAt(channel, ref);
      return !barred(channel, ref) && (stopped === null || Number(went.at) >= stopped);
    },

    mayLeave(leaving: Leaving): Leave {
      const { conversation, purpose, bot, person } = leaving;
      const place = placeOf(conversation), channel = place ? messengers.channel(String(place.channel)) : null;
      if (!place || !channel?.on) return no("channel-off");
      if (leaving.written !== undefined && accountBefore(channel.id, leaving.written)) return no("other-account");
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
      if (person !== undefined && (ref === null || personOf(channel.id, space, ref) !== person)) return no("not-linked");

      if (ref !== null) {
        const stopped = stoppedAt(channel.id, ref);
        if (barred(channel.id, ref) || (stopped !== null && !answersAfter(stopped, leaving))) return no("blocked");
      }
      if (direct && bot !== undefined && place.owner !== bot && !(place.owner === null && !answers(purpose))) return no("not-owner");
      return { ok: true, channel: channel.id, link, media: link?.permissions.includes("media") ?? false };
    },
  };
}
export type Gate = ReturnType<typeof createGate>;
