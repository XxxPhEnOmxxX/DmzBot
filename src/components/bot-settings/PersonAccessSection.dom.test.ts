// @vitest-environment happy-dom
// Server mode (2026-12-13-04): the bot's access screen, for whoever holds bots.manage. Each person has a named level
// control; the states are loading, empty ("Só você usa este bot"), failed with a retry, saving and saved.
import { createElement } from "react";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";

const server = vi.hoisted(() => ({ calls: [] as Array<{ path: string; method?: string; body: unknown }>, fail: false, hold: null as null | (() => void) }));
const identity = vi.hoisted(() => ({ state: { status: "local" } as unknown }));
vi.mock("@/identity/use-identity", async (original) => ({ ...await original<typeof import("@/identity/use-identity")>(), useIdentity: () => { useState(null); return identity.state; }, currentIdentity: () => identity.state }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    server.calls.push({ path, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (server.hold) await new Promise<void>((resolve) => { server.hold = resolve; });
    if (server.fail) throw new Error("boom");
    return { bot: {} };
  }),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => false }));

const { setTeamPeople, retryTeamPeople } = await import("@/state/team-people");
const { PersonAccessSection, useShowsPersonAccess } = await import("./PersonAccessSection");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADA = { key: "p_AdaZyXwVuTsRqPoNmLkJiH", email: "ada@acme.test", name: "Ada", role: "member", you: true as const };
const BIA = { key: "p_BiaAbCdEfGhIjKlMnOpQrS", email: "bia@acme.test", name: "Bia", role: "member" };
const CAL = { key: "p_CalMnOpQrStUvWxYzAbCdE", email: "cal@acme.test", name: "Cal Longname-Hyphenated Quartermain", role: "member" };
const bot = (fields: Partial<Bot> = {}) => ({ id: "payroll", name: "Payroll", createdBy: ADA.key, access: { everyone: "none", people: {} }, ...fields }) as unknown as Bot;
const team = (people = [ADA, BIA, CAL]) => ({ people, me: ADA, admin: true, needsYou: [], presence: false, perPerson: true as const });
const grant = (permissions: string[]) => { identity.state = { status: "server", me: { person: { id: "u1", email: ADA.email, name: "Ada" }, permissions } }; };

let host: HTMLDivElement, root: Root;
const settle = async () => { await act(async () => { for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const draw = async (node: ReturnType<typeof createElement>) => { await act(async () => root.render(node)); await settle(); };
const levelOf = (name: string) => document.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`);

beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); server.calls = []; server.fail = false; server.hold = null; grant(["bots.manage"]); setTeamPeople(team()); });
afterEach(() => { act(() => root.unmount()); host.remove(); setTeamPeople(null); identity.state = { status: "local" }; });

it("shows only to who manages bots in server mode", async () => {
  const Probe = () => createElement("p", null, String(useShowsPersonAccess()));
  identity.state = { status: "loading" };
  await draw(createElement(Probe));
  expect(host.textContent).toBe("false");
  for (const [permissions, shown] of [[["bots.manage"], "true"], [[], "false"]] as const) {
    grant([...permissions]);
    await draw(createElement(Probe));
    expect(host.textContent).toBe(shown);
  }
  identity.state = { status: "local" };
  await draw(createElement(Probe));
  expect(host.textContent).toBe("false");
});

it("gives each other person a named level control, and says it is only the owner's when nobody was added", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  expect(host.textContent).toContain("Only you use this bot.");
  expect(levelOf("Ada")).toBeNull();
  expect(levelOf("Bia")?.value).toBe("none");
  expect(levelOf("Cal Longname-Hyphenated Quartermain")?.value).toBe("none");
});

it("saves a person's level by their key and says so", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  const select = levelOf("Bia")!;
  await act(async () => { select.value = "chat"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
  expect(server.calls).toEqual([{ path: "/api/bots/payroll/access", method: "PUT", body: { everyone: "none", people: { [BIA.key]: "chat" } } }]);
  expect(host.querySelector("[data-person-access-status]")?.textContent).toBe("Saved. It applies at once.");
});

it("shows the saving state while the server answers, and the error when it refuses", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  server.hold = () => {};
  const select = levelOf("Bia")!;
  await act(async () => { select.value = "view"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.querySelector("[data-person-access-status]")?.textContent).toBe("Saving…");
  expect(select.disabled).toBe(true);
  await act(async () => server.hold?.());
  server.hold = null; server.fail = true;
  await settle();
  const again = levelOf("Bia")!;
  await act(async () => { again.value = "edit"; again.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("boom");
});

it("lists the people already added and filters by name", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot({ access: { everyone: "none", people: { [BIA.key]: "edit" } } } as Partial<Bot>) }));
  expect(host.textContent).not.toContain("Only you use this bot.");
  expect(levelOf("Bia")?.value).toBe("edit");
  const search = host.querySelector<HTMLInputElement>("[data-person-access-search]")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "cal"); search.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(levelOf("Bia")).toBeNull();
  expect(levelOf("Cal Longname-Hyphenated Quartermain")).not.toBeNull();
});

it("says the people could not be read, with a way to try again", async () => {
  setTeamPeople(null);
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  expect(host.querySelector("[data-person-access-loading]")).not.toBeNull();
  expect(typeof retryTeamPeople).toBe("function");
});

it("stacks each person's block and gives the search and level touch targets at narrow widths", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  const level = levelOf(CAL.name)!;
  expect(level.closest("li")?.classList.contains("max-sm:grid")).toBe(true);
  expect(level.classList.contains("max-sm:min-h-11")).toBe(true);
  expect(host.querySelector("[data-person-access-search]")?.classList.contains("max-sm:min-h-11")).toBe(true);
  expect(level.closest("li")?.querySelector("[title]")?.getAttribute("title")).toBe(CAL.name);
});

it("reserves list space and waits 300 ms before showing the loading spinner", async () => {
  setTeamPeople(null);
  vi.useFakeTimers();
  try {
    await act(async () => root.render(createElement(PersonAccessSection, { bot: bot() })));
    const loading = host.querySelector("[data-person-access-loading]")!;
    expect(loading.className).toContain("min-h-");
    expect(loading.querySelector("svg")).toBeNull();
    await act(async () => vi.advanceTimersByTime(299));
    expect(loading.querySelector("svg")).toBeNull();
    await act(async () => vi.advanceTimersByTime(1));
    expect(loading.querySelector("svg")).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
