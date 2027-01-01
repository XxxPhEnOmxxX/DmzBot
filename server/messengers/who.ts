// Who is writing and in which conversation, as rows of messengers.db.
import { randomUUID } from "node:crypto";

import type { MessengerDb } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import { groupBy } from "./group-moves.ts";
import { numberOf } from "./phone.ts";
import { openSender, sealSender, shownName } from "./sender.ts";

export interface WhoDeps {
  store: Pick<MessengerDb, "db" | "seal" | "open" | "refOf">;
  /** The space where the ids of a channel's people are theirs alone. */
  spaceOf(channel: string): string;
  /** Who it speaks for on the channel now. */
  personOf(channel: string, space: string, ref: string): string | null;
}
/** A member of a group: their number there, which tells apart two who show the same name. */
export interface GroupMember { label: number; name: string | null }
export type GroupReads = Pick<Extract<Incoming, { is: "group" }>, "reads" | "writes">;
/** A contact is by the id of their row. */
export type Who = { person: string } | { contact: string };

export function createWho({ store, spaceOf, personOf }: WhoDeps) {
  const { db, seal, open, refOf } = store;

  /** Privacy: a phone is kept here by a keyed reference of its digits alone, which holds in its channel. */
  const phoneRef = (channel: string, phone: string): string => refOf(`phone/${channel}`, numberOf(phone));
  const contactByPhone = (channel: string, phone: string): string | null =>
    (db.prepare("SELECT contact FROM contact_phones WHERE channel = ? AND ref = ?").get(channel, phoneRef(channel, phone))?.contact as string | undefined) ?? null;
  /** The phone is theirs from here on: a number may pass to someone else. */
  const phoneIs = (channel: string, phone: string, contact: string): void => {
    db.prepare("INSERT INTO contact_phones (channel, ref, contact) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET contact = excluded.contact").run(channel, phoneRef(channel, phone), contact);
  };

  /** The contact's row, written over with what the service says of them now. A name a person here said stays until the
   * service tells one. */
  function contactOf(channel: string, sender: Sender, at: number): string {
    const ref = refOf(spaceOf(channel), sender.id);
    const had = db.prepare("SELECT id, sealed FROM contacts WHERE channel = ? AND ref = ?").get(channel, ref), id = had ? String(had.id) : randomUUID();
    const known = had && openSender(store, "contact", id, had.sealed as Uint8Array);
    const sealed = sealSender(store, "contact", id, known?.said && !shownName(sender.name ?? "") ? { ...sender, name: known.name, said: known.said } : sender);
    if (had) db.prepare("UPDATE contacts SET sealed = ?, last_at = max(ifnull(last_at, 0), ?) WHERE id = ?").run(sealed, at, id);
    else db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, channel, ref, sealed, at, at);
    if (sender.phone) phoneIs(channel, sender.phone, id);
    return id;
  }

  /** Who was known only by `alias` until now turns out to be `contact`: one contact, with all that was of the other. Their
   * conversation of then goes on under them, and what comes late to it finds it. `born`: the conversation where they write
   * now, when it is new, which the bot that had the other has too.
   * Security: only someone the service had not said who was, or an alias would take over a contact it knows. */
  function join(channel: string, contact: string, sender: Sender, alias: string, born: string | null): void {
    const space = spaceOf(channel), to = refOf(space, sender.id), ref = refOf(space, alias);
    const row = db.prepare("SELECT id, sealed FROM contacts WHERE channel = ? AND ref = ?").get(channel, ref), was = String(row?.id);
    if (!row || was === contact || !openSender(store, "contact", was, row.sealed as Uint8Array)?.passing) return;
    if (born !== null) {
      db.prepare("UPDATE conversations SET (owner, owner_since) = (SELECT owner, owner_since FROM conversations WHERE contact = ?2 AND kind = 'direct' ORDER BY owner_since DESC LIMIT 1) WHERE id = ?1").run(born, was);
      db.prepare("UPDATE asks SET conversation = ? WHERE conversation IN (SELECT id FROM conversations WHERE contact = ?)").run(born, was);
    }
    db.prepare("UPDATE conversations SET contact = ? WHERE contact = ?").run(contact, was);
    db.prepare("UPDATE starts SET contact = ? WHERE contact = ?").run(contact, was);
    db.prepare("UPDATE messages_left SET ref = ? WHERE channel = ? AND ref = ?").run(to, channel, ref);
    db.prepare("UPDATE OR REPLACE left_ignored SET ref = ? WHERE channel = ? AND ref = ?").run(to, channel, ref);
    db.prepare("INSERT OR IGNORE INTO blocks (channel, ref, why, by, at) SELECT channel, ?, why, by, at FROM blocks WHERE channel = ? AND ref = ?").run(to, channel, ref);
    db.prepare(`UPDATE contacts SET first_at = min(contacts.first_at, was.first_at), last_at = max(ifnull(contacts.last_at, 0), ifnull(was.last_at, 0)), refused_at = nullif(max(ifnull(contacts.refused_at, 0), ifnull(was.refused_at, 0)), 0)
      FROM (SELECT first_at, last_at, refused_at FROM contacts WHERE id = ?) AS was WHERE contacts.id = ?`).run(was, contact);
    db.prepare("INSERT INTO contact_refs (channel, ref, contact) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET contact = excluded.contact").run(channel, ref, contact);
    db.prepare("UPDATE contact_phones SET contact = ? WHERE contact = ?").run(contact, was);
    db.prepare("DELETE FROM contacts WHERE id = ?").run(was);
  }

  function titleOf(group: string): string | undefined {
    const row = db.prepare("SELECT sealed FROM conversations WHERE id = ?").get(group), opened = row && open("conversation", group, row.sealed as Uint8Array);
    return opened ? (JSON.parse(opened.toString("utf8")) as { name?: string }).name : undefined;
  }

  /** The conversation's row. A group nobody decided on yet is born pending. */
  function conversationOf(channel: string, { conversation, from, at }: Incoming): string {
    const { kind, name } = conversation, ref = refOf(`conversation/${channel}`, conversation.id), group = kind === "group" ? groupBy(store, channel, ref) : null;
    if (group && group.by !== ref) {
      // What comes late by an id it had says nothing of the one it has.
      db.prepare("UPDATE conversations SET last_at = max(ifnull(last_at, 0), ?) WHERE id = ?").run(at, group.id);
      return group.id;
    }
    const had = group?.id ?? db.prepare("SELECT id FROM conversations WHERE channel = ? AND ref = ?").get(channel, ref)?.id as string | undefined, id = had ?? randomUUID();
    // Not everything the service tells of a group says what it is called.
    const title = kind === "group" ? name || (had && titleOf(had)) : undefined, sealed = seal("conversation", id, JSON.stringify({ id: conversation.id, ...(title ? { name: title } : {}) }));
    const contact = kind === "direct" ? contactOf(channel, from, at) : null;
    if (had) db.prepare("UPDATE conversations SET sealed = ?, contact = ?, last_at = max(ifnull(last_at, 0), ?) WHERE id = ?").run(sealed, contact, at, id);
    else db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, pending, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, channel, ref, kind, contact, sealed, kind === "group" ? 1 : 0, at);
    if (contact !== null && !from.passing) for (const alias of from.aliases ?? []) join(channel, contact, from, alias, had ? null : id);
    if (kind === "group") db.prepare("INSERT OR IGNORE INTO group_ids (channel, ref, conversation) VALUES (?, ?, ?)").run(channel, ref, id);
    return id;
  }

  /** Who is about to be written to, as the service told of them, with nothing received: a row for each that is not there,
   * and what is known already stays. `name`: what a person here calls them. */
  function reached(channel: string, { id: user, conversation: talk, phone, name }: { id: string; conversation: string; phone: string; name?: string }, said: "order" | "admin" = "order"): { conversation: string; contact: string; fresh: boolean } {
    const ref = refOf(spaceOf(channel), user), place = refOf(`conversation/${channel}`, talk), now = Date.now();
    const born = randomUUID(), sealed = sealSender(store, "contact", born, { id: user, phone, ...(name ? { name, said } : {}) });
    db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (channel, ref) DO NOTHING").run(born, channel, ref, sealed, now);
    const contact = db.prepare("SELECT id, last_at FROM contacts WHERE channel = ? AND ref = ?").get(channel, ref)!, row = randomUUID();
    db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed) VALUES (?, ?, ?, 'direct', ?, ?) ON CONFLICT (channel, ref) DO NOTHING").run(row, channel, place, contact.id!, seal("conversation", row, JSON.stringify({ id: talk })));
    phoneIs(channel, phone, String(contact.id));
    return { conversation: String(db.prepare("SELECT id FROM conversations WHERE channel = ? AND ref = ?").get(channel, place)!.id), contact: String(contact.id), fresh: contact.last_at === null };
  }

  return {
    conversationOf,
    reached,
    contactByPhone,

    /** Someone a person who administers the channel registered by name and phone, at a service that does not tell who has a
     * phone. Who is known by that phone already stays as they are. Otherwise they are marked until the service says their id
     * (rename.ts), and are linked to nobody meanwhile (invites.ts). */
    register(channel: string, at: { id: string; conversation: string }, phone: string, name: string, by: string): { contact: string; fresh: boolean } {
      const known = contactByPhone(channel, phone);
      if (known !== null) return { contact: known, fresh: false };
      const { contact } = reached(channel, { ...at, phone, name }, "admin");
      db.prepare("INSERT INTO provisional (contact, by, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(contact, by, Date.now());
      return { contact, fresh: true };
    },

    /** Security: the reference is made with the group's own id, so nobody is followed from one group to another, nor to
     * their direct conversation; of them only the name they show is kept, and never their id or phone. */
    memberOf(group: string, sender: Sender, at: number, linked = false): GroupMember {
      const ref = refOf(`member/${group}`, sender.id), name = shownName(sender.name ?? "");
      const had = db.prepare("SELECT label FROM group_members WHERE conversation = ? AND ref = ?").get(group, ref)?.label;
      const label = Number(had ?? db.prepare("SELECT ifnull(max(label), 0) + 1 AS next FROM group_members WHERE conversation = ?").get(group)!.next);
      db.prepare("INSERT INTO group_members (conversation, ref, label, sealed, last_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (conversation, ref) DO UPDATE SET sealed = excluded.sealed, last_at = max(last_at, excluded.last_at)")
        .run(group, ref, label, seal("member", `${group}/${ref}`, JSON.stringify(name ? { name, ...(linked ? { linked } : {}) } : {})), at);
      return { label, name: name || null };
    },

    /** What the service said the bot may do in the group. */
    groupIs(group: string, { reads, writes }: GroupReads): void {
      db.prepare("INSERT INTO group_reads (conversation, reads, writes) VALUES (?, ?, ?) ON CONFLICT (conversation) DO UPDATE SET reads = excluded.reads, writes = excluded.writes").run(group, reads, writes ? 1 : 0);
    },
    groupReads(group: string): GroupReads | null {
      const row = db.prepare("SELECT reads, writes FROM group_reads WHERE conversation = ?").get(group);
      return row ? { reads: row.reads as GroupReads["reads"], writes: row.writes === 1 } : null;
    },

    /** The person this identity speaks for there, while they are active. */
    linkedTo(channel: string, sender: Sender): string | null {
      const space = spaceOf(channel);
      return personOf(channel, space, refOf(space, sender.id));
    },
  };
}
