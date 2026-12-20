// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { DeviceSignInProgress, type DeviceSignInStatus } from "./DeviceSignIn";

const waiting: DeviceSignInStatus = {
  phase: "waiting", flowId: "fixture-flow", authorizationUrl: "https://auth.openai.com/codex/device",
  userCode: "ABCD-12345", expiresAt: "2030-01-01T12:00:00.000Z",
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("in a browser, the sign-in link is the page's own link: its click is left to the browser", () => {
  vi.stubGlobal("ogb", undefined);
  flushSync(() => root.render(createElement(DeviceSignInProgress, { auth: waiting })));
  const link = host.querySelector<HTMLAnchorElement>("a[href='https://auth.openai.com/codex/device']")!;
  let leftToBrowser: boolean | null = null;
  // Last in the bubble: reads what the page's own handler did, then keeps the test from navigating.
  document.addEventListener("click", (event) => { leftToBrowser = !event.defaultPrevented; event.preventDefault(); }, { once: true });
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  expect(leftToBrowser).toBe(true);
});
