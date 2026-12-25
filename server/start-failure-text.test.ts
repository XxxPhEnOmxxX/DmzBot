import { describe, expect, it } from "vitest";
import { chatNotice } from "./chat-notices.ts";
import { startFailureText } from "./start-failure-text.ts";
import { userErrorFields, userErrorThrown, type UserErrorKey } from "./user-errors.ts";

const pairs: Array<[UserErrorKey, string]> = [
  ["serverError.engine.signedOut", "chat.notice.engineSignedOut"],
  ["serverError.engine.ownSignIn", "chat.notice.engineOwnSignIn"],
  ["serverError.engine.ownSignInShared", "chat.notice.engineOwnSignInShared"],
  ["serverError.spend.limitReached", "chat.notice.spendLimit"],
  ["serverError.addresses.providerNotReleased", "chat.notice.providerNotReleased"],
];

describe("coded start failures", () => {
  it.each(pairs)("carries %s to its notice without recognizing a message", (errorKey, noticeKey) => {
    const error = userErrorThrown(errorKey, { name: "Fixture AI" });
    const words = startFailureText(error)!;
    expect(words.key).toBe(noticeKey);
    expect(words.params).toEqual(userErrorFields(error).errorParams);
    expect(chatNotice(noticeKey as Parameters<typeof chatNotice>[0], words.params)).toBe(error.message);
    expect(startFailureText(new Error(error.message))).toBeUndefined();
  });

  it.each([null, undefined, new Error("vendor failure"), userErrorThrown("serverError.secret.missing")])("does not classify a different failure: %s", (error) => {
    expect(startFailureText(error)).toBeUndefined();
  });
});
