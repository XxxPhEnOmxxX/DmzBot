// @vitest-environment happy-dom
// Where a visitor who has not entered lands: the sign-in screens, or a mailed link's page.
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { loadLocale, setLocale } from "@/lib/i18n";
import { scriptFetch, settle } from "@/testing/identity-dom";
import { identityLinkKind, chooseIdentityRoot } from "./identity-root";

beforeEach(() => setLocale("en"));
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); history.replaceState(null, "", "/"); });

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

/** The sign-in screen as the page renders it, and the note above its form. */
function signInScreen() {
  const host = document.createElement("div");
  const root = createRoot(host);
  const session = { kind: "unauthenticated" as const, error: "" };
  flushSync(() => root.render(createElement("div", null, chooseIdentityRoot({ serverName: "Acme", pathname: "/", session }) as ReactNode)));
  const note = host.querySelector('[role="status"]')?.textContent ?? null;
  flushSync(() => root.unmount());
  return note;
}

it("says the session ended to someone this tab saw signed out, in their language", async () => {
  expect(signInScreen()).toBeNull();
  sessionStorage.setItem("dmz.session-ended", "1");
  expect(signInScreen()).toBe("Your session ended. Sign in again.");
  await loadLocale("pt-br");
  setLocale("pt-br");
  expect(signInScreen()).toBe("Sua sessão terminou. Entre de novo.");
});
