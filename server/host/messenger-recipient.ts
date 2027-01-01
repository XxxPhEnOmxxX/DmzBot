// Whom a person means when they have a bot write first to someone outside (spec 2026-12-27-97, section 3). Security
// invariants: nothing is asked of the service and nobody is kept before the yes; one phone at a time, each question on the
// day's limit, so this is no way to tell which numbers exist; who asked for no more is found by the phone and by the id.
import { randomUUID } from "node:crypto";

import type { Blocks } from "../messengers/blocks.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { Finder } from "../messengers/finder.ts";
import { KEPT_MS } from "../messengers/messages-left.ts";
import { openSender, shownName } from "../messengers/sender.ts";
import type { StartLimits, StartWait } from "../messengers/starts.ts";
import type { createWho } from "../messengers/who.ts";

/** What a person calls someone: a phone with its country, a name, or both. */
export type Meant = { phone: string; name?: string } | { name: string };

const PHONE = /\+[\d\s().-]*\d/g, LIST = /[\n\r;]/;

/** Null: no one person can be told from it. */
export function readRecipient(to: string): Meant | null {
  const said = to.trim(), phones = said.match(PHONE) ?? [];
  if (!said || LIST.test(said) || phones.length > 1) return null;
  const name = shownName(said.replace(PHONE, " ").replace(/^[\s,:<>()-]+|[\s,:<>()-]+$/g, ""));
  if (phones.length === 0) return /\d{6}/.test(said.replace(/\D/g, "")) || !name ? null : { name };
  const digits = phones[0]!.replace(/\D/g, "");
  return digits.length < 8 || digits.length > 15 ? null : { phone: `+${digits}`, ...(name ? { name } : {}) };
}

export interface RecipientDeps {
  store: Pick<MessengerDb, "db" | "open" | "refOf">;
  blocks: Pick<Blocks, "about">;
  who: Pick<ReturnType<typeof createWho>, "reached" | "contactByPhone">;
  limits: Pick<StartLimits, "mayStart">;
  spaceOf(channel: string): string;
  personOf(channel: string, space: string, ref: string): string | null;
  /** Null: that service does not tell, or the channel is not on. */
  findIn(channel: string): Finder | null;
  /** The service writes to a phone and does not tell who has one. False or absent: it does not, or the channel is not on. */
  registersByPhone?(channel: string): boolean;
  /** Whether an operator answers this contact in place of the bot. */
  taken(channel: string, bot: string, contact: string): boolean;
}
export interface Reach { channel: string; link: string; perDay: number; bot: string; /** The key of who ordered it. */ by: string; phone: string; name?: string }
export type Reached =
  | { is: "contact"; conversation: string; contact: string; fresh: boolean }
  | { is: "user"; person: string }
  | { is: "no"; why: "not-found" | "unreachable" | "asked" | "not-owner" | "taken" | StartWait };

const same = (one: string, other: string) => one.localeCompare(other, undefined, { sensitivity: "base" }) === 0;

export function createRecipients({ store, blocks, who, limits, spaceOf, personOf, findIn, registersByPhone, taken }: RecipientDeps) {
  const { db } = store;
  const no = (why: Extract<Reached, { is: "no" }>["why"]): Reached => ({ is: "no", why });

  /** Who is there already, where nothing can be asked: who wrote with that phone, or was registered with it. */
  function there(channel: string, bot: string, phone: string): Reached {
    const contact = who.contactByPhone(channel, phone);
    const row = contact === null ? undefined : db.prepare("SELECT v.id, v.owner, k.ref, k.last_at FROM conversations v JOIN contacts k ON k.id = v.contact WHERE k.id = ? AND v.kind = 'direct'").get(contact);
    if (!row) return no("not-found");
    const space = spaceOf(channel), ref = String(row.ref), { asked, admin } = blocks.about(channel, ref, phone);
    if (asked !== null || admin) return no("asked");
    const person = personOf(channel, space, ref);
    if (person !== null) return { is: "user", person };
    if (row.owner !== null && row.owner !== bot) return no("not-owner");
    if (taken(channel, bot, contact!)) return no("taken");
    return { is: "contact", conversation: String(row.id), contact: contact!, fresh: row.last_at === null };
  }

  return {
    /** Those of that name who talk with this bot there. What others talk with is not told. */
    named(channel: string, bot: string, name: string): { conversation: string; name: string; since: number }[] {
      // With no bot yet, only who left a message is found: the channel is then the asker's own, the one kind a message is left on.
      return db.prepare(`SELECT v.id, k.id AS contact, k.sealed, k.first_at FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.channel = ? AND v.kind = 'direct' AND k.last_at IS NOT NULL
        AND (v.owner = ? OR (v.owner IS NULL AND EXISTS (SELECT 1 FROM messages_left m WHERE m.channel = v.channel AND m.ref = k.ref AND m.at > ?)))`).all(channel, bot, Date.now() - KEPT_MS).flatMap((row) => {
        const known = openSender(store, "contact", String(row.contact), row.sealed as Uint8Array)?.name;
        return known !== undefined && same(known, name) ? [{ conversation: String(row.id), name: known, since: Number(row.first_at) }] : [];
      });
    },

    /** Only after the yes. */
    async reach({ channel, link, perDay, bot, by, phone, name }: Reach): Promise<Reached> {
      const find = findIn(channel);
      if (!find) return registersByPhone?.(channel) ? there(channel, bot, phone) : no("unreachable");
      const may = limits.mayStart({ contact: null, outside: true, link, matter: null, way: "order", again: false, perDay }, Date.now());
      if (!may.go) return no(may.why);
      // Counted before it is asked; when it leads to a start, that one counts in its place.
      const question = randomUUID();
      db.prepare("INSERT INTO starts (id, channel, link, way, by, fresh, at) VALUES (?, ?, ?, 'order', ?, 1, ?)").run(question, channel, link, by, Date.now());
      let found: Awaited<ReturnType<typeof find>>;
      try { found = await find(phone); } catch { return no("unreachable"); }
      if (!found) return no("not-found");
      const space = spaceOf(channel), ref = store.refOf(space, found.id), { asked, admin } = blocks.about(channel, ref, phone);
      if (asked !== null || admin) return no("asked");
      const person = personOf(channel, space, ref);
      if (person !== null) return { is: "user", person };
      const had = db.prepare("SELECT v.owner, v.contact FROM conversations v WHERE v.channel = ? AND v.ref = ?").get(channel, store.refOf(`conversation/${channel}`, found.conversation));
      if (had && had.owner !== null && had.owner !== bot) return no("not-owner");
      if (had && taken(channel, bot, String(had.contact))) return no("taken");
      const reached = who.reached(channel, { ...found, phone, ...(name ? { name } : {}) });
      db.prepare("DELETE FROM starts WHERE id = ?").run(question);
      return { is: "contact", ...reached };
    },
  };
}
export type Recipients = ReturnType<typeof createRecipients>;
