// Someone the service says has another id now (spec, section 5). Their contact, conversation, stop and blocks follow them.
// Security invariant: the link to a person does not: what waited for them stays until they say on the web that the new id
// is theirs. There are two databases and no common transaction, so the order is the one that fails closed: identity.db
// first, from when neither id speaks for them; then messengers.db; then the question. Each step again changes nothing.
import type { MessengerDb } from "./db.ts";
import type { Sender } from "./driver.ts";
import type { Outbox } from "./outbox.ts";
import { numberOf } from "./phone.ts";
import { openSender, sealSender, shownName } from "./sender.ts";

/** As long as the question stands on the web. */
const ANSWER_MS = 24 * 3_600_000;
const SWEEP_MS = 3_600_000;

export interface RenameDeps {
  store: Pick<MessengerDb, "db" | "transaction" | "seal" | "open" | "refOf">;
  spaceOf(channel: string): string;
  /** identity.db's side (identity/messenger-people.ts). */
  people: {
    renamed(channel: string, from: string, to: Sender): string | null;
    askRename(channel: string, id: string): boolean;
    openRenames(): { channel: string; fromRef: string; to: Sender; person: string }[];
    expireRenames(): { channel: string; toRef: string }[];
  };
  outbox: Pick<Outbox, "holdFor" | "release" | "changed">;
  /** Something waits to be read in this conversation. */
  wake(conversation: string): void;
  log?(line: string): void;
}
export type Renamed = "moved" | "joined" | "same";

export function createRename({ store, spaceOf, people, outbox, wake, log = (line: string) => console.warn(line) }: RenameDeps) {
  const { db, transaction, seal, refOf } = store;

  /** What is known by `fromRef` is known by the new id from here on. */
  function move(channel: string, fromRef: string, to: Sender): Renamed {
    const toRef = refOf(spaceOf(channel), to.id), convRef = refOf(`conversation/${channel}`, to.id);
    if (fromRef === toRef) return "same";
    // Who asked for no more, or was blocked, is still that whatever they are called.
    db.prepare("INSERT INTO blocks (channel, ref, why, by, at) SELECT channel, ?, why, by, at FROM blocks WHERE channel = ? AND ref = ? ON CONFLICT DO NOTHING").run(toRef, channel, fromRef);
    db.prepare("DELETE FROM blocks WHERE channel = ? AND ref = ?").run(channel, fromRef);
    db.prepare("INSERT INTO stops (scope, ref, at) SELECT scope, ?, at FROM stops WHERE ref = ? ON CONFLICT DO UPDATE SET at = max(at, excluded.at)").run(toRef, fromRef);
    db.prepare("DELETE FROM stops WHERE ref = ?").run(fromRef);
    db.prepare("UPDATE messages_left SET ref = ? WHERE channel = ? AND ref = ?").run(toRef, channel, fromRef);
    db.prepare("UPDATE OR REPLACE left_ignored SET ref = ? WHERE channel = ? AND ref = ?").run(toRef, channel, fromRef);
    const old = db.prepare("SELECT id, sealed FROM contacts WHERE channel = ? AND ref = ?").get(channel, fromRef);
    if (!old) return "same";
    const was = String(old.id), known = openSender(store, "contact", was, old.sealed as Uint8Array);
    const now = db.prepare("SELECT id FROM contacts WHERE channel = ? AND ref = ?").get(channel, toRef)?.id as string | undefined, contact = now ?? was;
    // What the service says of the new id over what was known of them. A name it tells is no longer one a person here said.
    const named = shownName(to.name ?? "") ? { said: undefined } : { name: known?.name };
    if (!now) db.prepare("UPDATE contacts SET ref = ?, sealed = ? WHERE id = ?").run(toRef, sealSender({ seal }, "contact", was, { ...known, ...to, ...named }), was);
    // Security: who was registered by a phone an administrator blocked stays blocked under the id the service tells for it.
    if (known?.phone && db.prepare("SELECT 1 FROM provisional WHERE contact = ?").get(was)) {
      db.prepare("INSERT INTO blocks (channel, ref, why, by, at) SELECT channel, ?, why, by, at FROM blocks WHERE channel = ? AND ref = ? AND why = 'admin' ON CONFLICT DO NOTHING")
        .run(toRef, channel, refOf("phone", numberOf(known.phone)));
    }
    // The service has now told of who was registered by their phone.
    db.prepare("DELETE FROM provisional WHERE contact IN (?, ?)").run(was, contact);
    db.prepare("UPDATE contact_phones SET contact = ? WHERE contact = ?").run(contact, was);
    const mine = db.prepare("SELECT id, owner, owner_since AS since FROM conversations WHERE contact = ? AND kind = 'direct'").get(was);
    const theirs = db.prepare("SELECT id, owner FROM conversations WHERE channel = ? AND ref = ?").get(channel, convRef);
    if (mine && theirs && theirs.id !== mine.id) {
      if (theirs.owner === null) db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE id = ?").run(mine.owner!, mine.since!, theirs.id!);
      db.prepare("UPDATE asks SET state = 'waiting', due_at = NULL WHERE conversation = ? AND state = 'open'").run(mine.id!);
      for (const table of ["outbox", "asks", "matters"]) db.prepare(`UPDATE ${table} SET conversation = ? WHERE conversation = ?`).run(theirs.id!, mine.id!);
      // What was delivered already goes with the old conversation: it is only there to know it again.
      db.prepare("UPDATE OR IGNORE inbox SET conversation = ? WHERE conversation = ? AND sealed IS NOT NULL").run(theirs.id!, mine.id!);
      db.prepare("DELETE FROM conversations WHERE id = ?").run(mine.id!);
    } else if (mine) {
      db.prepare("UPDATE conversations SET ref = ?, contact = ?, sealed = ? WHERE id = ?").run(convRef, contact, seal("conversation", String(mine.id), JSON.stringify({ id: to.id })), mine.id!);
    }
    if (!now) return "moved";
    db.prepare("UPDATE starts SET contact = ? WHERE contact = ?").run(contact, was);
    db.prepare("UPDATE contact_refs SET contact = ? WHERE contact = ?").run(contact, was);
    db.prepare(`UPDATE contacts SET first_at = min(contacts.first_at, was.first_at), last_at = nullif(max(ifnull(contacts.last_at, 0), ifnull(was.last_at, 0)), 0)
      FROM (SELECT first_at, last_at FROM contacts WHERE id = ?) AS was WHERE contacts.id = ?`).run(was, contact);
    db.prepare("DELETE FROM contacts WHERE id = ?").run(was);
    return "joined";
  }

  const conversationOf = (channel: string, ref: string): string | undefined =>
    db.prepare("SELECT v.id FROM conversations v JOIN contacts k ON k.id = v.contact WHERE k.channel = ? AND k.ref = ? AND v.kind = 'direct'").get(channel, ref)?.id as string | undefined;

  /** The second and third steps. */
  function finish(channel: string, fromRef: string, to: Sender, person: string | null): Renamed {
    const done = transaction(() => {
      const moved = move(channel, fromRef, to), conversation = person === null ? undefined : conversationOf(channel, refOf(spaceOf(channel), to.id));
      if (conversation !== undefined) outbox.holdFor(conversation, person!, "confirm", Date.now() + ANSWER_MS);
      return moved;
    });
    // What was of two conversations may be of one now: it goes on from where it is.
    const conversation = conversationOf(channel, refOf(spaceOf(channel), to.id));
    if (conversation !== undefined) wake(conversation);
    outbox.changed(channel);
    if (person !== null) people.askRename(channel, to.id);
    return done;
  }

  /** Their person said whether the new id is theirs, or the day went by. What was held is asked again whether it may
   * leave: after a no, or a day, nothing for that person does. */
  function answered(channel: string, toRef: string): void {
    const conversation = conversationOf(channel, toRef);
    if (conversation !== undefined) outbox.release(conversation, "confirm");
  }

  function sweep(): void {
    try {
      for (const { channel, toRef } of people.expireRenames()) answered(channel, toRef);
    } catch (error) { log(`messengers: the changes of id nobody answered were not closed (${error instanceof Error ? error.name : "unknown"})`); }
  }
  let sweeping: NodeJS.Timeout | undefined;

  return {
    /** Rejects when it was not done whole: the service says it again. */
    renamed(channel: string, from: string, to: Sender): Renamed {
      return finish(channel, refOf(spaceOf(channel), from), to, people.renamed(channel, from, to));
    },
    answered,
    /** Finishes what a stop of the server cut short. Before anything leaves. */
    resume(): void {
      sweep();
      for (const one of people.openRenames()) {
        try { finish(one.channel, one.fromRef, one.to, one.person); }
        catch (error) { log(`messengers: a change of id was not finished (${error instanceof Error ? error.name : "unknown"})`); }
      }
      sweeping = setInterval(sweep, SWEEP_MS);
      sweeping.unref();
    },
    close(): void { clearInterval(sweeping); },
  };
}
export type Rename = ReturnType<typeof createRename>;
