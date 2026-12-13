// @vitest-environment happy-dom
// The client of the identity routes: a link's token leaves the address, answers come back as a result, and a refusal
// carries the sentence to show and how long to wait.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { scriptFetch } from "@/testing/identity-dom";
import { identityPost, passwordReasonText, takeLinkToken } from "./identity-api";

beforeEach(() => setLocale("en"));
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, "", "/"); });

it("reads a link's token from the fragment and removes it from the address and the history entry", () => {
  history.replaceState({ keep: 1 }, "", "/convite?x=1#abc_DEF-123");
  expect(takeLinkToken()).toBe("abc_DEF-123");
  expect(location.hash).toBe("");
  expect(location.pathname + location.search).toBe("/convite?x=1");
  expect(history.state).toEqual({ keep: 1 });
});

it("has no token when the fragment is empty, and never reads one from the query", () => {
  history.replaceState(null, "", "/convite?token=nope");
  expect(takeLinkToken()).toBeNull();
});

it("posts JSON from this page's own origin with its cookies and answers with the data", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/sign-in", method: "POST", body: { status: "done" } }]);
  const result = await identityPost("/api/identity/sign-in", { email: "a@example.test", password: "x" });
  expect(result).toEqual({ ok: true, data: { status: "done" } });
  expect(sent[0]).toEqual({ method: "POST", path: "/api/identity/sign-in", body: { email: "a@example.test", password: "x" } });
  const init = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
  expect(init.credentials).toBe("same-origin");
  expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
});

it("turns a refusal into its status, sentence, code, reason and wait", async () => {
  scriptFetch([{ match: "/api/identity/recovery/complete", method: "POST", status: 429, headers: { "retry-after": "90" },
    body: { error: "too many tries", errorKey: "serverError.identity.throttled", reason: "short" } }]);
  const result = await identityPost("/api/identity/recovery/complete", {});
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.refusal).toMatchObject({ status: 429, retryAfter: 90, reason: "short" });
  expect(result.refusal.message.length).toBeGreaterThan(0);
});

it("says the server could not be reached when the request fails", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  const result = await identityPost("/api/identity/sign-in", {});
  expect(result).toMatchObject({ ok: false, refusal: { status: 0 } });
});

it("keeps a reason of a refused password in plain words, and nothing for an unknown one", () => {
  expect(passwordReasonText("short")).toContain("12");
  expect(passwordReasonText("common")).not.toBe(passwordReasonText("short"));
  expect(passwordReasonText(undefined)).toBe(passwordReasonText("unknown"));
});
