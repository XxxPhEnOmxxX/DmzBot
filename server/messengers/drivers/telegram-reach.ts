// Who Telegram no longer lets the bot reach: someone who blocked it, never opened the conversation, or is not there.
// Telegram holds a bot that insists against it, so nothing more is tried until they write.
import type { DriverContext } from "../driver.ts";

export type Unreached = "blocked-by-them" | "gone";
export interface Reach {
  /** Null: they may be written to. Throws when that cannot be read: nothing is to leave then. */
  of(conversation: string): Unreached | null;
  /** Never throws: what cannot be written down is held while the connection lasts. */
  lost(conversation: string, why: Unreached): void;
  /** They wrote. Throws when the mark cannot be taken away, for what they wrote to be told again. */
  heard(conversation: string): void;
}

export function createReach(session: DriverContext["session"], unwritten: () => void): Reach {
  const held = new Map<string, Unreached>(), nameOf = (conversation: string) => `unreached/${conversation}`;
  const kept = (conversation: string) => session.read([nameOf(conversation)]).get(nameOf(conversation));
  return {
    of(conversation) {
      const why = held.get(conversation) ?? kept(conversation)?.toString("utf8");
      return why === undefined ? null : why === "gone" ? "gone" : "blocked-by-them";
    },
    lost(conversation, why) {
      try {
        session.commit({ write: [{ name: nameOf(conversation), value: Buffer.from(why), conversation }] });
      } catch {
        held.set(conversation, why);
        unwritten();
      }
    },
    heard(conversation) {
      if (kept(conversation)) session.commit({ remove: [nameOf(conversation)] });
      held.delete(conversation);
    },
  };
}
