// What the mailbox card in a chat works on. In local mode, the install's mailboxes. In server mode (`people`), those of
// the person whose private chat the card is in; a card is posted only in their own turn, on a bot they allow.
import type { EmailConnectAnswer, EmailConnectRequest, EmailOutgoingAnswer, EmailOutgoingFields } from "../../shared/email.ts";
import type { PersonEmail } from "./people.ts";
import type { EmailService } from "./service.ts";

export interface CardMailboxDeps {
  service: EmailService;
  people?: PersonEmail | null;
  /** The person a conversation is private to, or null. */
  keeper(threadId: string): string | null | undefined;
  /** The person whose mailbox the conversation's latest turn may use, or null. */
  turnPerson(threadId: string, botId: string): string | null;
  /** The address a person signs in with, to fill the card in. */
  addressOf(person: string): string | undefined;
  /** Local mode: the install's profile address. */
  profileAddress(): string | undefined;
}

const NOT_YOURS = "Each person connects their own mailbox here, in their own private chat with a bot they allow (Apps, My connections). No card was shown.";

export function cardMailbox(deps: CardMailboxDeps) {
  return (threadId: string, botId: string) => {
    const person = deps.people ? deps.keeper(threadId) || null : null;
    const service = deps.people ? (person ? deps.people.of(person) : null) : deps.service;
    const refused = () => ({ ok: false as const, error: NOT_YOURS });
    return {
      connect: (request: EmailConnectRequest, reading?: (imapHost: string) => void): Promise<EmailConnectAnswer> => service?.connect(request, reading) ?? Promise.resolve(refused()),
      /** Why a card can't be posted now. */
      refusal: (): string | null | undefined => (deps.people && (!person || deps.turnPerson(threadId, botId) !== person) ? NOT_YOURS : service!.status().reason),
      connected: (address: string): boolean => { const one = service?.store.get(address); return Boolean(one && !one.problem); },
      sendingProblem: (address: string): string | undefined => service?.sendingProblem(address),
      account: (address: string) => service?.status().accounts.find((one) => one.address.toLowerCase() === address.toLowerCase()),
      checkOutgoing: (address: string, fields: EmailOutgoingFields): Promise<EmailOutgoingAnswer> => service?.checkOutgoing(address, fields) ?? Promise.resolve(refused()),
      profileAddress: (): string | undefined => (deps.people ? (person ? deps.addressOf(person) : undefined) : deps.profileAddress()),
    };
  };
}
