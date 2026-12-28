// Who is writing and in which conversation, as rows of messengers.db.
import { randomUUID } from "node:crypto";

import type { MessengerDb } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import { sealSender } from "./sender.ts";

export interface WhoDeps {
  store: Pick<MessengerDb, "db" | "seal" | "open" | "refOf">;
  /** The space where the ids of a channel's people are theirs alone. */
  spaceOf(channel: string): string;
  /** Who it speaks for on the channel now. */
  personOf(channel: string, space: string, ref: string): string | null;
}
/** A contact is by the id of their row. */
export type Who = { person: string } | { contact: string };

export function createWho({ store, spaceOf, personOf }: WhoDeps) {
  const { db, seal, refOf } = store;

  /** The contact's row, written over with what the service says of them now. */
  function contactOf(channel: string, sender: Sender, at: number): string {
    const ref = refOf(spaceOf(channel), sender.id);
    const had = db.prepare("SELECT id FROM contacts WHERE channel = ? AND ref = ?").get(channel, ref)?.id as string | undefined, id = had ?? randomUUID();
    const sealed = sealSender(store, "contact", id, sender);
    if (had) db.prepare("UPDATE contacts SET sealed = ?, last_at = max(last_at, ?) WHERE id = ?").run(sealed, at, id);
    else db.prepare("INSERT INTO contacts (id, channel, ref, sealed, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, channel, ref, sealed, at, at);
    return id;
  }

  /** The conversation's row. A group nobody decided on yet is born pending. */
  function conversationOf(channel: string, { conversation, from, at }: Incoming): string {
    const { kind, name } = conversation, ref = refOf(`conversation/${channel}`, conversation.id);
    const had = db.prepare("SELECT id FROM conversations WHERE channel = ? AND ref = ?").get(channel, ref)?.id as string | undefined, id = had ?? randomUUID();
    const sealed = seal("conversation", id, JSON.stringify({ id: conversation.id, ...(kind === "group" && name ? { name } : {}) }));
    const contact = kind === "direct" ? contactOf(channel, from, at) : null;
    if (had) db.prepare("UPDATE conversations SET sealed = ?, contact = ?, last_at = max(last_at, ?) WHERE id = ?").run(sealed, contact, at, id);
    else db.prepare("INSERT INTO conversations (id, channel, ref, kind, contact, sealed, pending, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, channel, ref, kind, contact, sealed, kind === "group" ? 1 : 0, at);
    return id;
  }

  return {
    conversationOf,

    /** The person this identity speaks for there, while they are active. */
    linkedTo(channel: string, sender: Sender): string | null {
      const space = spaceOf(channel);
      return personOf(channel, space, refOf(space, sender.id));
    },
  };
}
