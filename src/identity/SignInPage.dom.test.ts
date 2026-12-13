// @vitest-environment happy-dom
// The sign-in screen: the generic error keeps the email and clears the password, focus goes to the field to fix.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { buttonText, byLabel, scriptFetch, settle, typeInto } from "@/testing/identity-dom";
import { SignInPage } from "./SignInPage";

let host: HTMLDivElement;
let root: Root;
const props = { serverName: "Acme", onCode: vi.fn(), onForgot: vi.fn(), onDone: vi.fn() };
beforeEach(() => {
  setLocale("en");
  Object.values(props).forEach((value) => typeof value === "function" && (value as ReturnType<typeof vi.fn>).mockReset());
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(SignInPage, props)));
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const fill = (email: string, password: string) => {
  typeInto(byLabel(host, "Email"), email);
  typeInto(byLabel(host, "Password"), password);
};
const submit = async () => { flushSync(() => host.querySelector("form")!.requestSubmit()); await settle(); };

it("names the server and the MegaDmz signature, with labelled fields and the right autocomplete", () => {
  expect(host.querySelector("h1")!.textContent).toBe("Sign in to Acme");
  expect(host.querySelector("[data-brand-signature]")).not.toBeNull();
  expect(byLabel(host, "Email").autocomplete).toBe("email");
  expect(byLabel(host, "Password").autocomplete).toBe("current-password");
  expect(byLabel(host, "Password").type).toBe("password");
  expect(buttonText(host, "Forgot your password?")).not.toBeNull();
});

it("signs in with the email and the password, and goes on when the server says done", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/sign-in", method: "POST", body: { status: "done" } }]);
  fill("ada@example.test", "correct horse battery");
  await submit();
  expect(sent[0].body).toMatchObject({ email: "ada@example.test", password: "correct horse battery" });
  expect(props.onDone).toHaveBeenCalledOnce();
});

it("asks for the code when the server says so", async () => {
  scriptFetch([{ match: "/api/identity/sign-in", method: "POST", body: { status: "code", challengeId: "c1", email: "a•••@example.test" } }]);
  fill("ada@example.test", "correct horse battery");
  await submit();
  expect(props.onCode).toHaveBeenCalledWith({ challengeId: "c1", email: "a•••@example.test" });
  expect(props.onDone).not.toHaveBeenCalled();
});

it("says one thing for any wrong email or password, keeps the email, clears the password and focuses it", async () => {
  scriptFetch([{ match: "/api/identity/sign-in", method: "POST", status: 401, body: { error: "x", errorKey: "serverError.identity.refused" } }]);
  fill("ada@example.test", "wrong wrong wrong");
  await submit();
  const alert = host.querySelector<HTMLElement>("form [role=alert]")!;
  expect(alert.textContent).toBe("Couldn't sign in. Check your email and password, then try again.");
  // The line sits above the button, not under a field.
  const button = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
  expect(alert.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(byLabel(host, "Email").value).toBe("ada@example.test");
  expect(byLabel(host, "Password").value).toBe("");
  expect(document.activeElement).toBe(byLabel(host, "Password"));
});

it("shows the server's own sentence when it asks to wait, and keeps what was typed", async () => {
  scriptFetch([{ match: "/api/identity/sign-in", method: "POST", status: 429, headers: { "retry-after": "60" }, body: { error: "slow down", errorKey: "serverError.identity.throttled" } }]);
  fill("ada@example.test", "correct horse battery");
  await submit();
  expect(host.querySelector("form [role=alert]")!.textContent).not.toContain("Couldn't sign in");
  expect(byLabel(host, "Email").value).toBe("ada@example.test");
});

it("says Signing in… and keeps the button from being pressed twice while it waits", async () => {
  let release: (response: Response) => void = () => {};
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { release = resolve; })));
  fill("ada@example.test", "correct horse battery");
  flushSync(() => host.querySelector("form")!.requestSubmit());
  const button = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
  expect(button.textContent).toBe("Signing in…");
  expect(button.disabled).toBe(true);
  release(new Response(JSON.stringify({ status: "done" }), { status: 200 }));
  await settle();
});

it("does not send an empty form", async () => {
  const { sent } = scriptFetch([]);
  await submit();
  expect(sent).toEqual([]);
});

it("opens the forgotten password screen", () => {
  flushSync(() => buttonText(host, "Forgot your password?")!.click());
  expect(props.onForgot).toHaveBeenCalledOnce();
});
