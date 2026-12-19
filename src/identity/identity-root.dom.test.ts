// @vitest-environment happy-dom
// Where a visitor who has not entered lands: the sign-in screens, or a mailed link's page.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { scriptFetch, settle } from "@/testing/identity-dom";
import { identityLinkKind, chooseIdentityRoot } from "./identity-root";

beforeEach(() => setLocale("en"));
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, "", "/"); });

it("names the five link pages and no other path", () => {
  expect(["/convite", "/redefinir", "/desbloquear", "/confirmar", "/configurar", "/pair", "/"].map(identityLinkKind))
    .toEqual(["invite", "reset", "unlock", "email-confirm", "setup", null, null]);
});

it("asks who is not signed in to sign in, on any path", () => {
  for (const path of ["/", "/anything"]) {
    expect(chooseIdentityRoot({ serverName: "Acme", pathname: path, session: { kind: "unauthenticated", error: "" } })).not.toBeNull();
  }
});

it("a signed-in person goes on to the app", () => {
  const session = { kind: "session" as const, id: "s", label: "", scopes: ["client"], expiresAt: 0 };
  expect(chooseIdentityRoot({ serverName: "Acme", pathname: "/", session })).toBeNull();
});

it("a link page keeps the token in memory and leaves the address clean", async () => {
  history.replaceState(null, "", "/convite#tok123");
  scriptFetch([{ match: "/api/identity/links/check", method: "POST", body: { kind: "invite", email: "a•••@example.test", serverName: "Acme" } }]);
  const root = chooseIdentityRoot({ serverName: "Acme", pathname: "/convite", session: { kind: "unauthenticated", error: "" } });
  expect(root).not.toBeNull();
  expect(location.hash).toBe("");
  await settle();
});
