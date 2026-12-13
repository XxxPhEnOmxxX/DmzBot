// @vitest-environment happy-dom
// Settings → Profiles in server mode: the list, the editor and what it refuses.
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { buttonText, byLabel, scriptFetch, settle, typeInto, type Scripted } from "@/testing/identity-dom";
import { PERMISSIONS, type Permission } from "../../shared/identity/permissions";
import type { MeResponse, ProfileInfo } from "../../shared/identity/types";
import { clearProfileDrafts } from "./profile-draft";
import { ProfilesPage } from "./ProfilesPage";
import { forgetIdentity, reloadIdentity } from "./use-identity";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const profile = (over: Partial<ProfileInfo>): ProfileInfo => ({
  id: "x", kind: "custom", name: "X", requiresCode: false, permissions: [], people: 0, updatedAt: 7, editable: true, assignable: true, ...over,
});
const everything = [...PERMISSIONS];
const MINE: Permission[] = ["profiles.manage", "audit.view", "usage.manage", "rooms.create", "routines.create"];
const LIST = [
  profile({ id: "owner", kind: "owner", name: "", permissions: everything, requiresCode: true, people: 1, editable: false, assignable: false }),
  profile({ id: "mine", name: "Chefia", permissions: MINE, requiresCode: true, people: 1 }),
  profile({ id: "fin", name: "Financeiro", permissions: ["audit.view", "usage.manage"], requiresCode: true, people: 3 }),
  profile({ id: "plain", name: "Plain", permissions: ["rooms.create"], people: 0 }),
  profile({ id: "ti", name: "TI", permissions: ["server.manage"], requiresCode: true, people: 2, editable: false }),
];
const me = (permissions: Permission[]): MeResponse => ({
  person: { id: "p1", email: "ada@example.test", name: "Ada", profile: { id: "mine", kind: "custom", name: "Chefia" } }, permissions, serverName: "Acme",
  mfa: { required: false, reason: null }, passwordChangedAt: 1, mustChangePassword: false, session: { expiresAt: 2, maxExpiresAt: 3, reauthUntil: null }, sensitiveBlockedUntil: null,
});

let host: HTMLDivElement;
let root: Root;
let script: Scripted[];
let sent: ReturnType<typeof scriptFetch>["sent"];

const serve = (extra: Scripted[] = [], mine: Permission[] = MINE) => {
  script = [...extra, { match: "/api/identity/me", body: me(mine) }, { match: "/api/identity/profiles", method: "GET", body: { profiles: LIST } }];
  ({ sent } = scriptFetch(script));
};
const wait = async () => { await act(async () => { await settle(); }); };
const mount = async (node: ReactNode = createElement(ProfilesPage)) => {
  await act(async () => { root.render(createElement(SettingsLook.Provider, { value: true }, node)); });
  await wait();
};
const click = async (target: HTMLElement | null) => { await act(async () => { target!.click(); }); await wait(); };
const rowOf = (name: string) => [...host.querySelectorAll("li")].find((li) => li.querySelector("[data-data-list-title]")?.textContent === name)!;
const open = async (name: string) => click(rowOf(name).querySelector<HTMLButtonElement>("[data-data-list-open]"));
const toggle = (name: string): HTMLButtonElement => {
  const found = [...host.querySelectorAll<HTMLButtonElement>("[role=switch]")].find((element) => document.getElementById(element.getAttribute("aria-labelledby")!)?.textContent === name);
  if (!found) throw new Error(`No switch ${name}`);
  return found;
};
const described = (element: Element) => (element.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
const menuItem = async (label: string) => {
  await click(host.querySelector<HTMLButtonElement>('[aria-label="More profile actions"]'));
  return [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent?.includes(label))!;
};
const writes = () => sent.filter((call) => call.method !== "GET");
const CODE = "Ask for a code at sign-in";

beforeEach(() => {
  setLocale("en");
  forgetIdentity();
  clearProfileDrafts();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("the list of profiles", () => {
  it("says what each one gives, how many people have it and whether it asks for a code; the Owner has no action", async () => {
    serve();
    await mount();
    expect(rowOf("Owner").textContent).toContain("All permissions");
    expect(rowOf("Owner").querySelector("button")).toBeNull();
    expect(rowOf("Financeiro").textContent).toContain("2 permissions");
    expect(rowOf("Financeiro").textContent).toContain("3 people");
    expect(rowOf("Financeiro").textContent).toContain("Code at sign-in");
    expect(rowOf("Plain").textContent).toContain("1 permission");
    expect(rowOf("Plain").textContent).not.toContain("Code at sign-in");
    expect(buttonText(host, "New profile")).not.toBeNull();
  });
});

describe("the editor", () => {
  it("turns the code on and locks it with the first administrative permission, and frees it with the last", async () => {
    serve();
    await mount();
    await open("Plain");
    expect(toggle(CODE).getAttribute("aria-checked")).toBe("false");
    await click(toggle("View audit"));
    expect(toggle(CODE).getAttribute("aria-checked")).toBe("true");
    expect(toggle(CODE).disabled).toBe(true);
    expect(described(toggle(CODE))).toContain("On because this profile has administrative permissions");
    await click(toggle("View audit"));
    expect(toggle(CODE).getAttribute("aria-checked")).toBe("false");
    expect(toggle(CODE).disabled).toBe(false);
  });

  it("shows the footer only with a change, says how many people have the profile, and Cancel goes back to what is saved", async () => {
    serve();
    await mount();
    await open("Financeiro");
    expect(buttonText(host, "Save")).toBeNull();
    await click(toggle("Create rooms"));
    expect(host.querySelector('[role="status"]')!.textContent).toContain("3 people have this profile. The change applies on their next action.");
    await click(buttonText(host, "Cancel"));
    expect(toggle("Create rooms").getAttribute("aria-checked")).toBe("false");
    expect(buttonText(host, "Save")).toBeNull();
    expect(writes()).toEqual([]);
  });

  it("disables what the editor does not have, saying why", async () => {
    serve();
    await mount();
    await open("Financeiro");
    expect(toggle("Server settings and backup").disabled).toBe(true);
    expect(described(toggle("Server settings and backup"))).toContain("You don't have this permission");
    expect(host.textContent).toContain("You don't have this permission");
    expect(toggle("View audit").disabled).toBe(false);
  });

  it("opens read only when the profile has more than the editor", async () => {
    serve();
    await mount();
    await open("TI");
    const switches = [...host.querySelectorAll<HTMLButtonElement>("[role=switch]")];
    expect(switches.length).toBeGreaterThan(PERMISSIONS.length);
    expect(switches.every((element) => element.disabled)).toBe(true);
    expect(byLabel(host, "Name").disabled).toBe(true);
    expect(host.textContent).toContain("This profile has permissions you don't have.");
  });

  it("duplicates into a filled editor without saving, and keeps Delete off while people have the profile", async () => {
    serve();
    await mount();
    await open("Financeiro");
    const remove = await menuItem("Delete");
    expect(remove.disabled).toBe(true);
    expect(remove.textContent).toContain("3 people have this profile");
    await click([...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent?.includes("Duplicate"))!);
    expect(byLabel(host, "Name").value).toBe("Financeiro copy");
    expect(toggle("View audit").getAttribute("aria-checked")).toBe("true");
    expect(buttonText(host, "Create profile")).not.toBeNull();
    expect(writes()).toEqual([]);
  });

  it("creates the profile of the draft", async () => {
    serve([{ match: "/api/identity/profiles", method: "POST", body: { profile: profile({ id: "new1", name: "Obras" }) } }]);
    await mount();
    await click(buttonText(host, "New profile"));
    typeInto(byLabel(host, "Name"), "Obras");
    await click(toggle("View audit"));
    await click(buttonText(host, "Create profile"));
    expect(writes()).toEqual([{ method: "POST", path: "/api/identity/profiles", body: { name: "Obras", requiresCode: true, permissions: ["audit.view"] } }]);
  });

  it("keeps the draft on a conflict, and reloading is what drops it", async () => {
    serve([{ match: "/api/identity/profiles/fin", method: "PATCH", status: 409, body: { error: "stale", code: "profile_changed" } }]);
    await mount();
    await open("Financeiro");
    await click(toggle("Create rooms"));
    await click(buttonText(host, "Save"));
    expect(writes()[0]!.body).toEqual({ name: "Financeiro", requiresCode: true, permissions: ["audit.view", "usage.manage", "rooms.create"], updatedAt: 7 });
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Someone else changed this profile. Reload to see it.");
    expect(toggle("Create rooms").getAttribute("aria-checked")).toBe("true");
    await click(buttonText(host, "Reload"));
    expect(toggle("Create rooms").getAttribute("aria-checked")).toBe("false");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("answers where the person clicked: the refusal and Saved stay in the bar that holds Save", async () => {
    serve([{ match: "/api/identity/profiles/fin", method: "PATCH", status: 409, body: { error: "stale", code: "profile_changed" } }]);
    await mount();
    await open("Financeiro");
    await click(toggle("Create rooms"));
    await click(buttonText(host, "Save"));
    const bar = () => host.querySelector<HTMLElement>("[data-save-bar]")!;
    expect(bar().querySelector('[role="alert"]')!.textContent).toContain("Someone else changed this profile.");
    expect(buttonText(bar(), "Reload")).not.toBeNull();
    script.unshift({ match: "/api/identity/profiles/fin", method: "PATCH", body: { profile: LIST[2] } });
    await click(buttonText(bar(), "Save"));
    expect(bar().textContent).toContain("Saved.");
    expect(buttonText(bar(), "Save")).toBeNull();
  });

  it("asks for the password on reauth_required and saves again", async () => {
    serve([{ match: "/api/identity/profiles/fin", method: "PATCH", status: 401, body: { error: "confirm", code: "reauth_required" } }]);
    await mount();
    await open("Financeiro");
    await click(toggle("Create rooms"));
    await click(buttonText(host, "Save"));
    script.unshift({ match: "/api/identity/reauth", method: "POST", body: { status: "done" } },
      { match: "/api/identity/profiles/fin", method: "PATCH", body: { profile: profile({ id: "fin", name: "Financeiro", updatedAt: 8 }) } });
    typeInto(byLabel(document.body, "Password"), "a-long-password");
    await act(async () => { document.querySelector<HTMLFormElement>("#identity-reauth")!.requestSubmit(); });
    await wait();
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual(["PATCH /api/identity/profiles/fin", "POST /api/identity/reauth", "PATCH /api/identity/profiles/fin"]);
  });

  it("gives way to the no-access line when profiles.manage is lost, and repeats no request", async () => {
    serve();
    await mount();
    await open("Financeiro");
    await click(toggle("Create rooms"));
    script.unshift({ match: "/api/identity/me", body: me(["audit.view"]) });
    const before = sent.filter((call) => call.path.startsWith("/api/identity/profiles")).length;
    await act(async () => { await reloadIdentity({ keepServer: true }); });
    await wait();
    expect(host.textContent).toContain("You don't have access to this page.");
    expect(host.querySelector("[role=switch]")).toBeNull();
    expect(sent.filter((call) => call.path.startsWith("/api/identity/profiles")).length).toBe(before);
    expect(writes()).toEqual([]);
  });

  it("keeps the draft while the Settings window is open", async () => {
    serve();
    await mount();
    await open("Financeiro");
    await click(toggle("Create rooms"));
    await mount(createElement("div"));
    await mount();
    await open("Financeiro");
    expect(toggle("Create rooms").getAttribute("aria-checked")).toBe("true");
    clearProfileDrafts();
    await mount(createElement("div"));
    await mount();
    await open("Financeiro");
    expect(toggle("Create rooms").getAttribute("aria-checked")).toBe("false");
  });
});
