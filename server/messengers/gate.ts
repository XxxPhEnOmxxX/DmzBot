// Whether a message may leave, asked each time one is about to (spec, section 9). Security invariant: what was allowed
// when it was written counts for nothing here, and in doubt it stays.
import type { MessengerPermission, StartWay } from "../../shared/messengers.ts";
import type { MessengerChannel, MessengerLink, Messengers } from "../identity/messengers.ts";
import { permissionGaps } from "./abilities.ts";
import type { Blocks } from "./blocks.ts";
import type { MessengerDb } from "./db.ts";
import type { MessengerAbilities } from "./driver.ts";
import type { Standing } from "./group-intake.ts";
import { INITIATIVE, type GroupPace } from "./group-pace.ts";
import { isPresentation, presentationOf } from "./group-presentation.ts";
import { ruleOf } from "./start-rule.ts";
import type { StartLimits, StartWait } from "./starts.ts";

/** Why something is said: an answer, a question of a bot's, a word of the server's own, or what a bot starts.
 * "reminder": the server says that something waits, where the service takes free words no more (outbox.ts). */
export type Purpose = "reply" | "question" | "notice" | "notify-user" | "to-contact" | "to-group" | "reminder";
/** Said to someone who wrote, and expected by them. To who asked for no more that is not enough (`answersAfter`). */
export const answers = (purpose: Purpose): boolean => purpose === "reply" || purpose === "question" || purpose === "notice";

export interface Leaving { conversation: string; purpose: Purpose; /** None: the server speaks. */ bot?: string; /** Whom it was written for; none: a contact, or a group. */ person?: string;
  /** When what it answers was received here (`received_at`); null or none: nobody there wrote for it to exist. */ answering?: number | null;
  /** Of what a bot starts, how it came to. */
  way?: StartWay;
  /** Its row of the outbox, while a bot starts with it and none of it began to leave: only then do the limits hold it. */
  start?: string;
  /** When it was written. */
  written?: number;
  /** A person at the keyboard wrote it (host/messenger-operator.ts). */
  byPerson?: true;
  /** A reply nobody there wrote for, to who last wrote there (host/messenger-notify.ts). */
  unprompted?: true;
  /** The message it is of the web, or what the server's own is (outbox.ts). */
  message?: string;
}
/** `blocked`: by an admin; `asked`: they asked for no more. */
export type Kept = "channel-off" | "no-link" | "no-permission" | "blocked" | "asked" | "not-owner" | "not-linked" | "other-account";
export type Leave = { ok: true; channel: string; link: MessengerLink | null; media: boolean } | { ok: false; why: Kept } | { ok: false; why: StartWait | "paced"; /** When to ask again; null: it never may. */ at: number | null };

export interface GateDeps {
  store: Pick<MessengerDb, "db">;
  blocks: Pick<Blocks, "standing" | "keptFromPeople">;
  messengers: { channel(id: string): Pick<MessengerChannel, "id" | "on"> | null; linkFor: Messengers["linkFor"] };
  service(channel: string): { space: string; can: MessengerAbilities };
  /** Who an identity speaks for on the channel now. */
  personOf(channel: string, space: string, ref: string): string | null;
  /** Whether that was in the time of the account the channel had before (accounts.ts). */
  accountBefore(channel: string, at: number): boolean;
  startWaits: StartLimits["waits"];
  /** Which bots are let into a group now. Without it none is. */
  groups?: { standing(conversation: string): Standing | null };
  /** Whether what a bot said first in a group may still leave (group-pace.ts). Without it none does. */
  initiative?: GroupPace["mayLeave"];
  /** Whether this person may use the bot now. */
  uses(person: string, bot: string): boolean;
  /** Whether this bot has a matter open there, which is answered also where the link takes nobody unknown (matters.ts). */
  matter?(conversation: string, bot: string): boolean;
}

const PERMISSION: Record<Exclude<Purpose, "to-group" | "reminder">, MessengerPermission> = {
  reply: "reply-direct", question: "reply-direct", notice: "reply-direct", "notify-user": "start-user", "to-contact": "write-contact",
};

/** Security invariant: a purpose is only a name, and a turn the server woke has questions and answers too. The server's own
 * word may be about the very message that asked for no more. */
const answersAfter = (stopped: number, { purpose, bot, answering }: Leaving): boolean =>
  answers(purpose) && typeof answering === "number" && (answering > stopped || (answering === stopped && bot === undefined));

export function createGate({ store: { db }, blocks, messengers, service, personOf, accountBefore, startWaits, groups, initiative, uses, matter }: GateDeps) {
  const no = (why: Kept): Leave => ({ ok: false, why });
  const placeOf = (conversation: string) => db.prepare("SELECT v.channel, v.kind, v.owner, v.contact, k.ref FROM conversations v LEFT JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(conversation);

  /** Security: one whose standing cannot be read has let nobody in. */
  function letIn(group: string): readonly string[] {
    try {
      const standing = groups?.standing(group);
      return standing?.is === "active" ? standing.bots : [];
    } catch { return []; }
  }

  return {
    /** Who the conversation is with, while they are linked. */
    personIn(conversation: string): string | null {
      const place = placeOf(conversation);
      return place && typeof place.ref === "string" ? personOf(String(place.channel), service(String(place.channel)).space, place.ref) : null;
    },

    /** Whether what a connection sent as `id` may go again to who could not read it. To who asked for no more goes only
     * what answered them, which they had been given already. */
    mayResend(channel: string, id: string): boolean {
      const [, row] = /^(.+)-\d+$/.exec(id) ?? [];
      const went = row === undefined ? undefined : db.prepare("SELECT o.person, o.purpose, o.answering, o.created_at AS at, v.contact, k.ref FROM outbox o JOIN conversations v ON v.id = o.conversation LEFT JOIN contacts k ON k.id = v.contact WHERE o.id = ? AND v.channel = ?").get(row, channel);
      if (!went || accountBefore(channel, Number(went.at))) return false;
      const ref = went.ref as string | null;
      if (went.person !== null && (ref === null || personOf(channel, service(channel).space, ref) !== went.person)) return false;
      if (ref === null) return true;
      const { asked, admin } = blocks.standing(channel, String(went.contact));
      return !admin && (asked === null || (answers(went.purpose as Purpose) && went.answering !== null));
    },

    mayLeave(leaving: Leaving): Leave {
      const { conversation, purpose, bot, person } = leaving;
      const place = placeOf(conversation), channel = place ? messengers.channel(String(place.channel)) : null;
      if (!place || !channel?.on) return no("channel-off");
      if (leaving.written !== undefined && accountBefore(channel.id, leaving.written)) return no("other-account");
      const { space, can } = service(channel.id), direct = place.kind === "direct", ref = place.ref as string | null;

      const inside = direct ? null : letIn(conversation);
      if (inside && !(bot === undefined ? inside.length : inside.includes(bot))) return no("no-permission");
      // What the bot says of how it takes part in a group no longer holds once the mode is another.
      const stands = inside && isPresentation(leaving.message) ? groups?.standing(conversation) : null;
      if (stands?.is === "active" && (stands.mode === "called" || leaving.message !== presentationOf(stands.mode))) return no("no-permission");

      let link: MessengerLink | null = null;
      if (bot !== undefined) {
        link = messengers.linkFor(channel.id, bot, person);
        if (!link) return no("no-link");
        // A reminder is a start: it takes what writing first to that kind of person takes, and no way of starting.
        const permission = !direct || purpose === "to-group" ? "groups" : purpose === "reminder" ? (person === undefined ? "write-contact" : "start-user") : PERMISSION[purpose];
        if (!link.permissions.includes(permission) || permissionGaps(can)[permission]) return no("no-permission");
        // What started with nobody knows whom behind does not leave.
        if (direct && !answers(purpose) && purpose !== "reminder" && !(leaving.way && ruleOf(link).ways.includes(leaving.way))) return no("no-permission");
        // It may have waited a night.
        if ((purpose === "notify-user" || purpose === "reminder" || leaving.unprompted) && person !== undefined && !uses(person, bot)) return no("no-permission");
        if (direct && answers(purpose) && person === undefined && !link.strangers && !matter?.(conversation, bot)) return no("no-permission");
      } else if (purpose !== "notice") return no("no-link");
      // The phone may have changed hands since this was written.
      if (person !== undefined && (ref === null || personOf(channel.id, space, ref) !== person)) return no("not-linked");

      if (ref !== null) {
        const { asked, admin } = blocks.standing(channel.id, String(place.contact));
        if (admin) return no("blocked");
        if (asked !== null && !answersAfter(asked, leaving)) return no("asked");
        // It may have waited past the day their writing again gave.
        if (leaving.byPerson && blocks.keptFromPeople(channel.id, String(place.contact))) return no("asked");
      }
      if (direct && bot !== undefined && place.owner !== bot && !(place.owner === null && !answers(purpose))) return no("not-owner");
      const early = purpose === "to-group" && leaving.message === INITIATIVE ? initiative ? initiative(conversation, leaving.written ?? 0) : { why: "no-permission" as const, at: null } : null;
      if (early) return early.why === "paced" ? { ok: false, ...early } : no(early.why);
      const waits = leaving.start !== undefined && link ? startWaits(leaving.start, link) : null;
      if (waits) return { ok: false, ...waits };
      return { ok: true, channel: channel.id, link, media: link?.permissions.includes("media") ?? false };
    },
  };
}
export type Gate = ReturnType<typeof createGate>;
