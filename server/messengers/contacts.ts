// What an admin does to someone who writes by a channel: block them, let them again, or forget them (spec, section 11; D8).
// Security invariant: what is written down of it names the admin and the channel, never the contact.
import type { AuditEventName } from "../../shared/identity/audit-events.ts";
import type { Blocks } from "./blocks.ts";
import type { MessengerDb } from "./db.ts";

export interface ContactsDeps {
  store: Pick<MessengerDb, "db" | "transaction">;
  blocks: Pick<Blocks, "block" | "unblock">;
  /** What was fetched for these messages can go. */
  unwanted(conversation: string, keys: readonly string[]): void;
  /** Ends what is open with them in every bot of the channel. `by`: the person's id, here and below. */
  end(channel: string, contact: string, by: string): Promise<void>;
  /** Deletes their conversations with every bot of the channel, with the notes and the files of each. Rejects when one could not go. */
  erase(channel: string, ref: string, by: string): Promise<void>;
  record: (by: string, event: Extract<AuditEventName, `agents.messenger-contact-${string}`>, channel: string) => void;
}

export function createContacts({ store: { db, transaction }, blocks, unwanted, end, erase, record }: ContactsDeps) {
  /** What stays of a contact who is forgotten: nothing, neither what they asked nor what an admin said (D8). The one place
   * that decides it. */
  function forgetBlocks(channel: string, ref: string): void {
    db.prepare("DELETE FROM blocks WHERE channel = ? AND ref = ?").run(channel, ref);
  }

  return {
    /** Blocked before anything else, so nothing leaves while their work ends; asked again, it goes on ending it. */
    async block(channel: string, contact: string, why: "admin", by: string): Promise<void> {
      if (blocks.block(channel, contact, why, by)) record(by, "agents.messenger-contact-blocked", channel);
      await end(channel, contact, by);
    },

    async unblock(channel: string, contact: string, why: "admin", by: string): Promise<void> {
      if (blocks.unblock(channel, contact, why)) record(by, "agents.messenger-contact-unblocked", channel);
    },

    /** Their row goes last, so what failed halfway can be asked again. */
    async forgetContact(by: string, contact: string): Promise<void> {
      const row = db.prepare("SELECT channel, ref FROM contacts WHERE id = ?").get(contact);
      if (!row) return;
      const channel = String(row.channel), ref = String(row.ref);
      await erase(channel, ref, by);
      for (const { id } of db.prepare("SELECT id FROM conversations WHERE contact = ?").all(contact)) {
        const keys = db.prepare("SELECT ref FROM inbox WHERE conversation = ? AND sealed IS NOT NULL").all(id!).map((one) => String(one.ref));
        if (keys.length) unwanted(String(id), keys);
      }
      record(by, "agents.messenger-contact-forgotten", channel);
      transaction(() => {
        db.prepare("DELETE FROM contacts WHERE id = ?").run(contact);
        db.prepare("DELETE FROM reconfirmed WHERE channel = ? AND ref = ?").run(channel, ref);
        forgetBlocks(channel, ref);
      });
      // What they wrote meanwhile may have opened another.
      await erase(channel, ref, by);
    },
  };
}
export type Contacts = ReturnType<typeof createContacts>;
