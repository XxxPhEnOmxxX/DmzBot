// What strangers leave on the channel of someone's own, and telling its owner (spec 2026-12-27-97, section 7). Security
// invariant: what is told is the server's own words and a count. Nothing of the stranger goes into a line of a
// conversation, which a model reads; it is read by the owner's bot when asked.
import type { MessengerDb } from "../messengers/db.ts";
import { createMessagesLeft, type Kept, type LeftWords } from "../messengers/messages-left.ts";
import { personKeyOf } from "../person-key.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import type { PersonInbox } from "./person-inbox.ts";

export interface MessagesLeftDeps {
  store: Pick<MessengerDb, "db" | "seal" | "open">;
  /** `owner`: a person's id, on the channel of someone's own. */
  channels: { channel(id: string): { owner: string | null } | null; channels(): readonly { id: string; owner: string | null }[] };
  inbox(): Pick<PersonInbox, "tellOnce" | "over">;
  language: LineLanguage;
  quietUntil(personKey: string, at: number): number | null;
}

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** With none of it answered for this long, it is told once a day. */
const UNANSWERED_MS = 3 * DAY;
/** How often what waits for its hour is looked at. */
const SWEEP_MS = 5 * 60_000;
const about = (channel: string) => `messenger-left:${channel}`;

export function createMessengerMessagesLeft(deps: MessagesLeftDeps) {
  const left = createMessagesLeft(deps.store);

  function tell(channel: string, owner: string): void {
    const { total, untold, told, since } = left.pending(channel), now = Date.now();
    if (!total) return deps.inbox().over(about(channel));
    const every = left.settings(channel).every ?? (since !== null && now - since >= UNANSWERED_MS ? DAY : HOUR);
    if (!untold || (told !== null && now - told < every)) return;
    const person = personKeyOf(owner);
    if (deps.quietUntil(person, now) !== null) return;
    const words = deps.language(person);
    // The one of before is done with: the new count is news.
    deps.inbox().over(about(channel));
    deps.inbox().tellOnce(person, about(channel), {
      kind: "notice", from: { name: "DmzBot" }, notify: "mention", title: serverLine(words, "server.messengers.messagesLeftTitle"),
      text: total === 1 ? serverLine(words, "server.messengers.messageLeft") : serverLine(words, "server.messengers.messagesLeft", { count: String(total) }),
    });
    left.told(channel);
  }

  /** What waited for an hour or for the quiet hours to end. */
  function sweep(): void {
    for (const { id, owner } of deps.channels.channels()) if (owner !== null) tell(id, owner);
  }
  let timer: NodeJS.Timeout | undefined;

  return {
    start(): void {
      timer ??= setInterval(sweep, SWEEP_MS).unref();
    },
    close(): void {
      clearInterval(timer);
      timer = undefined;
    },
    /** Null when the channel is nobody's own. */
    leave(channel: string, ref: string, name: string, words: LeftWords): Kept | null {
      const owner = deps.channels.channel(channel)?.owner;
      if (owner === null || owner === undefined || left.settings(channel).off) return null;
      const kept = left.add(channel, ref, name, words);
      if (kept === "kept") tell(channel, owner);
      return kept;
    },
    sweep,
    list: left.list,
    configure: left.configure,
  };
}
export type MessengerMessagesLeft = ReturnType<typeof createMessengerMessagesLeft>;
