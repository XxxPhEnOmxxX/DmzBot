// @vitest-environment happy-dom
// Settings → Your account: the profile this person has, and what a new script token may do. Security no longer asks
// about codes for members: each profile says so.
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { SecurityPage } from "@/components/settings/pages/SecurityPage";
import { setLocale } from "@/lib/i18n";
import { buttonText, byLabel, scriptFetch, settle, typeInto } from "@/testing/identity-dom";
import type { MeResponse } from "../../shared/identity/types";
import type { Permission } from "../../shared/identity/permissions";
import { IdentityAccount } from "./IdentityAccount";

let host: HTMLDivElement;
let root: Root;
const me = (permissions: Permission[]): MeResponse => ({
  person: { id: "p1", email: "ada@example.test", name: "Ada", profile: { id: "x1", kind: "custom", name: "Finance team" } }, permissions,
  language: "", serverName: "Acme", mfa: { required: false, reason: null }, passwordChangedAt: 1, mustChangePassword: false,
  session: { expiresAt: 2, maxExpiresAt: 3, reauthUntil: null }, sensitiveBlockedUntil: null,
});
const mount = async (node: ReactNode) => { flushSync(() => root.render(createElement(SettingsLook.Provider, { value: true }, node))); await settle(); };
const choices = () => [...host.querySelectorAll<HTMLButtonElement>("[data-token-permissions] [role=switch]")];
const names = () => [...host.querySelectorAll("[data-token-permission-name]")].map((element) => element.textContent);
const ROUTES = [{ match: /devices/, body: { devices: [] } }, { match: /me\/tokens$/, method: "GET", body: { tokens: [] } }];

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("Your account", () => {
  it("names the person's profile", async () => {
    scriptFetch(ROUTES);
    await mount(createElement(IdentityAccount, { me: me([]), advanced: false }));
    const row = [...host.querySelectorAll("[data-setting-row]")].find((element) => element.textContent?.includes("Profile"))!;
    expect(row.textContent).toContain("Finance team");
  });

  it("offers a new token only the everyday permissions the person has, all off", async () => {
    scriptFetch(ROUTES);
    await mount(createElement(IdentityAccount, { me: me(["audit.view", "bots.manage", "bots.create", "rooms.create", "tokens.create"]), advanced: true }));
    expect(names()).toEqual(["Create bots", "Create rooms"]);
    expect(choices().map((control) => control.getAttribute("aria-checked"))).toEqual(["false", "false"]);
  });

  it("offers for a token what the profile holds, webhooks without managing everyone's bots included", async () => {
    scriptFetch(ROUTES);
    await mount(createElement(IdentityAccount, { me: me(["connections.own", "webhooks.create", "rooms.create", "tokens.create"]), advanced: true }));
    expect(names()).toEqual(["Create rooms", "Connect personal apps", "Create webhooks and bot API"]);
  });

  it("creates a token with what was turned on", async () => {
    const { sent } = scriptFetch([...ROUTES, { match: /me\/tokens$/, method: "POST", body: { token: "dmz_new", info: {} } }]);
    await mount(createElement(IdentityAccount, { me: me(["rooms.create", "routines.create", "tokens.create"]), advanced: true }));
    typeInto(byLabel(host, "Name"), "nightly");
    flushSync(() => choices()[1].click());
    flushSync(() => host.querySelector<HTMLFormElement>("[data-token-permissions]")!.closest("form")!.requestSubmit());
    await settle();
    expect(sent.find((call) => call.method === "POST" && call.path === "/api/identity/me/tokens")!.body)
      .toEqual({ name: "nightly", days: 30, permissions: ["routines.create"] });
    expect(choices().every((control) => control.getAttribute("aria-checked") === "false")).toBe(true);
  });

  it("keeps the tokens to revoke, with no way to make one, for a person who cannot create them", async () => {
    scriptFetch([{ match: /devices/, body: { devices: [] } }, { match: /me\/tokens$/, body: { tokens: [{ id: "t1", name: "old", prefix: "dmz_ab", createdAt: 1, expiresAt: 2, lastUsedAt: null, permissions: [] }] } }]);
    await mount(createElement(IdentityAccount, { me: me(["rooms.create"]), advanced: true }));
    expect(host.textContent).toContain("chats only");
    expect(buttonText(host, "Revoke")).not.toBeNull();
    expect(buttonText(host, "Create token")).toBeNull();
    expect(choices()).toHaveLength(0);
  });
});

describe("Security", () => {
  it("has no switch for codes asked of members", async () => {
    scriptFetch([{ match: "/api/identity/policy", body: { inviteDomain: null } }, { match: "/api/identity/smtp", body: { configured: false, source: "settings", settings: null, lastSentAt: null, lastError: null } }]);
    await mount(createElement(SecurityPage));
    expect(host.querySelectorAll('[data-settings-block="policy"] [role=switch]').length).toBe(0);
    expect(host.textContent).not.toMatch(/members/i);
  });
});

describe("Ending a session or a token", () => {
  const confirm = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const click = async (target: HTMLElement | null) => { flushSync(() => target!.click()); await settle(); };
  const device = (id: string, current: boolean) => ({ id, label: `Browser ${id}`, platform: "Linux", ipPrefix: "", lastSeenAt: 1, current });
  const open = async (failing = false) => {
    const answer = failing ? { status: 409, body: { error: "Could not do that. Try again." } } : { body: { ok: true } };
    const { sent } = scriptFetch([
      { match: /me\/devices$/, method: "GET", body: { devices: [device("d1", true), device("d2", false)] } },
      { match: /me\/tokens$/, method: "GET", body: { tokens: [{ id: "t1", name: "nightly", prefix: "dmz_ab", createdAt: 1, expiresAt: 2, lastUsedAt: null, permissions: [] }] } },
      { match: /me\/(devices|tokens)\//, ...answer },
    ]);
    await mount(createElement(IdentityAccount, { me: me([]), advanced: true }));
    return () => sent.filter((call) => call.method !== "GET").map((call) => `${call.method} ${call.path}`);
  };
  const block = (name: string) => host.querySelector<HTMLElement>(`[data-settings-block="${name}"]`)!;

  it("asks before revoking a token, saying what follows", async () => {
    const writes = await open();
    await click(buttonText(block("script-tokens"), "Revoke"));
    expect(writes()).toEqual([]);
    expect(confirm()!.textContent).toContain("stop working");
    await click(buttonText(confirm()!, "Cancel"));
    expect(confirm()).toBeNull();
    expect(writes()).toEqual([]);
    await click(buttonText(block("script-tokens"), "Revoke"));
    await click(buttonText(confirm()!, "Revoke"));
    expect(confirm()).toBeNull();
    expect(writes()).toEqual(["DELETE /api/identity/me/tokens/t1"]);
  });

  it.each([
    ["Sign out", "DELETE /api/identity/me/devices/d2"],
    ["Sign out the others", "POST /api/identity/me/devices/sign-out-others"],
  ])("runs %s at once, since it only asks for a new sign-in", async (label, write) => {
    const writes = await open();
    await click(buttonText(block("devices"), label));
    expect(confirm()).toBeNull();
    expect(writes()).toEqual([write]);
  });

  it.each([["devices", "Sign out"], ["devices", "Sign out the others"], ["script-tokens", "Revoke"]])("says when ending fails in %s: %s", async (where, label) => {
    await open(true);
    await click(buttonText(block(where), label));
    if (where === "script-tokens") await click(buttonText(confirm()!, label));
    expect(block(where).querySelector('[role="alert"]')!.textContent).toContain("Try again");
  });
});
