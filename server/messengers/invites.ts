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

export function createInvites({ store, people, now = Date.now }: { store: Pick<MessengerDb, "db" | "open">; people: LinkedPeople; now?: () => number }) {
  const { db } = store;

  /** The conversation goes to the bot of the invitation. Repeating it is harmless, so a stop between the two databases
   * is mended by the message being delivered again. */
  function acceptInvite(channel: string, sender: Sender, token: string): ReturnType<MessengerPeople["acceptInvite"]> {
    const accepted = people.acceptInvite(channel, sender, token);
    if (accepted?.is === "linked" && accepted.bot !== null) {
      db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE kind = 'direct' AND contact = (SELECT id FROM contacts WHERE channel = ? AND ref = ?)")
        .run(accepted.bot, now(), channel, accepted.ref);
    }
    return accepted;
  }

  return {
    acceptInvite,

    /** Null: neither, so it is an ordinary message. */
    brought(channel: string, sender: Sender, message: { text?: string; startToken?: string }): Brought {
      const text = message.startToken ?? message.text;
      if (text === undefined) return null;
      const token = TOKEN.exec(text)?.[1];
      if (token !== undefined) return acceptInvite(channel, sender, token);
      const offer = people.offerCode(channel, sender, text);
      return offer === "none" ? null : { is: offer };
    },

    bindByHand(by: string, contact: string, personId: string): void {
      const row = db.prepare("SELECT channel, sealed FROM contacts WHERE id = ?").get(contact);
      const sender = row && openSender(store, "contact", contact, row.sealed as Uint8Array);
      if (!row || !sender) throw new MessengerError("missing");
      people.bindByHand(by, String(row.channel), sender, personId);
    },
  };
}
export type Invites = ReturnType<typeof createInvites>;
