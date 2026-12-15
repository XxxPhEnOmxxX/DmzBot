import { describe, expect, it } from "vitest";
import { TRIAL_CREDIT_REFUSED, trialCreditKind } from "./trial-credit.ts";

describe("the trial Claude credit's refusal", () => {
  it("says each in plain words, with the next step, never a retired word or the API's own, and the app tells each back from its words", () => {
    expect(TRIAL_CREDIT_REFUSED.used_up).toBe("Your trial Claude credit is used up. To keep your bots working, sign in with your own Claude or ChatGPT account, or add an API key.");
    for (const [kind, sentence] of Object.entries(TRIAL_CREDIT_REFUSED)) {
      expect(sentence).toMatch(/own Claude or ChatGPT account, or add an API key\.$/);
      expect(sentence).not.toMatch(/\{|HTTP|insufficient_quota|billing_error|your Cloud|AI credit/);
      expect(trialCreditKind(sentence)).toBe(kind);
    }
    expect(trialCreditKind("upstream HTTP 402")).toBeNull();
  });
});
