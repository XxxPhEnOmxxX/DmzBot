// @vitest-environment happy-dom
// Settings → People with profiles: what can be given, what a change does before it is saved, and who cannot be changed.
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { buttonText, scriptFetch, settle, typeInto } from "@/testing/identity-dom";
import { openSelect, pickOption } from "@/testing/select";
import type { PersonInfo, ProfileInfo } from "../../shared/identity/types";
import { askPerson } from "./asked-person";
import { IdentityPeople } from "./IdentityPeople";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const profile = (over: Partial<ProfileInfo>): ProfileInfo => ({
  id: "x", kind: "custom", name: "X", requiresCode: false, permissions: [], people: 0, updatedAt: 1, editable: true, assignable: true, ...over,
});
const PROFILES = [
  profile({ id: "member", kind: "member", name: "" }),
  profile({ id: "fin", name: "Financeiro", permissions: ["usage.manage"], requiresCode: true }),
  profile({ id: "ti", name: "TI", permissions: ["server.manage"], requiresCode: true, assignable: false }),
];
const person = (over: Partial<PersonInfo>): PersonInfo => ({
  id: "p2", email: "diego@example.test", name: "Diego", profile: { id: "member", kind: "member", name: "" }, manageable: true,
  state: "active", locked: false, mfaException: "follow", mustChangePassword: false, lastSignInAt: null, ...over,
});

let host: HTMLDivElement;
let root: Root;
let sent: ReturnType<typeof scriptFetch>["sent"];

const serve = (people: PersonInfo[]) => {
  ({ sent } = scriptFetch([
    { match: "/api/identity/people", body: { people } },
    { match: "/api/identity/profiles", body: { profiles: PROFILES } },
    { match: /people\/p2$/, method: "PATCH", body: { ok: true } },
  ]));
};
const wait = async () => { await act(async () => { await settle(); }); };
const mount = async () => {
  await act(async () => { root.render(createElement(SettingsLook.Provider, { value: true }, createElement(IdentityPeople, { selfId: "p1" }))); });
  await wait();
};
const click = async (target: HTMLElement | null) => { await act(async () => { target!.click(); }); await wait(); };
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const trigger = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((element) => element.textContent === label)!;
  return document.getElementById(found.htmlFor)!;
};
const offered = async (label: string) => {
  const menu = await openSelect(trigger(label));
  return [...menu.querySelectorAll('[role="option"]')].map((option) => option.textContent);
};
const writes = () => sent.filter((call) => call.method !== "GET");

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("People and profiles", () => {
  it("offers only profiles that can be given", async () => {
    serve([person({})]);
    await mount();
    expect(await offered("Profile")).toEqual(["Member", "Financeiro"]);
  });

  it("says what saving will do, and changes nothing until Save profile", async () => {
    serve([person({})]);
    await mount();
    await click(host.querySelector<HTMLButtonElement>("[data-data-list-open]"));
    expect(buttonText(dialog(), "Save profile")!.disabled).toBe(true);
    await pickOption(dialog().querySelector("[data-person-profile]")!, "fin");
    await wait();
    expect(dialog().textContent).toContain("Diego signs out of all devices and signs in again with a code by email.");
    expect(writes()).toEqual([]);
    await click(buttonText(dialog(), "Save profile"));
    expect(writes()).toEqual([{ method: "PATCH", path: "/api/identity/people/p2", body: { profileId: "fin" } }]);
  });

  it("names the profile that requires the code instead of an exception to choose", async () => {
    serve([person({ profile: { id: "fin", kind: "custom", name: "Financeiro" } })]);
    await mount();
    await click(host.querySelector<HTMLButtonElement>("[data-data-list-open]"));
    expect(dialog().textContent).toContain("Required by the Financeiro profile");
    expect([...dialog().querySelectorAll("label")].map((label) => label.textContent)).toEqual(["Profile"]);
  });

  it("opens who cannot be changed read only, with the reason", async () => {
    serve([person({ manageable: false, profile: { id: "ti", kind: "custom", name: "TI" } })]);
    await mount();
    await click(host.querySelector<HTMLButtonElement>("[data-data-list-open]"));
    expect(dialog().textContent).toContain("This person has permissions you don't have.");
    expect(buttonText(dialog(), "Save profile")).toBeNull();
    expect(buttonText(dialog(), "Turn off")).toBeNull();
    expect(dialog().querySelector("[data-person-profile]")).toBeNull();
  });

  it("opens a person from the whole row, which shows initials, profile and state", async () => {
    serve([person({ name: "Diego Prado", locked: true }), person({ id: "p3", name: "", email: "marcos@example.test", state: "invited" })]);
    await mount();
    const [open, invited] = [...host.querySelectorAll("li")];
    const button = open.querySelector<HTMLButtonElement>("[data-data-list-open]")!;
    for (const text of ["DP", "Diego Prado", "diego@example.test", "Member", "Locked"]) expect(button.textContent).toContain(text);
    expect(buttonText(host, "Open")).toBeNull();
    expect(invited.querySelector("[data-data-list-open]")).toBeNull();
    expect(buttonText(invited, "Send again")).not.toBeNull();
    await click(button);
    expect(dialog().textContent).toContain("diego@example.test");
  });

  it("says the reset link was mailed, and shows it only when the mail could not be sent", async () => {
    const link = "https://dmz.example.test/redefinir#synthetic";
    const reset = { match: /reset-link$/, method: "POST", body: {} as { link?: string } };
    ({ sent } = scriptFetch([
      reset,
      { match: "/api/identity/people", body: { people: [person({})] } },
      { match: "/api/identity/profiles", body: { profiles: PROFILES } },
    ]));
    await mount();
    await click(host.querySelector<HTMLButtonElement>("[data-data-list-open]"));
    await click(buttonText(dialog(), "Make a reset link"));
    expect(dialog().textContent).toContain("We emailed the link to diego@example.test.");
    expect(dialog().querySelector("[data-mailed-link]")).toBeNull();

    reset.body = { link };
    await click(buttonText(dialog(), "Make a reset link"));
    expect(dialog().querySelector("[data-mailed-link]")!.textContent).toContain(link);
    expect(dialog().textContent).toContain("The email couldn't be sent.");
    expect(dialog().textContent).not.toContain("We emailed the link");
  });

  it("offers to try again when the list cannot be read", async () => {
    const script = [{ match: "/api/identity/people", status: 500, body: { error: "down" } }, { match: "/api/identity/profiles", body: { profiles: PROFILES } }];
    ({ sent } = scriptFetch(script));
    await mount();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    script.unshift({ match: "/api/identity/people", status: 200, body: { people: [person({})] } } as never);
    await click(buttonText(host, "Try again"));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector("[data-data-list-title]")!.textContent).toBe("Diego");
  });

  it("searches by name or e-mail from ten people on", async () => {
    const many = Array.from({ length: 10 }, (_, index) => person({ id: `p${index + 2}`, name: `Person ${index}`, email: `u${index}@example.test` }));
    serve(many.slice(0, 9));
    await mount();
    expect(host.querySelector('[aria-label="Search by name or email"]')).toBeNull();
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    serve(many);
    await mount();
    typeInto(host.querySelector<HTMLInputElement>('[aria-label="Search by name or email"]')!, "u7@");
    await wait();
    const names = [...host.querySelectorAll("[data-data-list-title]")].map((element) => element.textContent);
    expect(names).toEqual(["Person 7"]);
    typeInto(host.querySelector<HTMLInputElement>('[aria-label="Search by name or email"]')!, "nobody");
    await wait();
    expect(host.textContent).toContain("No one matches.");
  });
});

describe("Actions that cannot simply be undone", () => {
  const confirm = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
  const openPerson = async (over: Partial<PersonInfo> = {}) => {
    ({ sent } = scriptFetch([
      { match: "/api/identity/people", body: { people: [person(over)] } },
      { match: "/api/identity/profiles", body: { profiles: PROFILES } },
      { match: /people\/p2/, body: { ok: true } },
    ]));
    await mount();
    await click(host.querySelector<HTMLButtonElement>("[data-data-list-open]"));
  };

  it("asks before asking for a new password, saying what follows", async () => {
    const label = "Ask for a new password";
    await openPerson();
    await click(buttonText(dialog(), label));
    expect(writes()).toEqual([]);
    expect(confirm()!.textContent).toContain("lose their script tokens");
    await click(buttonText(confirm()!, "Cancel"));
    expect(confirm()).toBeNull();
    expect(writes()).toEqual([]);
    await click(buttonText(dialog(), label));
    await click(buttonText(confirm()!, label));
    expect(confirm()).toBeNull();
    expect(writes()).toEqual([expect.objectContaining({ method: "POST", path: "/api/identity/people/p2/require-password-change" })]);
  });

  it.each([
    ["Turn off", { method: "PATCH", path: "/api/identity/people/p2", body: { state: "disabled" } }],
    ["Sign out everywhere", { method: "POST", path: "/api/identity/people/p2/sign-out" }],
  ])("runs %s at once, since it can be undone or only asks for a new sign-in", async (label, write) => {
    await openPerson();
    await click(buttonText(dialog(), label));
    expect(confirm()).toBeNull();
    expect(writes()).toEqual([expect.objectContaining(write)]);
  });

  it("leaves Escape to the question, keeping the person open", async () => {
    await openPerson();
    await click(buttonText(dialog(), "Ask for a new password"));
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(confirm()).toBeNull();
    expect(dialog()).not.toBeNull();
    expect(writes()).toEqual([]);
  });

  it("turns a person back on and unlocks them at once", async () => {
    await openPerson({ state: "disabled", locked: true });
    await click(buttonText(dialog(), "Turn on"));
    await click(buttonText(dialog(), "Unlock"));
    expect(confirm()).toBeNull();
    expect(writes().map((call) => call.path)).toEqual(["/api/identity/people/p2", "/api/identity/people/p2/unlock"]);
  });

  it("asks before cancelling an invite, and says when it fails", async () => {
    ({ sent } = scriptFetch([
      { match: "/api/identity/people", body: { people: [person({ state: "invited" })] } },
      { match: "/api/identity/profiles", body: { profiles: PROFILES } },
      { match: "/api/identity/invites/p2", method: "DELETE", status: 409, body: { error: "Could not cancel. Try again." } },
    ]));
    await mount();
    await click(buttonText(host, "Cancel invite"));
    expect(writes()).toEqual([]);
    expect(confirm()!.textContent).toContain("invite them again");
    await click(buttonText(confirm()!, "Keep invite"));
    expect(writes()).toEqual([]);
    await click(buttonText(host, "Cancel invite"));
    await click(buttonText(confirm()!, "Cancel invite"));
    expect(writes()).toEqual([expect.objectContaining({ method: "DELETE", path: "/api/identity/invites/p2" })]);
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Try again");
  });
});

describe("a person asked for from another screen", () => {
  const diego = person({ key: "k-diego" });
  const invited = person({ id: "p3", key: "k-rui", email: "rui@example.test", name: "Rui", state: "invited", lastSignInAt: null });
  const close = async () => { await act(async () => root.unmount()); root = createRoot(host); };

  it("opens once the list has them, and only that time", async () => {
    serve([person({ id: "p4", key: "k-eva", email: "eva@example.test", name: "Eva" }), diego]);
    askPerson("k-diego");
    await mount();
    expect(dialog().textContent).toContain("diego@example.test");
    await close();
    await mount();
    expect(dialog()).toBeNull();
  });

  it("opens nobody who is still invited or is not in the list, and forgets the request", async () => {
    for (const asked of ["k-rui", "k-nobody"]) {
      serve([diego, invited]);
      askPerson(asked);
      await mount();
      expect(dialog()).toBeNull();
      await close();
    }
    serve([diego, { ...invited, state: "active" }]);
    await mount();
    expect(dialog()).toBeNull();
  });
});
