// "Typing", shown to who wrote while the bot works on the answer. Invariant: it is only a courtesy, so nothing waits for it
// and nothing fails with it. Security: it is shown only where an answer could leave at that moment (gate.ts).
import type { MessengerDb } from "./db.ts";
import type { MessengerConnection } from "./driver.ts";
import type { Gate } from "./gate.ts";
import type { GroupCallers } from "./group-callers.ts";

/** Telegram shows it for five seconds at most: https://core.telegram.org/bots/api#sendchataction */
const AGAIN_MS = 4000;

export interface TurnBegan { botId: string; threadId: string; turnId: string }

export interface TypingDeps {
  /** Who waits for the turn that began there, and by which message; null when nobody in a messenger does. */
  answered(threadId: string): { conversation: string; person?: string; answering: string } | null;
  /** The service's own name of a conversation; null where no signal is shown for a turn that answers this message. */
  place(conversation: string, answering: string): { channel: string; ref: string } | null;
  receivedAt(key: string): number | null;
  /** Whether the turn there waits for a person. */
  waits(threadId: string): boolean;
  mayLeave: Gate["mayLeave"];
  connectionOf(channel: string): Pick<MessengerConnection, "show"> | null;
  /** The turn that runs there now. */
  running(threadId: string): string | undefined;
}

/** In a group not every turn answers someone who called the bot: what the server tells it there is nobody's. */
export const placesOf = ({ db, open }: Pick<MessengerDb, "db" | "open">, callers: Pick<GroupCallers, "of">): TypingDeps["place"] => (conversation, answering) => {
  const row = db.prepare("SELECT channel, kind, sealed FROM conversations WHERE id = ?").get(conversation);
  if (row && row.kind !== "direct") {
    const caller = callers.of(answering);
    if (caller?.conversation !== conversation || "nobody" in caller.reach) return null;
  }
  const opened = row && open("conversation", conversation, row.sealed as Uint8Array);
  return opened ? { channel: String(row.channel), ref: (JSON.parse(opened.toString("utf8")) as { id: string }).id } : null;
};

export function createTyping(deps: TypingDeps) {
  const turns = new Map<string, { turnId: string; timer?: NodeJS.Timeout }>();
  let closed = false;

  return {
    /** Never throws. */
    began({ botId: bot, threadId, turnId }: TurnBegan): void {
      if (closed || turns.get(threadId)?.turnId === turnId) return;
      const one: { turnId: string; timer?: NodeJS.Timeout } = { turnId };
      turns.set(threadId, one);
      let to: ReturnType<TypingDeps["answered"]>, read = false, told = false;
      const end = () => { if (turns.get(threadId) === one) turns.delete(threadId); };
      const failed = (error: unknown) => {
        if (!told) console.warn(`messengers: typing was not shown (${error instanceof Error ? error.name : "unknown"})`);
        told = true;
      };

      async function again(): Promise<void> {
        try {
          if (deps.running(threadId) !== turnId) return end();
          to ??= deps.answered(threadId);
          const place = to && deps.place(to.conversation, to.answering);
          if (!to || !place) return end();
          const { conversation, person } = to;
          const leave = deps.waits(threadId) ? null : deps.mayLeave({ conversation, purpose: "reply", bot, ...(person === undefined ? {} : { person }), answering: deps.receivedAt(to.answering) });
          const connection = leave?.ok ? deps.connectionOf(place.channel) : null;
          if (connection) {
            const first = !read;
            read = true;
            if (first) await connection.show(place.ref, "read");
            await connection.show(place.ref, "typing");
          }
        } catch (error) { failed(error); }
        if (turns.get(threadId) === one) one.timer = setTimeout(() => { void again(); }, AGAIN_MS).unref();
      }
      // The turn that tells of itself is not yet the one that runs.
      one.timer = setTimeout(() => { void again(); }, 0).unref();
    },

    close(): void {
      closed = true;
      for (const { timer } of turns.values()) clearTimeout(timer);
      turns.clear();
    },
  };
}
