// Who is writing and in which conversation, as rows of messengers.db.
import { randomUUID } from "node:crypto";

import type { MessengerDb } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import { sealSender, shownName } from "./sender.ts";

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
  const { db, seal, refOf } = store;

  /** The contact's row, written over with what the service says of them now. */
  function contactOf(channel: string, sender: Sender, at: number): string {
    const ref = refOf(spaceOf(channel), sender.id);
    const had = db.prepare("SELECT id FROM contacts WHERE channel = ? AND ref = ?").get(channel, ref)?.id as string | undefined, id = had ?? randomUUID();
    const sealed = sealSender(store, "contact", id, sender);
    if (had) db.prepare("UPDATE contacts SET sealed = ?, last_at = max(ifnull(last_at, 0), ?) WHERE id = ?").run(sealed, at, id);
    else db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, channel, ref, sealed, at, at);
    return id;
  }

  /** A group, by any id that ever pointed to it. */
  function groupBy(channel: string, ref: string): { id: string; by: string } | null {
    const row = db.prepare("SELECT c.id, c.ref FROM group_ids g JOIN conversations c ON c.id = g.conversation WHERE g.channel = ? AND g.ref = ?").get(channel, ref);
    return row ? { id: String(row.id), by: String(row.ref) } : null;
  }

  /** The conversation's row. A group nobody decided on yet is born pending. */
  function conversationOf(channel: string, { conversation, from, at }: Incoming): string {
    const { kind, name } = conversation, ref = refOf(`conversation/${channel}`, conversation.id), group = kind === "group" ? groupBy(channel, ref) : null;
    if (group && group.by !== ref) {
      // What comes late by an id it had says nothing of the one it has.
      db.prepare("UPDATE conversations SET last_at = max(ifnull(last_at, 0), ?) WHERE id = ?").run(at, group.id);
      return group.id;
    }
    const had = group?.id ?? db.prepare("SELECT id FROM conversations WHERE channel = ? AND ref = ?").get(channel, ref)?.id as string | undefined, id = had ?? randomUUID();
    const sealed = seal("conversation", id, JSON.stringify({ id: conversation.id, ...(kind === "group" && name ? { name } : {}) }));
    const contact = kind === "direct" ? contactOf(channel, from, at) : null;
    if (had) db.prepare("UPDATE conversations SET sealed = ?, contact = ?, last_at = max(ifnull(last_at, 0), ?) WHERE id = ?").run(sealed, contact, at, id);
    else db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, pending, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, channel, ref, kind, contact, sealed, kind === "group" ? 1 : 0, at);
    if (kind === "group") db.prepare("INSERT OR IGNORE INTO group_ids (channel, ref, conversation) VALUES (?, ?, ?)").run(channel, ref, id);
    return id;
  }

  return {
    conversationOf,

    /** Security: the reference is made with the group's own id, so nobody is followed from one group to another, nor to
     * their direct conversation; of them only the name they show is kept, and never their id or phone. */
    memberOf(group: string, sender: Sender, at: number): GroupMember {
      const ref = refOf(`member/${group}`, sender.id), name = shownName(sender.name ?? "");
      const had = db.prepare("SELECT label FROM group_members WHERE conversation = ? AND ref = ?").get(group, ref)?.label;
      const label = Number(had ?? db.prepare("SELECT ifnull(max(label), 0) + 1 AS next FROM group_members WHERE conversation = ?").get(group)!.next);
      db.prepare("INSERT INTO group_members (conversation, ref, label, sealed, last_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (conversation, ref) DO UPDATE SET sealed = excluded.sealed, last_at = max(last_at, excluded.last_at)")
        .run(group, ref, label, seal("member", `${group}/${ref}`, JSON.stringify(name ? { name } : {})), at);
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
