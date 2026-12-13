// @vitest-environment happy-dom
// Where a visitor lands in server mode: the sign-in screens, never the pairing page.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { scriptFetch, settle } from "@/testing/identity-dom";
import { identityLinkKind, isIdentityServer, chooseIdentityRoot } from "./identity-root";

beforeEach(() => setLocale("en"));
afterEach(() => { vi.unstubAllGlobals(); history.replaceState(null, "", "/"); });

it("knows a server in server mode by its descriptor, and a local one by the lack of it", () => {
  expect(isIdentityServer({ capabilities: { identity: true } })).toBe(true);
  expect(isIdentityServer({ capabilities: {} })).toBe(false);
  expect(isIdentityServer(null)).toBe(false);
});

it("names the five link pages and no other path", () => {
  expect(["/convite", "/redefinir", "/desbloquear", "/confirmar", "/configurar", "/pair", "/"].map(identityLinkKind))
    .toEqual(["invite", "reset", "unlock", "email-confirm", "setup", null, null]);
});

it("never shows the pairing page in server mode, not even at /pair", () => {
  for (const path of ["/", "/pair", "/anything"]) {
    const root = chooseIdentityRoot({ environment: { label: "Acme", capabilities: { identity: true } }, pathname: path, session: { kind: "unauthenticated", error: "" } });
    expect(root).not.toBeNull();
    expect(JSON.stringify(root, (_key, value) => (typeof value === "function" ? value.name : value))).not.toContain("PairPage");
  }
});

it("leaves the pairing page to the local mode", () => {
  expect(chooseIdentityRoot({ environment: { label: "Mine", capabilities: {} }, pathname: "/pair", session: { kind: "unauthenticated", error: "" } })).toBeNull();
  expect(chooseIdentityRoot({ environment: null, pathname: "/", session: { kind: "unauthenticated", error: "" } })).toBeNull();
});

it("a signed-in person goes on to the app", () => {
  const session = { kind: "session" as const, id: "s", label: "", scopes: ["client"], expiresAt: 0 };
  expect(chooseIdentityRoot({ environment: { label: "Acme", capabilities: { identity: true } }, pathname: "/", session })).toBeNull();
});

it("a link page keeps the token in memory and leaves the address clean", async () => {
  history.replaceState(null, "", "/convite#tok123");
  scriptFetch([{ match: "/api/identity/links/check", method: "POST", body: { kind: "invite", email: "a•••@example.test", serverName: "Acme" } }]);
  const root = chooseIdentityRoot({ environment: { label: "Acme", capabilities: { identity: true } }, pathname: "/convite", session: { kind: "unauthenticated", error: "" } });
  expect(root).not.toBeNull();
  expect(location.hash).toBe("");
  await settle();
});
