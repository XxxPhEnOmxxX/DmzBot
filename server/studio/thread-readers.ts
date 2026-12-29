// Who reads a conversation, for what a tool answers there (2026-12-27-91). Security invariant: it is everyone who may read
// it now, by the rule the conversation's own route asks, and who operates its bots; what can't be told is null, and then
// the tool says nothing. Being counted here opens nothing to anyone: each one more only cuts what the tool says (bot-look.ts
// `sharedView`), so in doubt somebody is counted.
import type { OperatorKey } from "../../shared/bot-operators.ts";

export interface ThreadReadersDeps {
  /** The key of everyone with an active account. */
  people(): readonly string[];
  /** Whether this person may read the conversation. */
  reads(person: string, threadId: string): boolean;
  /** The bots in it. */
  botsOf(threadId: string): readonly string[];
  operators(botId: string): readonly { key: OperatorKey; active: boolean }[];
  seesBot(person: string, botId: string): boolean;
}

/** The keys of its readers, sorted. */
export type ReadersOf = (threadId: string) => readonly string[] | null;

export function createThreadReaders({ people, reads, botsOf, operators, seesBot }: ThreadReadersDeps): ReadersOf {
  return (threadId) => {
    try {
      const everyone = people(), bots = botsOf(threadId);
      if (!bots.length) return null;
      const readers = new Set(everyone.filter((person) => reads(person, threadId)));
      if (!readers.size) return null;
      for (const { key, active } of bots.flatMap((bot) => operators(bot))) {
        if (!active) continue;
        const at = key.indexOf(":"), id = key.slice(at + 1);
        if (key.slice(0, at) === "person") {
          if (!everyone.includes(id)) return null;
          readers.add(id);
        } else for (const person of everyone) if (seesBot(person, id)) readers.add(person);
      }
      return [...readers].sort();
    } catch (error) {
      console.error("the readers of a conversation could not be read:", error);
      return null;
    }
  };
}
