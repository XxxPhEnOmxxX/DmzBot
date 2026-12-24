// Who answers a bot's card in server mode (ADR 0011), accepting or refusing. An ordinary card is answered by whoever
// started the conversation or sent the request, and by the bot's owner; when no active person owns the bot, by whoever
// manages bots and reads the conversation. The admin scope answers for no one. A card that saves into the bot's shared memory is answered from the conversation
// it is in, by someone who reads it: with no such person it stays unanswered and nothing is saved.
import { mayManageBot } from "./bot-manages.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Message } from "../store.ts";

/** A conversation's starter or a request's sender, when it is a person: work nobody or an outside sender opened carries a
 * marker instead. */
export const namedPerson = (key: string | undefined): string | undefined => (key === CLOUD_NOBODY_KEY || key === CLOUD_OUTSIDE_KEY ? undefined : key);

/** The conversation a card is in, as whoever answers it sees it. */
export interface CardPlace {
  threadId: string;
  /** Whom a question here is for (ask-routing.ts): its private chat's person, else the bot's active owner, else null. */
  asked: string | null;
  visible: Pick<VisibleSet, "thread">;
  /** For a skill card, whose the bot it changes is now; else null. */
  skillOwner?: string | null;
  /** The bot the card is about, for whoever manages it. */
  botId?: string;
}

type Card = { teamMemoryRequest?: unknown } | Pick<NonNullable<Message["card"]>, "teamMemoryRequest">;

export function personCardRefusal(auth: RequestAuth, card: Card | undefined, known: ReadonlyArray<string | undefined>, place: CardPlace): string | null {
  const self = auth.kind === "session" ? personKey(auth.session) : null;
  const readsHere = place.visible.thread(place.threadId);
  const manages = mayManageBot(auth, place.botId ?? "");
  const managesHere = manages && readsHere;
  if (card?.teamMemoryRequest) return managesHere ? null : "Only someone who manages bots and reads this conversation can review the bot's shared memory.";
  // A change to a bot's skills is its owner's now, or a manager's: not whoever asked while the bot was still theirs.
  if (place.skillOwner && self !== place.skillOwner && !manages) return "Only the person this bot belongs to, or someone who manages bots, can answer this card.";
  const people = known.map(namedPerson).filter((person): person is string => Boolean(person));
  // Answering never opens a conversation the person cannot read.
  if (self && readsHere && (people.includes(self) || self === place.asked)) return null;
  if (place.asked) return "Only the person who started this conversation or sent this request, or the bot's owner, can answer this card.";
  return managesHere ? null : "Only the person who started this conversation or sent this request, or someone who manages bots and reads it, can answer this card.";
}
