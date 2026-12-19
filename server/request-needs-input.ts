import type { WireMessage as Message } from "../shared/wire.ts";
import { isPersistentQuestionCard } from "../shared/ask-question.ts";
import { signInWaits } from "../shared/sign-in-request.ts";

/** A line that still waits on the person: an open card, connector, secret or sign-in. */
export function requestNeedsInput(message: Message): boolean {
  return Boolean((message.card?.requestId && !message.card.answered && !message.card.dismissed && !message.card.expired && !isPersistentQuestionCard(message.card)) ||
    (message.connector && !message.connector.dismissed && !message.connector.resumed && message.connector.status !== "connected") ||
    (message.secret && !message.secret.provided && !message.secret.dismissed && !message.secret.superseded) ||
    (message.signIn && signInWaits(message.signIn)));
}
