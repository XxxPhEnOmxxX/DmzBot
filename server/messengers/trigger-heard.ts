// What is said in a group, given to the triggers of the bot that reads it (2026-12-27-99), inside the transaction that
// keeps the message. Security invariants: of what wakes nobody nothing is written; what fails here loses no message of
// the group; and the log never has a word of it, a name or an id of who wrote.
import type { MessengerTrigger, MessengerTriggers } from "../identity/messenger-triggers.ts";
import type { MessengerDb } from "./db.ts";
import type { Incoming, Sender } from "./driver.ts";
import type { Standing } from "./group-intake.ts";
import type { TriggerEvents } from "./trigger-events.ts";
import { firesOn, type TriggerNews } from "./trigger-rule.ts";
import { matches } from "../../shared/trigger-words.ts";
import { createWho, type WhoDeps } from "./who.ts";

export interface TriggerHeardDeps extends Pick<WhoDeps, "spaceOf" | "personOf"> {
  store: Pick<MessengerDb, "db" | "seal" | "open" | "refOf">;
  events: Pick<TriggerEvents, "add">;
  triggers: Pick<MessengerTriggers, "forGroup" | "firesAt">;
  channels(): readonly { id: string; kind: string }[];
  /** Whether that person may use the bot by this channel. */
  uses(channel: string, person: string, bot: string): boolean;
  /** Whether the sender is the account of one of these channels (accounts.ts). */
  ours(channels: readonly string[], sender: Pick<Sender, "id" | "aliases">): boolean | null;
  /** Something was added. */
  changed(): void;
  /** Lets go of what waits from a group and has not begun. */
  emptied(group: string): void;
  log?(line: string): void;
}
export interface HeardIn { channel: string; group: string; standing: Extract<Standing, { is: "active" }> }

export function createTriggerHeard({ store, events, triggers, channels, uses, ours, changed, emptied, log = (line) => console.error(line), ...people }: TriggerHeardDeps) {
  const { db } = store, who = createWho({ store, ...people });

  /** Security: an account of the house in another channel is known by the service's own id, so every channel of that service is asked. */
  function isOurs(channel: string, from: Sender): boolean | null {
    const all = channels(), kind = all.find(({ id }) => id === channel)?.kind;
    return ours(all.filter((one) => one.kind === kind).map(({ id }) => id), from);
  }

  /** All of what it adds, or none of it. */
  function guarded(work: () => boolean): void {
    let added = false;
    try {
      db.exec("SAVEPOINT heard");
      try { added = work(); } catch (error) { db.exec("ROLLBACK TO heard"); throw error; } finally { db.exec("RELEASE heard"); }
    } catch (error) { log(`channel triggers: what was said in a group was not looked at (${error instanceof Error ? error.name : "unknown"})`); }
    if (added) changed();
  }

  const fires = ({ channel, group, standing }: HeardIn, trigger: MessengerTrigger, news: Omit<TriggerNews, "linked">, person: string | null) => firesOn(
    { kind: trigger.kind, on: triggers.firesAt(trigger.id, group) }, { ...news, linked: person !== null && uses(channel, person, trigger.bot) },
    { active: true, mode: standing.mode, follows: standing.bots.includes(trigger.bot) },
  );

  /** Keeps it for each of those it fires. */
  function add(at: HeardIn, found: readonly MessengerTrigger[], message: Extract<Incoming, { is: "message" | "joined" }>, news: Omit<TriggerNews, "linked">, content: (member: { label: number; name: string | null }) => object): boolean {
    const { from, id, at: said } = message, person = who.linkedTo(at.channel, from);
    let added = false;
    for (const trigger of found) {
      if (!fires(at, trigger, news, person)) continue;
      if (events.add(trigger.id, at.group, { id, sender: from.id, at: said, content: content(who.memberOf(at.group, from, said)) }) !== "known") added = true;
    }
    return added;
  }

  return {
    /** The bot is in the group no more: nothing said there is held on to. */
    emptied,
    /** Someone wrote it, and it is kept. */
    heard(at: HeardIn, message: Extract<Incoming, { is: "message" }>): void {
      const { text, from, forwarded, ownNumber } = message;
      if (!text) return;
      guarded(() => {
        const found = triggers.forGroup(at.group).filter(({ kind, words }) => kind === "word" && matches(words, text));
        if (!found.length) return false;
        return add(at, found, message, { is: "text", forwarded, ownNumber, ownBot: isOurs(at.channel, from) }, ({ label }) => ({ is: "text", member: label, text }));
      });
    },
    /** Someone who is not the channel's own account came into it. */
    entered(at: HeardIn, message: Extract<Incoming, { is: "joined" }>): void {
      guarded(() => {
        const found = triggers.forGroup(at.group).filter(({ kind }) => kind === "newcomer");
        if (!found.length) return false;
        return add(at, found, message, { is: "joined", forwarded: false, ownNumber: false, ownBot: isOurs(at.channel, message.from) }, ({ label, name }) => ({ is: "joined", member: label, name }));
      });
    },
  };
}
export type TriggerHeard = ReturnType<typeof createTriggerHeard>;
