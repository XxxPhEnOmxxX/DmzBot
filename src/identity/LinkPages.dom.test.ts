// @vitest-environment happy-dom
// The screens a mailed link opens, and the forgotten password: each does what the spec says and nothing it must not.
import { createElement, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { buttonText, byLabel, scriptFetch, settle, typeInto } from "@/testing/identity-dom";
import { ForgotPage } from "./ForgotPage";
import { InvitePage } from "./InvitePage";
import { LinkActionPage } from "./LinkActionPage";
import { LinkInvalidPage } from "./LinkInvalidPage";
import { ResetPage } from "./ResetPage";
import { SetupPage } from "./SetupPage";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const show = (element: ReactElement) => flushSync(() => root.render(element));
const submit = async () => { flushSync(() => host.querySelector("form")!.requestSubmit()); await settle(); };
const GOOD = "correct horse battery staple";

it("forgotten password: asks only for the email and gives the same answer whatever it is", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/recovery", method: "POST", body: { status: "sent" } }]);
  const back = vi.fn();
  show(createElement(ForgotPage, { serverName: "Acme", onBack: back }));
  expect(byLabel(host, "Email").autocomplete).toBe("email");
  typeInto(byLabel(host, "Email"), "nobody@example.test");
  await submit();
  expect(sent[0].body).toEqual({ email: "nobody@example.test" });
  expect(host.textContent).toContain("If an account uses that email, we sent it a link.");
  expect(host.querySelector("form")).toBeNull();
  flushSync(() => buttonText(host, "Back to sign in")!.click());
  expect(back).toHaveBeenCalledOnce();
});

it("reset: counts the length against twelve, sends the token with the password and then offers sign in", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/recovery/complete", method: "POST", body: { status: "done" } }]);
  const onSignIn = vi.fn();
  show(createElement(ResetPage, { token: "tok", email: "a•••@example.test", onSignIn }));
  expect(byLabel(host, "New password").autocomplete).toBe("new-password");
  typeInto(byLabel(host, "New password"), "short one");
  expect(host.textContent).toContain("9 of 12 characters");
  expect(host.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(true);
  typeInto(byLabel(host, "New password"), GOOD);
  await submit();
  expect(sent[0].body).toEqual({ token: "tok", password: GOOD });
  expect(host.textContent).toContain("Your password was changed.");
  flushSync(() => buttonText(host, "Go to sign in")!.click());
  expect(onSignIn).toHaveBeenCalledOnce();
});

it("reset: a refused password says why, in the field, and keeps the screen", async () => {
  scriptFetch([{ match: "/api/identity/recovery/complete", method: "POST", status: 400, body: { error: "x", errorKey: "serverError.identity.password", reason: "common" } }]);
  show(createElement(ResetPage, { token: "tok", email: "a•••@example.test", onSignIn: vi.fn() }));
  typeInto(byLabel(host, "New password"), "password1234567");
  await submit();
  const alert = host.querySelector("[role=alert]")!;
  expect(alert.textContent).toContain("too common");
  expect(byLabel(host, "New password").getAttribute("aria-describedby")).toContain(alert.id);
  expect(document.activeElement).toBe(byLabel(host, "New password"));
});

it("invitation: shows the server's name, fixes the email, and enters on accepting", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/invites/accept", method: "POST", body: { status: "done" } }]);
  const onDone = vi.fn();
  show(createElement(InvitePage, { token: "tok", email: "a•••@example.test", serverName: "Acme", onDone }));
  expect(host.querySelector("h1")!.textContent).toBe("You were invited to Acme");
  expect(host.textContent).toContain("a•••@example.test");
  expect(host.querySelectorAll("input[type=email]").length).toBe(0);
  typeInto(byLabel(host, "Name"), "Ada Lovelace");
  typeInto(byLabel(host, "Password"), GOOD);
  expect(byLabel(host, "Password").autocomplete).toBe("new-password");
  await submit();
  expect(sent[0].body).toMatchObject({ token: "tok", name: "Ada Lovelace", password: GOOD });
  expect(onDone).toHaveBeenCalledOnce();
});

it("set-up: three steps, each says where it is, and the token stays in memory", async () => {
  const { sent } = scriptFetch([
    { match: "/api/identity/setup", method: "POST", body: { status: "smtp", email: "o•••@example.test", smtp: { configured: false, source: null, settings: null } } },
    { match: "/api/identity/setup/smtp", method: "POST", body: { status: "code", email: "o•••@example.test" } },
    { match: "/api/identity/setup/code", method: "POST", body: { status: "done" } },
  ]);
  const onDone = vi.fn();
  show(createElement(SetupPage, { token: "tok", email: "o•••@example.test", serverName: "Acme", onDone }));
  expect(host.textContent).toContain("Step 1 of 3");
  typeInto(byLabel(host, "Name"), "Olivia Owner");
  typeInto(byLabel(host, "Password"), GOOD);
  await submit();
  expect(sent[0].body).toMatchObject({ token: "tok", name: "Olivia Owner", password: GOOD });
  expect(host.textContent).toContain("Step 2 of 3");
  typeInto(byLabel(host, "Server"), "smtp.example.test");
  typeInto(byLabel(host, "Sender"), "dmzbot@example.test");
  await submit();
  expect(sent[1].body).toMatchObject({ token: "tok", smtp: { host: "smtp.example.test", from: "dmzbot@example.test" } });
  expect(host.textContent).toContain("Step 3 of 3");
  typeInto(byLabel(host, "Verification code"), "123456");
  await submit();
  expect(sent[2].body).toEqual({ token: "tok", code: "123456" });
  expect(onDone).toHaveBeenCalledOnce();
});

it("set-up: when the server's environment names the mail server, step 2 only continues", async () => {
  const { sent } = scriptFetch([
    { match: "/api/identity/setup", method: "POST", body: { status: "smtp", email: "o•••@example.test", smtp: { configured: true, source: "env", settings: null } } },
    { match: "/api/identity/setup/smtp", method: "POST", body: { status: "code", email: "o•••@example.test" } },
  ]);
  show(createElement(SetupPage, { token: "tok", email: "o•••@example.test", serverName: "Acme", onDone: vi.fn() }));
  typeInto(byLabel(host, "Name"), "Olivia Owner");
  typeInto(byLabel(host, "Password"), GOOD);
  await submit();
  expect(host.querySelector("input[type=text][name=host]")).toBeNull();
  flushSync(() => buttonText(host, "Send the code")!.click());
  await settle();
  expect(sent[1].body).toEqual({ token: "tok" });
  expect(host.textContent).toContain("Step 3 of 3");
});

it("invalid link: one line and the way to sign in", () => {
  const onSignIn = vi.fn();
  show(createElement(LinkInvalidPage, { onSignIn }));
  expect(host.textContent).toContain("This link expired or was already used.");
  flushSync(() => buttonText(host, "Go to sign in")!.click());
  expect(onSignIn).toHaveBeenCalledOnce();
});

it("unlock and email links act on a press, never on opening the page", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/unlock", method: "POST", body: { status: "done" } }]);
  show(createElement(LinkActionPage, { kind: "unlock", token: "tok", email: "a•••@example.test", onSignIn: vi.fn() }));
  expect(sent).toEqual([]);
  flushSync(() => buttonText(host, "Unlock account")!.click());
  await settle();
  expect(sent[0]).toMatchObject({ path: "/api/identity/unlock", body: { token: "tok" } });
  expect(host.textContent).toContain("Your account is unlocked.");
});

it("a confirmed email goes to the confirm route", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/email/confirm", method: "POST", body: { status: "done" } }]);
  show(createElement(LinkActionPage, { kind: "email-confirm", token: "tok", email: "n•••@example.test", onSignIn: vi.fn() }));
  flushSync(() => buttonText(host, "Confirm email")!.click());
  await settle();
  expect(sent[0].path).toBe("/api/identity/email/confirm");
  expect(host.textContent).toContain("Your email is confirmed.");
});
