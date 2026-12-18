// @vitest-environment happy-dom
// The GitHub row for a person's own sign-in in server mode (2026-12-17-21): that disconnecting does not revoke it on
// GitHub, and why nothing can be connected where the bot sandbox is off.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GithubSignInStatus } from "../../../shared/github-sign-in";
import { setLocale } from "@/lib/i18n";
import { createGithubSignInStore } from "@/lib/github-sign-in";
import { GithubAppCard } from "./GithubAppCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

async function show(status: GithubSignInStatus) {
  const store = createGithubSignInStore({ api: async () => status, timers: { set: (fn) => fn, clear: () => {} } });
  root = createRoot(host);
  await act(async () => { root!.render(createElement(GithubAppCard, { store })); });
  await act(async () => { await Promise.resolve(); });
}
const signedIn = (source: "dmzbot" | "token"): GithubSignInStatus => ({ state: "signed-in", login: "ana-fixture", source, scopes: [], checkedAt: 1, personal: true });
const revoke = () => host.querySelector<HTMLAnchorElement>("[data-github-revoke] a");

describe("a person's own GitHub in Apps", () => {
  it("says beside Disconnect that GitHub keeps the authorization, with where to revoke it", async () => {
    await show(signedIn("dmzbot"));
    expect(host.textContent).toContain("Disconnecting only removes it from here");
    expect(revoke()!.href).toBe("https://github.com/settings/applications");
  });

  it("points a pasted token at the tokens page", async () => {
    await show(signedIn("token"));
    expect(revoke()!.href).toBe("https://github.com/settings/personal-access-tokens");
  });

  it("says why nothing can be connected, and offers no Connect", async () => {
    await show({ state: "signed-out", download: false, personal: true, unavailable: true });
    expect(host.textContent).toContain("bot sandbox");
    expect(host.querySelector("[data-github-connect]")).toBeNull();
  });

  it("adds neither to the server's one sign-in", async () => {
    await show({ state: "signed-in", login: "ana-fixture", source: "dmzbot", scopes: [], checkedAt: 1 });
    expect(revoke()).toBeNull();
  });
});
