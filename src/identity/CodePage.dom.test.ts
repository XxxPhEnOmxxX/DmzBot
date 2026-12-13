// @vitest-environment happy-dom
// The code screen: six digits pasted send themselves, the countdown is silent, and resending waits its minute.
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { buttonText, byLabel, pasteInto, scriptFetch, settle, typeInto } from "@/testing/identity-dom";
import { CodePage } from "./CodePage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// One second at a time: each tick draws before the next is set.
const advance = async (ms: number) => { for (let spent = 0; spent < ms; spent += 1000) await act(async () => { await vi.advanceTimersByTimeAsync(1000); }); };

let host: HTMLDivElement;
let root: Root;
const props = { challengeId: "c1", email: "a•••@example.test", onDone: vi.fn(), onBack: vi.fn() };
beforeEach(() => {
  setLocale("en");
  props.onDone.mockReset();
  props.onBack.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(CodePage, props)));
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("says where the code went and asks for it as a one-time numeric code", () => {
  expect(host.textContent).toContain("We sent a code to a•••@example.test");
  const field = byLabel(host, "Verification code");
  expect(field.autocomplete).toBe("one-time-code");
  expect(field.getAttribute("inputmode")).toBe("numeric");
});

it("sends six pasted digits by itself", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/sign-in/code", method: "POST", body: { status: "done" } }]);
  pasteInto(byLabel(host, "Verification code"), "123 456");
  await settle();
  expect(sent[0].body).toEqual({ challengeId: "c1", code: "123456" });
  expect(props.onDone).toHaveBeenCalledOnce();
});

it("sends a typed code with Verify, and keeps the field for a wrong one with the error in an alert", async () => {
  scriptFetch([{ match: "/api/identity/sign-in/code", method: "POST", status: 401, body: { error: "x", errorKey: "serverError.identity.refused" } }]);
  typeInto(byLabel(host, "Verification code"), "654321");
  flushSync(() => host.querySelector("form")!.requestSubmit());
  await settle();
  expect(host.querySelector("[role=alert]")!.textContent).toBe("That code isn't right. Check it and try again.");
  expect(byLabel(host, "Verification code").value).toBe("");
  expect(document.activeElement).toBe(byLabel(host, "Verification code"));
});

it("counts down to a resend without announcing a second of it", async () => {
  const resend = buttonText(host, "Resend code")!;
  expect(resend.disabled).toBe(true);
  const live = [...host.querySelectorAll("[role=status], [aria-live]")].map((element) => element.textContent);
  expect(live.join(" ")).not.toMatch(/\d+ ?s\b/);
  const shown = host.querySelector("[data-resend-count]")!;
  expect(shown.getAttribute("aria-hidden")).toBe("true");
  const before = shown.textContent;
  await advance(5_000);
  expect(host.querySelector("[data-resend-count]")!.textContent).not.toBe(before);
  expect(host.querySelector("[role=status]")!.textContent).not.toMatch(/\d/);
});

it("lets the person resend after a minute, and starts the minute again", async () => {
  const { sent } = scriptFetch([{ match: "/api/identity/sign-in/code/resend", method: "POST", body: { status: "sent" } }]);
  await advance(60_500);
  const resend = buttonText(host, "Resend code")!;
  expect(resend.disabled).toBe(false);
  expect(host.querySelector("[role=status]")!.textContent).toBe("You can resend the code now.");
  flushSync(() => resend.click());
  await settle();
  expect(sent[0].body).toEqual({ challengeId: "c1" });
  expect(buttonText(host, "Resend code")!.disabled).toBe(true);
});

it("goes back to sign in with another account", () => {
  flushSync(() => buttonText(host, "Use another account")!.click());
  expect(props.onBack).toHaveBeenCalledOnce();
});
