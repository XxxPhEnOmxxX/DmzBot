// @vitest-environment happy-dom
// Settings: Your account, People, Security and the reauthentication dialog.
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { SecurityPage } from "@/components/settings/pages/SecurityPage";
import { fullContext, visiblePages } from "@/components/settings/settings-index";
import { setLocale } from "@/lib/i18n";
import { buttonText, byLabel, scriptFetch, settle, typeInto } from "@/testing/identity-dom";
import type { MeResponse } from "../../shared/identity/types";
import { IdentityAccount } from "./IdentityAccount";
import { IdentityPeople } from "./IdentityPeople";
import { forgetIdentity } from "./use-identity";

let host: HTMLDivElement;
let root: Root;
const me = (role: "owner" | "admin" | "member", mfa: MeResponse["mfa"] = { required: false, reason: null }): MeResponse => ({
  person: { id: "p1", email: "ada@example.test", name: "Ada", profile: { id: role, kind: role, name: "" } }, permissions: [], language: "", serverName: "Acme", mfa, passwordChangedAt: 1, mustChangePassword: false,
  session: { expiresAt: 2, maxExpiresAt: 3, reauthUntil: null }, sensitiveBlockedUntil: null,
});
const mount = async (node: ReactNode) => { flushSync(() => root.render(createElement(SettingsLook.Provider, { value: true }, node))); await settle(); };
const click = async (button: HTMLElement | null) => { flushSync(() => button!.click()); await settle(); };
const DEVICES = { devices: [{ id: "d1", label: "This laptop", platform: "Windows", ipPrefix: "10.0.0.x", lastSeenAt: 1, current: true }, { id: "d2", label: "Phone", platform: "iOS", ipPrefix: null, lastSeenAt: 1, current: false }] };

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("which pages show", () => {
  const server = (over: object) => fullContext(over);
  const ids = (ctx: ReturnType<typeof fullContext>) => visiblePages(ctx).map((page) => page.id);
  it("offers Security and People to an admin, in Simple too", () => {
    expect(ids({ ...server({}), advanced: false })).toEqual(expect.arrayContaining(["security", "people"]));
  });
  it("offers neither to a member", () => {
    expect(ids(server({ can: () => false }))).not.toContain("security");
    expect(ids(server({ can: () => false }))).not.toContain("people");
  });
});

describe("Your account", () => {
  it("states the code by email without a control to change it", async () => {
    scriptFetch([{ match: /devices/, body: DEVICES }]);
    await mount(createElement(IdentityAccount, { me: me("admin", { required: true, reason: "permissions" }), advanced: false }));
    const row = [...host.querySelectorAll("[data-setting-row]")].find((element) => element.textContent?.includes("Code by email"))!;
    expect(row.textContent).toContain("because of your role");
    expect(row.querySelectorAll("button, input, select, [role=switch]").length).toBe(0);
  });

  it("ends one device, and the others, through their routes", async () => {
    const { sent } = scriptFetch([{ match: /me\/devices$/, method: "GET", body: DEVICES }, { match: /devices\/d2/, method: "DELETE", body: { ok: true } }, { match: /sign-out-others/, method: "POST", body: { ended: 1 } }]);
    await mount(createElement(IdentityAccount, { me: me("member"), advanced: false }));
    await click(buttonText(host, "Sign out"));
    expect(sent).toContainEqual(expect.objectContaining({ method: "DELETE", path: "/api/identity/me/devices/d2" }));
    await click(buttonText(host, "Sign out the others"));
    expect(sent).toContainEqual(expect.objectContaining({ method: "POST", path: "/api/identity/me/devices/sign-out-others" }));
  });

  it("shows script tokens only in Advanced", async () => {
    scriptFetch([{ match: /devices/, body: DEVICES }, { match: /tokens/, body: { tokens: [] } }]);
    await mount(createElement(IdentityAccount, { me: me("member"), advanced: false }));
    expect(host.textContent).not.toContain("Script tokens");
    await mount(createElement(IdentityAccount, { me: me("member"), advanced: true }));
    expect(host.textContent).toContain("Script tokens");
  });

  it("asks for the password again on reauth_required and repeats the change", async () => {
    let first = true;
    const { sent } = scriptFetch([
      { match: /devices/, body: DEVICES },
      { match: "/api/identity/reauth", method: "POST", body: { status: "done", reauthUntil: 9 } },
    ]);
    const base = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input) === "/api/identity/me/password") {
        sent.push({ method: "POST", path: String(input), body: JSON.parse(String(init?.body)) });
        if (first) { first = false; return new Response(JSON.stringify({ error: "x", errorKey: "serverError.identity.reauthRequired", code: "reauth_required" }), { status: 401 }); }
        return new Response(JSON.stringify({ status: "done" }), { status: 200 });
      }
      return base(input, init);
    }));
    await mount(createElement(IdentityAccount, { me: me("member"), advanced: false }));
    await click(buttonText(host, "Change password"));
    typeInto(byLabel(host, "Current password"), "old password long");
    typeInto(byLabel(host, "New password"), "a brand new password");
    flushSync(() => host.querySelector("form")!.requestSubmit());
    await settle();
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Confirm it's you");
    typeInto(byLabel(dialog as HTMLElement, "Password"), "old password long");
    await click(buttonText(dialog as HTMLElement, "Confirm"));
    expect(sent.filter((call) => call.path === "/api/identity/me/password")).toHaveLength(2);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });
});

describe("People", () => {
  const PEOPLE = { people: [
    { id: "p1", email: "ada@example.test", name: "Ada", profile: { id: "owner", kind: "owner", name: "" }, manageable: false, state: "active", locked: false, mfaException: "follow", mustChangePassword: false, lastSignInAt: 5 },
    { id: "p2", email: "bo@example.test", name: "Bo", profile: { id: "member", kind: "member", name: "" }, manageable: true, state: "active", locked: true, mfaException: "follow", mustChangePassword: false, lastSignInAt: null },
    { id: "p3", email: "cy@example.test", name: "", profile: { id: "member", kind: "member", name: "" }, manageable: true, state: "invited", locked: false, mfaException: "follow", mustChangePassword: false, lastSignInAt: null },
  ] };
  it("says the invite was emailed, with no link", async () => {
    scriptFetch([{ match: "/api/identity/people", body: PEOPLE }, { match: "/api/identity/invites", method: "POST", body: { id: "p4" } }, { match: /invites\/p3\/resend/, method: "POST", body: { id: "p3" } }]);
    await mount(createElement(IdentityPeople, { selfId: "p1" }));
    typeInto(host.querySelector<HTMLInputElement>('input[type=email]')!, "dee@example.test");
    flushSync(() => host.querySelector("form")!.requestSubmit());
    await settle();
    expect(host.textContent).toContain("We emailed the invite to dee@example.test.");
    expect(host.querySelector("[data-mailed-link]")).toBeNull();
    await click(buttonText(host, "Send again"));
    expect(host.textContent).toContain("We emailed the invite to cy@example.test.");
    expect(host.querySelector("[data-mailed-link]")).toBeNull();
  });
  it("shows the link once when the email could not be sent, and lists every state", async () => {
    const { sent } = scriptFetch([{ match: "/api/identity/people", body: PEOPLE }, { match: "/api/identity/invites", method: "POST", body: { id: "p4", link: "https://x.test/convite#tok" } }]);
    await mount(createElement(IdentityPeople, { selfId: "p1" }));
    expect(host.textContent).toMatch(/Locked/);
    expect(host.textContent).toMatch(/Invited/);
    typeInto(host.querySelector<HTMLInputElement>('input[type=email]')!, "dee@example.test");
    flushSync(() => host.querySelector("form")!.requestSubmit());
    await settle();
    expect(sent.find((call) => call.path === "/api/identity/invites")!.body).toEqual({ email: "dee@example.test", profileId: "member" });
    expect(host.querySelector("[data-mailed-link]")!.textContent).toContain("https://x.test/convite#tok");
    expect(host.querySelector("[data-mailed-link]")!.textContent).toContain("couldn't be sent");
  });
  it("opens a person's panel with unlock for a locked one", async () => {
    const { sent } = scriptFetch([{ match: "/api/identity/people", body: PEOPLE }, { match: /people\/p2\/unlock/, method: "POST", body: { ok: true } }]);
    await mount(createElement(IdentityPeople, { selfId: "p1" }));
    await click(host.querySelectorAll<HTMLButtonElement>("[data-data-list-open]")[1]);
    await click(buttonText(document.body, "Unlock"));
    expect(sent).toContainEqual(expect.objectContaining({ method: "POST", path: "/api/identity/people/p2/unlock" }));
  });
});

describe("Security", () => {
  const signedIn = { match: "/api/identity/me", body: { ...me("owner"), permissions: ["security.manage"] } };
  beforeEach(() => forgetIdentity());
  const smtp = (source: "env" | "settings") => ({ configured: true, source, settings: { preset: "custom", host: "smtp.example.test", port: 587, security: "starttls", user: "u", from: "a@example.test", passwordConfigured: true }, lastSentAt: null, lastError: null });
  it("leaves the mail fields read only when the environment decides", async () => {
    scriptFetch([signedIn, { match: "/api/identity/policy", body: { inviteDomain: null } }, { match: "/api/identity/smtp", body: smtp("env") }]);
    await mount(createElement(SecurityPage));
    expect(host.textContent).toContain("comes from the server's environment");
    expect(host.querySelector<HTMLInputElement>('input[name="host"]')!.disabled).toBe(true);
  });
  it("saves the invite domain through the policy route", async () => {
    const { sent } = scriptFetch([signedIn, { match: "/api/identity/policy", method: "GET", body: { inviteDomain: null } }, { match: "/api/identity/policy", method: "PATCH", body: { inviteDomain: "example.test" } }, { match: "/api/identity/smtp", body: smtp("settings") }]);
    await mount(createElement(SecurityPage));
    typeInto(host.querySelector<HTMLInputElement>("form input")!, "example.test");
    flushSync(() => host.querySelector("form")!.requestSubmit());
    await settle();
    expect(sent.find((call) => call.method === "PATCH")!.body).toEqual({ inviteDomain: "example.test" });
  });
});
