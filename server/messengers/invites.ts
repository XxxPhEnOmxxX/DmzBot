// What a message brings before anyone answers it: an invitation or a code that says who is writing. Who becomes whom is
// decided in server/identity/messenger-people.ts; here it meets the conversation and the contact it came by.
import type { MessengerPeople } from "../identity/messenger-people.ts";
import { MessengerError } from "../identity/messengers.ts";
import type { MessengerDb } from "./db.ts";
import type { MessengerDriver, MessengerRef, Sender } from "./driver.ts";
import { openSender } from "./sender.ts";

export type LinkedPeople = Pick<MessengerPeople, "offerCode" | "acceptInvite" | "bindByHand">;
export type Brought = ReturnType<MessengerPeople["acceptInvite"]> | { is: "offered" } | { is: "limit" };

const TOKEN = /(?:^|\s)([\w-]{22})\s*$/;

/** What `createMessengerPeople` asks of a channel's connection. */
export function serviceOf(driver: MessengerDriver, channel: MessengerRef, serverName: () => string) {
  return {
    space: driver.identitySpace(channel),
    /** Where the text is what the person sends, a token alone would look like a mistake; a code is told apart by being alone. */
    link: (code: string): string | null => driver.link(channel, driver.can.opensBy === "text-link" && TOKEN.test(code) ? `${serverName()}: ${code}` : code),
  };
}

/** Gives who `ref` is on that channel, and their conversation there, to a bot. */
export const giveConversation = ({ db }: Pick<MessengerDb, "db">) => (channel: string, ref: string, bot: string, at = Date.now()): void => {
  db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE kind = 'direct' AND contact = (SELECT id FROM contacts WHERE channel = ? AND ref = ?)").run(bot, at, channel, ref);
};

export function createInvites({ store, people }: { store: Pick<MessengerDb, "db" | "open">; people: LinkedPeople }) {
  const { db } = store;
  return {
    /** Null: neither, so it is an ordinary message. */
    brought(channel: string, sender: Sender, message: { text?: string; startToken?: string }): Brought {
      const text = message.startToken ?? message.text;
      if (text === undefined) return null;
      const token = TOKEN.exec(text)?.[1];
      if (token !== undefined) return people.acceptInvite(channel, sender, token);
      const offer = people.offerCode(channel, sender, text);
      return offer === "none" ? null : { is: offer };
    },

    bindByHand(by: string, contact: string, personId: string): void {
      const row = db.prepare("SELECT channel, sealed FROM contacts WHERE id = ?").get(contact);
      const sender = row && openSender(store, "contact", contact, row.sealed as Uint8Array);
      if (!row || !sender) throw new MessengerError("missing");
      // Security: who was registered by their phone is nobody's yet, until the service says who has it.
      if (db.prepare("SELECT 1 FROM provisional WHERE contact = ?").get(contact)) throw new MessengerError("denied");
      people.bindByHand(by, String(row.channel), sender, personId);
    },
  };
}
export type Invites = ReturnType<typeof createInvites>;
