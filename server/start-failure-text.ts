import type { ServerText } from "../shared/server-text.ts";
import { userErrorFields } from "./user-errors.ts";

const START_FAILURE = {
  "serverError.engine.signedOut": "chat.notice.engineSignedOut",
  "serverError.engine.ownSignIn": "chat.notice.engineOwnSignIn",
  "serverError.engine.ownSignInShared": "chat.notice.engineOwnSignInShared",
  "serverError.spend.limitReached": "chat.notice.spendLimit",
  "serverError.addresses.providerNotReleased": "chat.notice.providerNotReleased",
} as const;

export function startFailureText(error: unknown): ServerText | undefined {
  const fields = userErrorFields(error);
  if (!fields.errorKey || !Object.hasOwn(START_FAILURE, fields.errorKey)) return undefined;
  return { key: START_FAILURE[fields.errorKey as keyof typeof START_FAILURE], ...(fields.errorParams ? { params: fields.errorParams } : {}) };
}
