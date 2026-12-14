// Who answers a bot's card in server mode (ADR 0011), accepting or refusing. An ordinary card is answered by whoever
// started the conversation or sent the request and, when neither is known, by whoever manages bots; the admin scope
// answers for no one. A card that saves into the bot's shared memory or a room's board is answered from the conversation
// it is in, by someone who reads it: with no such person it stays unanswered and nothing is saved.
import type { VisibleSet } from "../bot-visibility.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { Message } from "../store.ts";

/** A conversation's starter or a request's sender, when it is a person: work nobody or an outside sender opened carries a
 * marker instead. */
export const namedPerson = (key: string | undefined): string | undefined => (key === CLOUD_NOBODY_KEY || key === CLOUD_OUTSIDE_KEY ? undefined : key);

/** The conversation a card is in, as whoever answers it sees it. */
export interface CardPlace {
  threadId: string;
  /** The person whose private chat it is, else null. */
  privateTo: string | null;
  visible: Pick<VisibleSet, "thread" | "group">;
}

type Card = { teamMemoryRequest?: unknown; outsideWrite?: { kind: "memory" } | { kind: "room-bulletin"; roomId: string } } | Pick<NonNullable<Message["card"]>, "teamMemoryRequest" | "outsideWrite">;

export function personCardRefusal(auth: RequestAuth, card: Card | undefined, known: ReadonlyArray<string | undefined>, place: CardPlace): string | null {
  const manages = may(auth, "bots.manage");
  const self = auth.kind === "session" ? personKey(auth.session) : null;
  const managesHere = manages && place.visible.thread(place.threadId);
  const write = card?.outsideWrite;
  if (write) {
    // Their own memory of the bot: a private chat's person decides, and nobody else.
    const owner = write.kind === "memory" ? namedPerson(place.privateTo ?? undefined) : undefined;
    if (owner) return self === owner ? null : "Only the person whose private chat this is can save what came in from outside.";
    return managesHere && (write.kind !== "room-bulletin" || place.visible.group(write.roomId)) ? null : "Only someone who manages bots and reads this conversation can save what came in from outside.";
  }
  if (card?.teamMemoryRequest) return managesHere ? null : "Only someone who manages bots and reads this conversation can review the bot's shared memory.";
  const people = known.map(namedPerson).filter((person): person is string => Boolean(person));
  if (!people.length) return manages ? null : "Only someone who manages bots can answer this card.";
  return self && people.includes(self) ? null : "Only the person who started this conversation or sent this request can answer this card.";
}
