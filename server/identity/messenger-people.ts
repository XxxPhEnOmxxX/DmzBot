// Whose identity at a messaging service is whose (ADR 0035): the only module that opens `messenger_people`,
// `messenger_codes` and `messenger_renames`. An identity becomes a person's by a code they asked for on the web and confirm there, by an
// invitation mailed to them, or by the hand of who manages the channels.
// Security invariants: six digits can be guessed by whoever writes to the channel, so a code sent links nobody until its
// person says yes to the name shown, and neither does an invitation opened, since a link can be forwarded; nobody is linked without having proven their e-mail; an identity is one person's,
// and who asks is not told whose; codes, tokens, ids, phones and names are kept only as keyed references or sealed.
import { randomBytes, randomInt, randomUUID } from "node:crypto";

import type { MessengerRef, Sender } from "../messengers/driver.ts";
import type { Seal } from "../messengers/seal.ts";
import { openSender, sealSender } from "../messengers/sender.ts";
import { studioChanged } from "../studio/live.ts";
import { appendAudit } from "./audit.ts";
import { createAttempts, type IdentityContext } from "./attempts.ts";
import { withTransaction } from "./db.ts";
import { authorityOf, holds } from "./delegation.ts";
import { emailProven, proveEmail } from "./email-proofs.ts";
import { channelNamed, MessengerError, type MessengerChannel, type MessengerRefusal, type Messengers } from "./messengers.ts";
import { getPerson, refusalOn } from "./people.ts";

const CODE_TTL_MS = 10 * 60_000;
const INVITE_TTL_MS = 72 * 3_600_000;
/** How long an invitation someone opened waits for the yes on the web. */
const YES_TTL_MS = 24 * 3_600_000;
const WINDOW_MS = 10 * 60_000;
const SENDER_TRIES = 5;
const CHANNEL_TRIES = 30;
const EMAIL_TRIES = 5;
const EMAIL_WAIT_MS = 60_000;
/** What stands where a channel does in the reference of a code sent by e-mail. */
const BY_EMAIL = "e-mail";

export interface MessengerPeopleDeps extends Seal {
  messengers: Pick<Messengers, "channel" | "channels" | "linksOf" | "linkFor" | "botOf" | "mayManage" | "maySee">;
  /** What the connection of a channel says of it: where its people's ids are theirs alone, and the address that opens the
   * conversation with a code or token ready, when it knows one. */
  service(channel: MessengerRef): { space: string; link(code: string): string | null };
  /** Whether the person may use the bot now. */
  uses(personId: string, botId: string): boolean;
  /** Tells the person, on the web, that an account was linked to them. */
  tell?(personId: string, news: { how: LinkedHow; channel: string }): void;
  /** Tells the person, on the web, that their yes is waited for: someone opened their invitation, or wrote from an account
   * of theirs to a channel that is of another account since. */
  ask?(personId: string, news: { channel: string; how: "invite" | "again" }): void;
  /** Tells the person, on the web, that who manages the channel undid their link: `channels` are all those it was of. */
  untell?(personId: string, news: { channel: string; channels: string[] }): void;
  /** No account of the person's is left on the channel: what was waiting for them there ends. */
  unlinked?(personId: string, channelId: string): void;
  /** Gives the sender's conversation on the channel to the bot of the invitation. */
  give?(channelId: string, ref: string, bot: string): void;
  /** Who has to say again that an identity is theirs, since the channel became of another account (messengers/accounts.ts).
   * `since`: when it was linked. */
  accounts: { waits(channelId: string, ref: string, since: number): boolean; confirm(channelId: string, ref: string): void };
  /** The person said whether an identity that changed is theirs: what waited for them goes on, or never does. */
  renamed?(channelId: string, toRef: string): void;
  /** Which of these are of someone who is a contact of the channel. */
  contactsAmong(channelId: string, refs: readonly string[]): ReadonlySet<string>;
}

export type LinkedHow = "code" | "invite" | "hand";
/** `none`: it is no code of this channel, so it is an ordinary message. */
export type Offer = "offered" | "limit" | "none";
/** `invited`: it waits for its person's yes on the web. `bot`: whom the invitation gives the conversation to. `ref`: the sender, in their identity space. */
export type Accepted = { is: "linked"; person: string; bot: string | null; ref: string } | { is: "invited" } | { is: "taken" };
/** `email`: a code went to the person's address, and has to come with the next try. */
export type Confirmed = { is: "linked"; id: string } | { is: "email"; until: number };

export interface MyMessengers {
  linked: { id: string; name: string | null; how: LinkedHow; at: number; channels: string[] }[];
  /** The codes still open, the invitations someone opened, and the accounts to confirm again. `from` is who sent it, for the person to say whether it
   * was them; `by` who invited them; `at` when it was asked for or opened; `kind` and `name` of the channel. */
  codes: { id: string; channel: string; kind: string | null; name: string | null; at: number; until: number; how: "code" | "invite" | "again"; by?: string; from: { name: string | null; phoneEnd: string | null } | null }[];
  /** `again`: linked, and to be confirmed again by every account of theirs there. `asked`: whoever invited them to the
   * server asked for it, and it is not linked. */
  channels: { id: string; name: string; kind: string; linked: boolean; again?: true; asked?: true }[];
}

const refuse = (code: MessengerRefusal): never => { throw new MessengerError(code); };
const sixDigits = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** People copy a code with a space in the middle. */
const codeIn = (text: string): string | null => {
  const found = /^(\d{3})[ -]?(\d{3})$/.exec(text.trim());
  return found && `${found[1]}${found[2]}`;
};

type Row = Record<string, unknown>;

/** `askedFor`: the channels the person's invitation to the server asked for (arrivals.ts). */
export function createMessengerPeople(context: IdentityContext, deps: MessengerPeopleDeps, askedFor: (personId: string) => readonly string[]) {
  const { db, now, send, sendWaited } = createAttempts(context);
  const { messengers, service, uses, refOf } = deps;

  const active = (personId: string) => {
    const person = getPerson(db, personId);
    return person?.state === "active" ? person : null;
  };
  const holder = (space: string, ref: string): string | null =>
    (db.prepare("SELECT person_id FROM messenger_people WHERE space = ? AND ref = ?").get(space, ref)?.person_id as string | undefined) ?? null;
  /** Whose it is, when they have to say so again on that channel. */
  const waitsAgain = (channelId: string, space: string, ref: string): string | null => {
    const row = db.prepare("SELECT person_id, created_at FROM messenger_people WHERE space = ? AND ref = ?").get(space, ref);
    return row && deps.accounts.waits(channelId, ref, Number(row.created_at)) ? String(row.person_id) : null;
  };
  const senderWaits = (row: Row, personId: string): boolean => row.sender_ref !== null && waitsAgain(String(row.channel), String(row.sender_space), String(row.sender_ref)) === personId;
  const codeRef = (scope: string, code: string) => refOf(`code/${scope}`, code);

  /** An identity the service says is now another, and whose person has not said yes: it goes from one reference to the other. */
  const changeOf = (space: string, ref: string): Row | null =>
    db.prepare("SELECT from_ref, to_ref, person_id, channel, sealed, at FROM messenger_renames WHERE space = ? AND (from_ref = ? OR to_ref = ?)").get(space, ref, ref) ?? null;
  const changedFrom = (space: string, ref: string): Row | null => db.prepare("SELECT from_ref, person_id, at FROM messenger_renames WHERE space = ? AND to_ref = ?").get(space, ref) ?? null;
  const sealedAs = (space: string, toRef: string) => `rename/${space}/${toRef}`;
  const dropChange = (space: string, toRef: string): void => { db.prepare("DELETE FROM messenger_renames WHERE space = ? AND to_ref = ?").run(space, toRef); };

  /** Whether what the channel lacks to answer this active person is their own bot, which is made when they first come in. */
  const neverIn = (channel: MessengerChannel, personId: string): boolean => messengers.linksOf(channel.id).some((link) => messengers.botOf(link, personId) === null);
  /** Whether some bot on the channel answers this person. */
  const serves = (channel: MessengerChannel, personId: string): boolean => (channel.owner === null || channel.owner === personId)
    && messengers.linksOf(channel.id).some((link) => {
      const bot = messengers.botOf(link, personId);
      return bot !== null && uses(personId, bot) && messengers.linkFor(channel.id, bot, personId) !== null;
    });

  /** One more try inside ten minutes. False when they are spent. */
  function spend(key: string, limit: number): boolean {
    const at = now(), row = db.prepare("SELECT failures, window_started_at AS since FROM throttles WHERE key = ?").get(key);
    const live = row !== undefined && at - Number(row.since) < WINDOW_MS, tries = live ? Number(row.failures) : 0;
    if (tries >= limit) return false;
    db.prepare(`INSERT INTO throttles (key, failures, window_started_at, last_failure_at, blocked_until) VALUES (?, ?, ?, ?, NULL)
      ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, window_started_at = excluded.window_started_at, last_failure_at = excluded.last_failure_at`)
      .run(key, tries + 1, live ? Number(row.since) : at, at);
    return true;
  }

  function newCode(row: { kind: "link" | "invite" | "email"; person: string; channel: string | null; bot?: string; by: string; ttl: number; attempts?: number; beside?: true }, make: () => string) {
    const at = now(), id = randomUUID(), until = at + row.ttl;
    db.prepare("DELETE FROM messenger_codes WHERE expires_at <= ? OR (? = 0 AND used_at IS NULL AND person_id = ? AND kind = ? AND channel IS ?)").run(at, row.beside ? 1 : 0, row.person, row.kind, row.channel);
    const taken = db.prepare("SELECT 1 FROM messenger_codes WHERE channel IS ? AND code_ref = ? AND used_at IS NULL");
    let code: string, ref: string;
    do {
      code = make();
      // By e-mail it is looked up by its person, so two people may have the same one.
      ref = codeRef(row.channel ?? `${BY_EMAIL}/${id}`, code);
    } while (taken.get(row.channel, ref));
    db.prepare("INSERT INTO messenger_codes (id, kind, person_id, channel, bot_id, code_ref, attempts, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, row.kind, row.person, row.channel, row.bot ?? null, ref, row.attempts ?? 0, row.by, at, until);
    return { id, code, until };
  }

  /** The person's identity from here on. Says the id of the link, the same one when it was theirs already. */
  function bind(by: string, personId: string, space: string, sender: Sender, how: LinkedHow, channel: MessengerChannel): { id: string; tell(): void } {
    // Security: tomorrow the id is nobody's, and what the service tells of them may be of someone else.
    if (sender.passing) refuse("passing");
    const ref = refOf(space, sender.id), had = db.prepare("SELECT id, person_id FROM messenger_people WHERE space = ? AND ref = ?").get(space, ref);
    const kindRef = refOf(`kind/${channel.kind}`, sender.id);
    if (had) {
      if (had.person_id !== personId) return refuse("taken");
      db.prepare("UPDATE messenger_people SET kind_ref = ? WHERE id = ? AND kind_ref IS NULL").run(kindRef, String(had.id));
      return { id: String(had.id), tell: () => undefined };
    }
    // Security: a channel may have a space of its own, and the account is still one person's across its kind.
    if (db.prepare("SELECT 1 FROM messenger_people WHERE kind_ref = ? AND person_id <> ?").get(kindRef, personId)) refuse("taken");
    const id = randomUUID();
    db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at, kind_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, space, ref, personId, sealSender(deps, "person", id, sender), how, by, now(), kindRef);
    deps.accounts.confirm(channel.id, ref);
    appendAudit(db, { actor: by, event: "agents.messenger-person-linked", target: personId, details: { ...channelNamed(channel), how } }, now());
    return {
      id,
      tell() {
        send("messenger-linked", getPerson(db, personId)!, { channel: channel.name });
        deps.tell?.(personId, { how, channel: channel.name });
      },
    };
  }

  /** What the person has to do about their e-mail first, or null when it is proven. */
  async function askEmail(personId: string): Promise<Confirmed & { is: "email" }> {
    const person = active(personId) ?? refuse("missing"), at = now();
    const last = db.prepare("SELECT id, attempts, created_at AS sent, expires_at AS until FROM messenger_codes WHERE person_id = ? AND kind = 'email' AND used_at IS NULL AND expires_at > ?").get(personId, at);
    if (last && Number(last.attempts) >= EMAIL_TRIES) refuse("limit");
    if (last && at - Number(last.sent) < EMAIL_WAIT_MS) return { is: "email", until: Number(last.until) };
    // The tries go on: asking for another code must not buy more guesses.
    const made = withTransaction(db, () => newCode({ kind: "email", person: personId, channel: null, by: personId, ttl: CODE_TTL_MS, attempts: Number(last?.attempts ?? 0) }, sixDigits));
    if (await sendWaited("messenger-code", person, { code: made.code }, made.until)) return { is: "email", until: made.until };
    // Back-dated rather than deleted, so the tries stand and another can go at once.
    db.prepare("UPDATE messenger_codes SET created_at = ? WHERE id = ?").run(at - EMAIL_WAIT_MS, made.id);
    return refuse("mail");
  }

  /** The try is counted before the code is looked at. */
  function checkEmail(personId: string, code: string): "ok" | MessengerRefusal {
    return withTransaction(db, () => {
      const row = db.prepare("UPDATE messenger_codes SET attempts = attempts + 1 WHERE person_id = ? AND kind = 'email' AND used_at IS NULL AND expires_at > ? RETURNING id, attempts, code_ref AS ref").get(personId, now());
      if (!row) return "code";
      if (Number(row.attempts) > EMAIL_TRIES) return "limit";
      if (row.ref !== codeRef(`${BY_EMAIL}/${String(row.id)}`, code)) return "wrong";
      db.prepare("UPDATE messenger_codes SET used_at = ? WHERE id = ?").run(now(), String(row.id));
      proveEmail(db, personId, "code", now());
      return "ok";
    });
  }

  const openCode = (personId: string, codeId: string): Row | null =>
    db.prepare("SELECT * FROM messenger_codes WHERE id = ? AND person_id = ? AND kind IN ('link', 'invite') AND used_at IS NULL AND offered_at IS NOT NULL AND expires_at > ?").get(codeId, personId, now()) ?? null;

  /** Security: whose it is, which is not yet that it may speak for them on a channel (`speaks`). */
  const personOf = (space: string, ref: string): string | null => {
    const found = holder(space, ref);
    return found !== null && active(found) ? found : null;
  };

  /** `through`: the channel whose administration undid it. */
  function undo(by: string, id: string, through?: MessengerChannel): void {
    const row = db.prepare("DELETE FROM messenger_people WHERE id = ? RETURNING person_id, space, ref").get(id)!, personId = String(row.person_id);
    for (const open of db.prepare("DELETE FROM messenger_renames WHERE space = ? AND from_ref = ? RETURNING to_ref").all(row.space!, row.ref!)) {
      db.prepare("DELETE FROM messenger_codes WHERE person_id = ? AND kind = 'link' AND sender_space = ? AND sender_ref = ? AND used_at IS NULL").run(personId, row.space!, open.to_ref!);
    }
    // A yes still waited for would link it again.
    db.prepare("DELETE FROM messenger_codes WHERE person_id = ? AND kind IN ('link', 'invite') AND sender_space = ? AND sender_ref = ? AND used_at IS NULL").run(personId, row.space!, row.ref!);
    appendAudit(db, { actor: by, event: "agents.messenger-person-unlinked", target: personId, ...(through && { details: channelNamed(through) }) }, now());
  }

  /** The link of the old id ends, and what was asked about the new one is over. */
  function endChange(space: string, toRef: string, by: string): void {
    const change = changedFrom(space, toRef);
    if (!change) return;
    const old = db.prepare("SELECT id FROM messenger_people WHERE space = ? AND ref = ? AND person_id = ?").get(space, String(change.from_ref), String(change.person_id));
    dropChange(space, toRef);
    db.prepare("DELETE FROM messenger_codes WHERE person_id = ? AND kind = 'link' AND sender_space = ? AND sender_ref = ? AND used_at IS NULL").run(String(change.person_id), space, toRef);
    if (old) undo(by, String(old.id));
  }

  /** Asks the person of an open change on the web, once. */
  function askRename(channelId: string, toId: string): boolean {
    const channel = messengers.channel(channelId);
    if (!channel) return false;
    const { space } = service(channel), toRef = refOf(space, toId);
    const asked = withTransaction(db, () => {
      const change = db.prepare("SELECT person_id, sealed, at FROM messenger_renames WHERE space = ? AND to_ref = ?").get(space, toRef);
      if (!change || !active(String(change.person_id))) return null;
      const personId = String(change.person_id), ttl = Number(change.at) + YES_TTL_MS - now();
      const sender = openSender(deps, "person", sealedAs(space, toRef), change.sealed as Uint8Array);
      if (!sender || ttl <= 0 || db.prepare("SELECT 1 FROM messenger_codes WHERE kind = 'link' AND used_at IS NULL AND person_id = ? AND sender_space = ? AND sender_ref = ? AND expires_at > ?").get(personId, space, toRef, now())) return null;
      // Nobody is told the code: it is only there to be said yes or no to.
      const { id } = newCode({ kind: "link", person: personId, channel: channelId, by: personId, ttl, beside: true }, () => randomBytes(16).toString("base64url"));
      db.prepare("UPDATE messenger_codes SET sender_space = ?, sender_ref = ?, sender_sealed = ?, offered_at = ? WHERE id = ?").run(space, toRef, sealSender(deps, "person", id, sender), now(), id);
      return personId;
    });
    if (asked !== null) deps.ask?.(asked, { channel: channel.name, how: "again" });
    return asked !== null;
  }

  /** The channels an account of the person's in that space is of. */
  const channelsIn = (personId: string, space: string): MessengerChannel[] =>
    messengers.channels().filter((channel) => channel.on && serves(channel, personId) && service(channel).space === space);

  return {
    personOf,
    askRename,

    /** The service says an identity is now another. Null when it is nobody's, so there is nothing to ask. Security: from
     * here until its person says yes, neither id speaks for them. */
    renamed(channelId: string, fromId: string, to: Sender): string | null {
      const channel = messengers.channel(channelId);
      if (!channel || to.passing || fromId === to.id) return null;
      const { space } = service(channel), fromRef = refOf(space, fromId), toRef = refOf(space, to.id), sealed = sealSender(deps, "person", sealedAs(space, toRef), to);
      return withTransaction(db, () => {
        const said = changedFrom(space, toRef);
        if (said) return String(said.person_id);
        // A second change before the yes: the question is about the latest, and the old link is the same.
        const open = changedFrom(space, fromRef), personId = open ? String(open.person_id) : holder(space, fromRef), first = open ? String(open.from_ref) : fromRef;
        if (personId === null || !active(personId) || holder(space, toRef) !== null) return null;
        if (open) {
          dropChange(space, fromRef);
          db.prepare("DELETE FROM messenger_codes WHERE person_id = ? AND kind = 'link' AND sender_space = ? AND sender_ref = ? AND used_at IS NULL").run(personId, space, fromRef);
        }
        db.prepare("INSERT INTO messenger_renames (space, from_ref, to_ref, person_id, channel, sealed, at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(space, first, toRef, personId, channelId, sealed, now());
        return personId;
      });
    },

    /** The changes still waiting for their yes, with what it takes to finish one a stop of the server cut short. */
    openRenames(): { channel: string; fromRef: string; to: Sender; person: string }[] {
      return db.prepare("SELECT space, from_ref, to_ref, person_id, channel, sealed FROM messenger_renames ORDER BY at, rowid").all().flatMap((row) => {
        const to = openSender(deps, "person", sealedAs(String(row.space), String(row.to_ref)), row.sealed as Uint8Array);
        return to ? [{ channel: String(row.channel), fromRef: String(row.from_ref), to, person: String(row.person_id) }] : [];
      });
    },

    /** Those nobody answered in a day: the old id is theirs no more, and the new one never was. */
    expireRenames(): { channel: string; toRef: string }[] {
      return withTransaction(db, () => db.prepare("SELECT space, to_ref, person_id, channel FROM messenger_renames WHERE at <= ?").all(now() - YES_TTL_MS).map((row) => {
        endChange(String(row.space), String(row.to_ref), String(row.person_id));
        return { channel: String(row.channel), toRef: String(row.to_ref) };
      }));
    },

    /** What the person is known by, wherever they were linked. */
    refsOf: (personId: string): { space: string; ref: string }[] =>
      db.prepare("SELECT space, ref FROM messenger_people WHERE person_id = ? ORDER BY created_at, rowid").all(personId).map(({ space, ref }) => ({ space: String(space), ref: String(ref) })),

    /** Who it speaks for on the channel. Read at every message: a disabled person is nobody at once. */
    speaks: (channelId: string, space: string, ref: string): string | null => (waitsAgain(channelId, space, ref) === null && !changeOf(space, ref) ? personOf(space, ref) : null),

    /** The references of whoever speaks for this person on the channel now; none when they are linked to nobody there. */
    speakingFor(channelId: string, personId: string): string[] {
      const channel = messengers.channel(channelId);
      if (!channel || !active(personId)) return [];
      const { space } = service(channel);
      return db.prepare("SELECT ref FROM messenger_people WHERE person_id = ? AND space = ?").all(personId, space).map(({ ref }) => String(ref)).filter((ref) => waitsAgain(channelId, space, ref) === null && !changeOf(space, ref));
    },

    /** They wrote to a channel that is of another account since they were linked: their person is asked on the web, once
     * until the answer or the end of the day. Null when there is nothing to ask. */
    askAgain(channelId: string, sender: Sender): "asked" | "waits" | null {
      const channel = messengers.channel(channelId);
      if (!channel) return null;
      const { space } = service(channel), ref = refOf(space, sender.id), personId = waitsAgain(channelId, space, ref);
      // A new id with its question still to be made: it is made, and they are answered meanwhile as anyone unknown.
      if (changedFrom(space, ref)) {
        askRename(channelId, sender.id);
        return null;
      }
      if (personId === null || !active(personId)) return null;
      const asked = withTransaction(db, () => {
        if (db.prepare("SELECT 1 FROM messenger_codes WHERE channel = ? AND kind = 'link' AND used_at IS NULL AND person_id = ? AND sender_space = ? AND sender_ref = ? AND expires_at > ?").get(channelId, personId, space, ref, now())) return false;
        // Nobody is told the code: it is only there to be said yes or no to.
        const { id } = newCode({ kind: "link", person: personId, channel: channelId, by: personId, ttl: YES_TTL_MS, beside: true }, () => randomBytes(16).toString("base64url"));
        db.prepare("UPDATE messenger_codes SET sender_space = ?, sender_ref = ?, sender_sealed = ?, offered_at = ? WHERE id = ?").run(space, ref, sealSender(deps, "person", id, sender), now(), id);
        return true;
      });
      if (!asked) return "waits";
      studioChanged();
      deps.ask?.(personId, { channel: channel.name, how: "again" });
      return "asked";
    },

    emailProven: (personId: string): boolean => emailProven(db, personId),

    startCode(personId: string, channelId: string): { id: string; code: string; link: string | null; until: number } {
      const channel = messengers.channel(channelId);
      if (!channel || !active(personId) || !serves(channel, personId)) return refuse("missing");
      if (!channel.on) refuse("off");
      const made = withTransaction(db, () => newCode({ kind: "link", person: personId, channel: channelId, by: personId, ttl: CODE_TTL_MS }, sixDigits));
      return { id: made.id, code: made.code, link: service(channel).link(made.code), until: made.until };
    },

    /** A message that may be a code. The first to send the right one is who its person is asked about: a second never
     * takes their place, or the yes could be to someone else than was shown. */
    offerCode(channelId: string, sender: Sender, text: string): Offer {
      const code = codeIn(text), channel = messengers.channel(channelId);
      if (code === null || !channel || sender.passing) return "none";
      const { space } = service(channel), ref = refOf(space, sender.id);
      return withTransaction(db, () => {
        // With no code open there is nothing to guess, and six digits are an ordinary answer.
        if (!db.prepare("SELECT 1 FROM messenger_codes WHERE channel = ? AND kind = 'link' AND used_at IS NULL AND expires_at > ?").get(channelId, now())) return "none";
        if (!spend(`messenger-sender:${channelId}:${ref}`, SENDER_TRIES) || !spend(`messenger-channel:${channelId}`, CHANNEL_TRIES)) return "limit";
        const row = db.prepare("SELECT id, sender_ref, sender_space FROM messenger_codes WHERE channel = ? AND code_ref = ? AND kind = 'link' AND used_at IS NULL AND expires_at > ?")
          .get(channelId, codeRef(channelId, code), now());
        if (!row || (row.sender_ref !== null && (row.sender_ref !== ref || row.sender_space !== space))) return "none";
        db.prepare("UPDATE messenger_codes SET sender_space = ?, sender_ref = ?, sender_sealed = ?, offered_at = ? WHERE id = ?")
          .run(space, ref, sealSender(deps, "person", String(row.id), sender), now(), String(row.id));
        studioChanged();
        return "offered";
      });
    },

    async confirmCode(personId: string, codeId: string, emailCode?: string): Promise<Confirmed> {
      if (!active(personId)) return refuse("code");
      const asked = openCode(personId, codeId);
      if (!asked) {
        // Said yes to already, perhaps in another tab: the same answer while the link stands.
        const linked = db.prepare("SELECT p.id FROM messenger_codes c JOIN messenger_people p ON p.space = c.sender_space AND p.ref = c.sender_ref AND p.person_id = c.person_id WHERE c.id = ? AND c.person_id = ? AND c.kind IN ('link', 'invite') AND c.used_at IS NOT NULL").get(codeId, personId);
        return linked ? { is: "linked", id: String(linked.id) } : refuse("code");
      }
      // An invitation was read at the address: a change of it drops the invitations before.
      if (asked.kind === "link" && !emailProven(db, personId)) {
        if (emailCode === undefined) return askEmail(personId);
        const checked = checkEmail(personId, emailCode);
        if (checked !== "ok") refuse(checked);
      }
      const done = withTransaction(db, () => {
        const row = openCode(personId, codeId) ?? refuse("code");
        const channel = messengers.channel(String(row.channel)) ?? refuse("code");
        const invited = row.kind === "invite";
        // Asked again: who sent it may have lost the channel since.
        if (invited && !messengers.mayManage(String(row.created_by), channel.id)) refuse("code");
        const sender = openSender(deps, "person", codeId, row.sender_sealed as Uint8Array) ?? refuse("code");
        if (invited) proveEmail(db, personId, "invite", now());
        const again = senderWaits(row, personId), space = String(row.sender_space), toRef = String(row.sender_ref), change = changedFrom(space, toRef);
        const made = bind(personId, personId, String(row.sender_space), sender, invited ? "invite" : "code", channel);
        if (again) {
          deps.accounts.confirm(channel.id, String(row.sender_ref));
          appendAudit(db, { actor: personId, event: "agents.messenger-person-linked", target: personId, details: { ...channelNamed(channel), how: "again" } }, now());
        }
        if (change) {
          endChange(space, toRef, personId);
          appendAudit(db, { actor: personId, event: "agents.messenger-person-linked", target: personId, details: { ...channelNamed(channel), how: "again" } }, now());
        }
        if (row.bot_id !== null) deps.give?.(channel.id, String(row.sender_ref), String(row.bot_id));
        db.prepare("UPDATE messenger_codes SET used_at = ? WHERE id = ?").run(now(), codeId);
        return { ...made, change: change ? { channel: channel.id, toRef } : null };
      });
      studioChanged();
      done.tell();
      if (done.change) deps.renamed?.(done.change.channel, done.change.toRef);
      return { is: "linked", id: done.id };
    },

    /** The no: that code or invitation serves nobody any more. Of an account to confirm again, that it is theirs no more. */
    refuseCode(personId: string, codeId: string): void {
      const ended = withTransaction(db, () => {
        const row = db.prepare("DELETE FROM messenger_codes WHERE id = ? AND person_id = ? AND used_at IS NULL AND expires_at > ? AND (kind = 'link' OR (kind = 'invite' AND offered_at IS NOT NULL)) RETURNING kind, channel, sender_space, sender_ref")
          .get(codeId, personId, now()) ?? refuse("code");
        const channel = messengers.channel(String(row.channel));
        if (row.kind === "invite" && channel) appendAudit(db, { actor: personId, event: "agents.messenger-invite-refused", target: personId, details: channelNamed(channel) }, now());
        if (senderWaits(row, personId)) undo(personId, String(db.prepare("SELECT id FROM messenger_people WHERE space = ? AND ref = ?").get(row.sender_space!, row.sender_ref!)!.id));
        const change = row.sender_ref === null ? null : changedFrom(String(row.sender_space), String(row.sender_ref));
        if (!change) return null;
        endChange(String(row.sender_space), String(row.sender_ref), personId);
        return { channel: String(row.channel), toRef: String(row.sender_ref) };
      });
      studioChanged();
      if (ended) deps.renamed?.(ended.channel, ended.toRef);
    },

    /** Goes only by e-mail: whoever has the link may ask to be the person, so not even who invites gets to see it. */
    async invite(by: string, personId: string, channelId: string, botId?: string): Promise<{ until: number }> {
      const channel = messengers.channel(channelId);
      if (!channel || !messengers.maySee(by, channelId)) return refuse("missing");
      if (!messengers.mayManage(by, channelId)) refuse("denied");
      const person = active(personId) ?? refuse("person");
      if (!serves(channel, personId)) refuse(neverIn(channel, personId) ? "never-in" : "person");
      if (botId !== undefined && !(uses(personId, botId) && messengers.linkFor(channelId, botId, personId))) refuse("target");
      if (!channel.on) refuse("off");
      const made = withTransaction(db, () => {
        const code = newCode({ kind: "invite", person: personId, channel: channelId, bot: botId, by, ttl: INVITE_TTL_MS }, () => randomBytes(16).toString("base64url"));
        appendAudit(db, { actor: by, event: "agents.messenger-invited", target: personId, details: channelNamed(channel) }, now());
        return { ...code, link: service(channel).link(code.code) ?? refuse("off") };
      });
      studioChanged();
      const maker = getPerson(db, by)!;
      if (!await sendWaited("messenger-invite", person, { link: made.link, other: maker.name || maker.email, channel: channel.name }, made.until)) {
        db.prepare("DELETE FROM messenger_codes WHERE id = ?").run(made.id);
        studioChanged();
        refuse("mail");
      }
      return { until: made.until };
    },

    /** Null: it is no invitation of this channel. The first to open it is who its person is asked about on the web, and a
     * second never takes their place. The same sender gets the same answer again, since a message may be delivered twice. */
    acceptInvite(channelId: string, sender: Sender, token: string): Accepted | null {
      const channel = messengers.channel(channelId);
      if (!channel || sender.passing) return null;
      const { space } = service(channel), ref = refOf(space, sender.id);
      const result = withTransaction(db, (): { answer: Accepted | null; tell?(): void } => {
        const row = db.prepare("SELECT id, person_id, bot_id, created_by, used_at, sender_ref, sender_space, offered_at FROM messenger_codes WHERE channel = ? AND code_ref = ? AND kind = 'invite' AND expires_at > ?")
          .get(channelId, codeRef(channelId, token), now());
        const personId = String(row?.person_id);
        if (!row || !active(personId)) return { answer: null };
        const linked = { is: "linked" as const, person: personId, bot: row.bot_id as string | null, ref };
        if (row.used_at !== null) return { answer: row.sender_ref === ref && row.sender_space === space && holder(space, ref) === personId ? linked : null };
        if (!messengers.mayManage(String(row.created_by), channelId)) return { answer: null };
        const held = holder(space, ref);
        if (held !== null && held !== personId) return { answer: { is: "taken" } };
        if (row.offered_at !== null) return { answer: { is: row.sender_ref === ref && row.sender_space === space ? "invited" : "taken" } };
        if (held === personId && waitsAgain(channelId, space, ref) === null) {
          db.prepare("UPDATE messenger_codes SET used_at = ?, sender_space = ?, sender_ref = ? WHERE id = ?").run(now(), space, ref, String(row.id));
          if (linked.bot !== null) deps.give?.(channelId, ref, linked.bot);
          studioChanged();
          return { answer: linked };
        }
        db.prepare("UPDATE messenger_codes SET sender_space = ?, sender_ref = ?, sender_sealed = ?, offered_at = ?, expires_at = ? WHERE id = ?")
          .run(space, ref, sealSender(deps, "person", String(row.id), sender), now(), now() + YES_TTL_MS, String(row.id));
        studioChanged();
        return { answer: { is: "invited" }, tell: () => deps.ask?.(personId, { channel: channel.name, how: "invite" }) };
      });
      result.tell?.();
      return result.answer;
    },

    /** Whether this sender opened an invitation that waits for its person's yes: until then they are nobody. */
    waitsForYes(channelId: string, sender: Sender): boolean {
      const channel = messengers.channel(channelId);
      if (!channel) return false;
      const { space } = service(channel);
      return db.prepare("SELECT 1 FROM messenger_codes WHERE channel = ? AND kind = 'invite' AND used_at IS NULL AND offered_at IS NOT NULL AND sender_space = ? AND sender_ref = ? AND expires_at > ?")
        .get(channelId, space, refOf(space, sender.id), now()) !== undefined;
    },

    /** Security: who is linked speaks as the person, so nobody links an account to someone with a permission above their
     * own, and nobody does it from a channel of their own. */
    bindByHand(by: string, channelId: string, sender: Sender, personId: string): void {
      const channel = messengers.channel(channelId);
      if (!channel || !messengers.maySee(by, channelId)) return refuse("missing");
      if (!messengers.mayManage(by, channelId) || channel.owner !== null) refuse("denied");
      if (!active(personId)) refuse("person");
      if (by !== personId && refusalOn(db, by, personId) !== null) refuse("denied");
      if (!emailProven(db, personId)) refuse("email");
      const made = withTransaction(db, () => bind(by, personId, service(channel).space, sender, "hand", channel));
      studioChanged();
      made.tell();
    },

    unbind(by: string, id: string): void {
      const left = withTransaction(db, () => {
        const row = db.prepare("SELECT person_id, space FROM messenger_people WHERE id = ?").get(id), personId = row?.person_id as string | undefined;
        if (personId === undefined || !active(by) || (by !== personId && !holds(authorityOf(db, by), "connectors.manage"))) return refuse("missing");
        const space = String(row!.space), was = channelsIn(personId, space);
        undo(by, id);
        const stays = db.prepare("SELECT 1 FROM messenger_people WHERE person_id = ? AND space = ?").get(personId, space);
        return { personId, channels: stays ? [] : was };
      });
      studioChanged();
      for (const channel of left.channels) deps.unlinked?.(left.personId, channel.id);
    },

    /** The person stops being linked on a channel of the organization, by who manages it, and so on every other channel
     * where the same accounts are theirs. Security: whoever may not, and a person who is not among its contacts, get the
     * one answer, or asking would tell who is linked where. */
    unlinkFrom(by: string, channelId: string, personId: string): void {
      const channel = messengers.channel(channelId);
      if (!channel || channel.owner !== null || !messengers.mayManage(by, channelId)) return refuse("missing");
      const { space } = service(channel), was = [channel, ...channelsIn(personId, space).filter(({ id }) => id !== channelId)];
      const channels = [...new Set(was.map(({ name }) => name))];
      withTransaction(db, () => {
        const rows = db.prepare("SELECT id, ref FROM messenger_people WHERE person_id = ? AND space = ?").all(personId, space);
        if (!deps.contactsAmong(channelId, rows.map(({ ref }) => String(ref))).size) refuse("missing");
        // All of theirs there: one left would go on speaking as them on this channel.
        for (const { id } of rows) undo(by, String(id), channel);
      });
      studioChanged();
      for (const { id } of was) deps.unlinked?.(personId, id);
      if (by !== personId) deps.untell?.(personId, { channel: channel.name, channels });
    },

    /** An account of the person's, and the channels it is of; null when it is not theirs. */
    accountOf(personId: string, id: string): { ref: string; phone?: string; channels: string[] } | null {
      const row = db.prepare("SELECT space, ref, sealed FROM messenger_people WHERE id = ? AND person_id = ?").get(id, personId);
      if (!row || !active(personId)) return null;
      const phone = row.sealed === null ? undefined : openSender(deps, "person", id, row.sealed as Uint8Array)?.phone;
      return { ref: String(row.ref), ...(phone ? { phone } : {}), channels: channelsIn(personId, String(row.space)).map((channel) => channel.id) };
    },

    /** The people whose link is with a contact of the channel, once each: whom its list of contacts names (`personOf`), so
     * one to be confirmed again is still there. */
    linkedOn(channelId: string): string[] {
      const channel = messengers.channel(channelId);
      if (!channel) return [];
      const rows = db.prepare("SELECT m.person_id AS person, m.ref FROM messenger_people m JOIN people p ON p.id = m.person_id WHERE m.space = ? AND p.state = 'active' ORDER BY m.created_at, m.rowid").all(service(channel).space);
      const known = deps.contactsAmong(channelId, rows.map((row) => String(row.ref)));
      return [...new Set(rows.filter((row) => known.has(String(row.ref))).map((row) => String(row.person)))];
    },

    /** What the person sees of their own. */
    of(personId: string): MyMessengers {
      const mine = messengers.channels().filter((channel) => channel.on && serves(channel, personId)).map((channel) => ({ channel, space: service(channel).space }));
      const rows = db.prepare("SELECT id, space, ref, sealed, how, created_at FROM messenger_people WHERE person_id = ? ORDER BY created_at, rowid").all(personId);
      const codes = db.prepare("SELECT id, kind, channel, created_by, created_at, offered_at, expires_at, sender_sealed, sender_space, sender_ref FROM messenger_codes WHERE person_id = ? AND (kind = 'link' OR (kind = 'invite' AND offered_at IS NOT NULL)) AND used_at IS NULL AND expires_at > ? ORDER BY created_at, rowid").all(personId, now());
      const asked = new Set(askedFor(personId));
      const who = (id: unknown, sealed: unknown) => sealed === null ? null : openSender(deps, "person", String(id), sealed as Uint8Array);
      return {
        linked: rows.map((row) => ({
          id: String(row.id), name: who(row.id, row.sealed)?.name ?? null, how: row.how as LinkedHow, at: Number(row.created_at),
          channels: mine.filter(({ space }) => space === row.space).map(({ channel }) => channel.name),
        })),
        codes: codes.map((row) => {
          const from = who(row.id, row.sender_sealed), maker = row.kind === "invite" ? getPerson(db, String(row.created_by)) : null, channel = messengers.channel(String(row.channel));
          return { id: String(row.id), channel: String(row.channel), kind: channel?.kind ?? null, name: channel?.name ?? null, at: Number(maker ? row.offered_at : row.created_at), until: Number(row.expires_at), how: row.kind === "invite" ? "invite" : senderWaits(row, personId) || (row.sender_ref !== null && changedFrom(String(row.sender_space), String(row.sender_ref))) ? "again" : "code", ...(maker ? { by: maker.name || maker.email } : {}), from: from && { name: from.name ?? null, phoneEnd: from.phone?.slice(-4) ?? null } };
        }),
        channels: mine.map(({ channel, space }) => {
          const there = rows.filter((row) => row.space === space), linked = there.length > 0;
          const again = linked && there.every((row) => deps.accounts.waits(channel.id, String(row.ref), Number(row.created_at)));
          return { id: channel.id, name: channel.name, kind: channel.kind, linked, ...(again ? { again } : {}), ...(!linked && asked.has(channel.id) ? { asked: true as const } : {}) };
        }),
      };
    },
  };
}
export type MessengerPeople = ReturnType<typeof createMessengerPeople>;
