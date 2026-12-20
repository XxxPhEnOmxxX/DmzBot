// @vitest-environment happy-dom
// Settings → Your account in the desktop app's window on a server in server mode: the same page a browser has, with what
// the desktop's own page showed besides (the week's spend, the organization sign-in).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetIdentity } from "@/identity/use-identity";
import { setLocale, t } from "@/lib/i18n";
import { forgetSharedSession } from "@/lib/session-reuse";
import { initialState, StoreContext } from "@/state/store";
import { buttonText, byLabel, typeInto } from "@/testing/identity-dom";
import type { Permission } from "../../../../shared/identity/permissions";
import { fullContext } from "../settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings-shell";
import { AccountPage } from "./AccountPages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let sent: { method: string; path: string; body: unknown }[];
let name: string;

beforeEach(() => {
  setLocale("en");
  forgetSharedSession();
  forgetIdentity();
  sent = [];
  name = "Ada";
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, "http://127.0.0.1").pathname;
    const method = init?.method ?? "GET";
    sent.push({ method, path, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    const me = () => ({
      person: { id: "p1", email: "ada@example.test", name, profile: { id: "member", kind: "member", name: "" } }, permissions: [], serverName: "Acme",
      mfa: { required: false, reason: null }, passwordChangedAt: 1, mustChangePassword: false, session: { expiresAt: 2, maxExpiresAt: 3, reauthUntil: null }, sensitiveBlockedUntil: null,
    });
    if (path === "/api/identity/me/name") { name = (JSON.parse(String(init!.body)) as { name: string }).name; return Response.json(me()); }
    if (path === "/api/identity/me") return Response.json(me());
    if (path === "/api/identity/me/devices") return Response.json({ devices: [] });
    if (path === "/api/usage/traces") return Response.json({ totals: { costUsd: 4.2 }, roots: [] });
    return Response.json({ error: "no route" }, { status: 404 });
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };

async function render(permissions: Permission[] = [], over: Partial<SettingsShell["ctx"]> = {}) {
  const ctx = fullContext({ desktop: true, here: false, home: true, advanced: false, identity: true, can: (permission) => permissions.includes(permission), ...over });
  const shell: SettingsShell = { ctx, place: { name: "Fixture office", kind: "server", color: null, named: true }, page: "account", anchor: null, go: vi.fn() };
  const state = { ...initialState, config: { profile: { name, email: "ada@example.test", aboutMe: "" } } as never, bots: [] as never };
  act(() => root.render(createElement(StoreContext.Provider, { value: { state, dispatch: vi.fn() } as never },
    createElement(SettingsShellContext.Provider, { value: shell }, createElement(AccountPage)))));
  await settle();
  return shell;
}

describe("Your account on the desktop, in server mode", () => {
  it("is the server's account page: password, address, devices and sign out", async () => {
    await render();
    for (const label of ["identity.account.changePassword", "identity.account.changeEmail", "settings.account.signOutShort"] as const) {
      expect(buttonText(host, t(label)), label).not.toBeNull();
    }
    expect(host.textContent).toContain(t("identity.account.devices"));
  });

  it("changes the person's own name", async () => {
    await render();
    await act(async () => buttonText(host, t("identity.account.changeName"))!.click());
    typeInto(byLabel(host, t("identity.field.name")), "Ada Byron");
    await act(async () => host.querySelector<HTMLFormElement>("[data-name-form]")!.requestSubmit());
    await settle();
    expect(sent).toContainEqual({ method: "POST", path: "/api/identity/me/name", body: { name: "Ada Byron" } });
    expect(host.querySelector("[data-account-name]")?.textContent).toBe("Ada Byron");
  });

  it("keeps the way to About you", async () => {
    const shell = await render();
    await act(async () => host.querySelector<HTMLElement>("[data-account-name-row]")!.click());
    expect(shell.go).toHaveBeenCalledWith("bots", "about-you");
  });

  it("keeps the week's spend for a person who may read usage, and asks for none otherwise", async () => {
    await render(["usage.manage"]);
    expect(host.querySelector("[data-plan-spent]")?.textContent).toContain("$4.20");
    act(() => root.unmount());
    root = createRoot(host);
    sent = [];
    await render([]);
    expect(host.querySelector("[data-plan-spent]")).toBeNull();
    expect(sent.map((call) => call.path)).not.toContain("/api/usage/traces");
  });

  it("is a browser's page without the desktop's rows", async () => {
    await render(["usage.manage"], { desktop: false });
    expect(host.querySelector("[data-plan-spent]")).toBeNull();
    expect(buttonText(host, t("identity.account.changeName"))).not.toBeNull();
  });
});

describe("Your account while /me has not answered", () => {
  it("still ends this browser's session, and offers nothing that asks who this is", async () => {
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(input, "http://127.0.0.1").pathname;
      if (path === "/api/identity/me") return Response.json({}, { status: 500 });
      if (path === "/api/auth/session") return Response.json({ kind: "session", id: "s1", label: "", email: "ada@example.test", permissions: [] });
      return answered(input, init);
    }));
    await render([], { desktop: false });
    expect(buttonText(host, t("settings.account.signOutShort"))).not.toBeNull();
    expect(buttonText(host, t("identity.account.changePassword"))).toBeNull();
    expect(host.querySelector("[data-account-name-row]")).toBeNull();
    expect(host.querySelector("[data-plan-spent]")).toBeNull();
  });
});
