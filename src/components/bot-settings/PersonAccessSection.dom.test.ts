// @vitest-environment happy-dom
// Server mode (2026-12-13-04): the bot's access screen, for whoever holds bots.manage. Each person has a named level
// control; the states are loading, empty ("Só você usa este bot"), failed with a retry, saving and saved.
import { createElement } from "react";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";
import type { TeamPerson } from "@/state/team-people";
import { pickOption, selectBehind } from "@/testing/select";

const server = vi.hoisted(() => ({ calls: [] as Array<{ path: string; method?: string; body: unknown }>, fail: false, hold: null as null | (() => void), bot: null as null | { access?: unknown } }));
const identity = vi.hoisted(() => ({ state: { status: "loading" } as unknown }));
vi.mock("@/identity/use-identity", async (original) => ({ ...await original<typeof import("@/identity/use-identity")>(), useIdentity: () => { useState(null); return identity.state; }, currentIdentity: () => identity.state }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/bots?messages=0") return { bots: [server.bot] };
    server.calls.push({ path, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (server.hold) await new Promise<void>((resolve) => { server.hold = resolve; });
    if (server.fail) throw new Error("boom");
    server.bot = { ...server.bot, access: JSON.parse(String(init!.body)) };
    return { bot: server.bot };
  }),
}));
// What reading the people again answers: a list, or a failure.
const reading = vi.hoisted(() => ({ people: null as unknown[] | null }));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api: vi.fn(async (path: string) => {
  if (path !== "/api/team/people") return {};
  if (!reading.people) throw new Error("unavailable");
  return { people: reading.people };
}) }));
vi.mock("@/lib/session", async (original) => ({ ...await original<typeof import("@/lib/session")>(), readSessionState: async () => ({ kind: "session", id: "s", label: "", expiresAt: 0 }) }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => false }));

const { setTeamPeople, retryTeamPeople } = await import("@/state/team-people");
const { PersonAccessSection, useShowsPersonAccess } = await import("./PersonAccessSection");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADA = { key: "p_AdaZyXwVuTsRqPoNmLkJiH", email: "ada@acme.test", name: "Ada", role: "member", you: true as const };
const BIA = { key: "p_BiaAbCdEfGhIjKlMnOpQrS", email: "bia@acme.test", name: "Bia", role: "member" };
const CAL = { key: "p_CalMnOpQrStUvWxYzAbCdE", email: "cal@acme.test", name: "Cal Longname-Hyphenated Quartermain", role: "member" };
/** A bot on the screen, and the same one on the server. */
const bot = (fields: Partial<Bot> = {}) => (server.bot = { id: "payroll", name: "Payroll", createdBy: ADA.key, access: { everyone: "none", people: {} }, ...fields } as object) as unknown as Bot;
const team = (people: TeamPerson[] = [ADA, BIA, CAL]) => ({ people, me: ADA, admin: true, needsYou: [], presence: false, perPerson: true as const });
const grant = (permissions: string[]) => { identity.state = { status: "server", me: { person: { id: "u1", email: ADA.email, name: "Ada" }, permissions } }; };

let host: HTMLDivElement, root: Root;
const settle = async () => { await act(async () => { for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const draw = async (node: ReturnType<typeof createElement>) => { await act(async () => root.render(node)); await settle(); };
const levelControl = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("[data-select-trigger]")]
  .find((control) => control.getAttribute("aria-label") === name);
const levelOf = (name: string) => selectBehind(levelControl(name));

beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); server.calls = []; server.fail = false; server.hold = null; grant(["bots.manage"]); setTeamPeople(team()); });
afterEach(() => { act(() => root.unmount()); host.remove(); setTeamPeople(null); identity.state = { status: "loading" }; });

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
  identity.state = { status: "loading" };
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

it("does not claim only the owner uses a bot its group or department already gives to people", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot({ unitShared: true }) }));
  expect(host.textContent).not.toContain("Only you use this bot.");
  expect(host.textContent).toContain("People in its group use it too.");
});

it("says only the owner uses it to a manager who is not the owner", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot({ createdBy: BIA.key }) }));
  expect(host.querySelector("[data-person-access-empty]")?.textContent).toBe("Only the owner uses this bot.");
});

it("says who owns the bot and who manages bots, with no level to give or take", async () => {
  setTeamPeople(team([ADA, { ...BIA, managesBots: true as const }, CAL]));
  for (const people of [{}, { [BIA.key]: "view" as const }]) {
    await draw(createElement(PersonAccessSection, { bot: bot({ access: { everyone: "none", people } }) }));
    const row = (name: string) => [...host.querySelectorAll("li")].find((item) => item.textContent?.includes(name));
    expect(row("Ada")?.querySelector("[data-person-access-role]")?.textContent).toBe("Owner");
    expect(row("Bia")?.querySelector("[data-person-access-role]")?.textContent).toBe("Manages bots");
    expect([levelControl("Ada"), levelControl("Bia")]).toEqual([undefined, undefined]);
    expect(row("Cal")?.querySelector("[data-person-access-role]")).toBeNull();
    expect(levelOf("Cal Longname-Hyphenated Quartermain")?.value).toBe("none");
  }
});

it("calls the owner the owner, who manages bots or not", async () => {
  setTeamPeople(team([{ ...ADA, managesBots: true as const }, BIA]));
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  expect([...host.querySelectorAll("[data-person-access-role]")].map((role) => role.textContent)).toEqual(["Owner"]);
});

it("saves a person's level by their key and says so", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  await pickOption(levelControl("Bia")!, "chat");
  await settle();
  expect(server.calls).toEqual([{ path: "/api/bots/payroll/access", method: "PUT", body: { everyone: "none", people: { [BIA.key]: "chat" } } }]);
  expect(host.querySelector("[data-person-access-status]")?.textContent).toBe("Saved. It applies at once.");
});

it("keeps what someone else took away while this screen was open", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot({ access: { everyone: "none", people: { [CAL.key]: "edit" } } }) }));
  bot();
  await pickOption(levelControl("Bia")!, "chat");
  await settle();
  expect(server.calls.at(-1)!.body).toEqual({ everyone: "none", people: { [BIA.key]: "chat" } });
  bot({ access: { everyone: "none", people: {} } });
  await pickOption(levelControl("Everyone")!, "view");
  await settle();
  expect(server.calls.at(-1)!.body, "the level of everyone brings nobody back either").toEqual({ everyone: "view", people: {} });
});

it("shows the saving state while the server answers, and the error when it refuses", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  server.hold = () => {};
  const select = levelControl("Bia")!;
  await pickOption(select, "view");
  expect(host.querySelector("[data-person-access-status]")?.textContent).toBe("Saving…");
  expect(select.getAttribute("aria-disabled")).toBe("true");
  await act(async () => server.hold?.());
  server.hold = null; server.fail = true;
  await settle();
  await pickOption(select, "edit");
  await settle();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("boom");
});

it("keeps the keyboard on the person's level while it saves, and after it is saved or refused", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  const level = levelControl("Bia")!;
  for (const refused of [false, true]) {
    server.hold = () => {}; server.fail = refused;
    await pickOption(level, refused ? "edit" : "view");
    expect(document.activeElement, "saving").toBe(level);
    // A browser takes the focus off a control that turns disabled; happy-dom does not.
    expect(level.disabled, "saving").toBe(false);
    await act(async () => level.click());
    expect(document.querySelector("[data-select-menu]"), "no second change while one saves").toBeNull();
    await act(async () => server.hold?.());
    server.hold = null;
    await settle();
    expect(document.activeElement, refused ? "refused" : "saved").toBe(level);
    expect(level.getAttribute("aria-disabled")).not.toBe("true");
  }
  expect(host.querySelector("[role=alert]")?.textContent).toContain("boom");
});

it("announces saving, saved and a refusal", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  const status = host.querySelector("[data-person-access-status]")!;
  expect([status.getAttribute("role"), status.getAttribute("aria-live"), status.textContent]).toEqual(["status", "polite", ""]);
  await pickOption(levelControl("Bia")!, "chat");
  await settle();
  expect(host.querySelector("[data-person-access-status]"), "the same region, so its words are read").toBe(status);
  expect(status.textContent).not.toBe("");
});

it("takes the keyboard to the people search once Try again reads them, or back to Try again", async () => {
  reading.people = null;
  await draw(createElement(PersonAccessSection, { bot: bot() }));
  const retry = () => host.querySelector<HTMLButtonElement>("[data-person-access-failed] button")!;
  try {
    await act(async () => retryTeamPeople()); await settle();
    expect(document.activeElement, "a failure nobody asked about takes nothing").toBe(document.body);
    retry().focus();
    await act(async () => retry().click()); await settle();
    expect(document.activeElement, "failed again").toBe(retry());
    for (const people of [[ADA, BIA], [ADA]]) {
      reading.people = people;
      await act(async () => retry().click()); await settle();
      expect(document.activeElement, `${people.length} people`).toBe(host.querySelector("[data-person-access-search]"));
      reading.people = null;
      await act(async () => retryTeamPeople()); await settle();
    }
  } finally {
    reading.people = [ADA, BIA];
    await act(async () => retryTeamPeople()); await settle();
  }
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
  const level = levelControl(CAL.name)!;
  expect(level.closest("li")?.classList.contains("max-sm:grid")).toBe(true);
  expect(level.parentElement?.parentElement?.classList.contains("max-sm:min-h-11")).toBe(true);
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

const withAccess = (everyone: "none" | "view" | "chat" | "edit", people: Record<string, "view" | "chat" | "edit"> = {}) =>
  bot({ access: { everyone, people } } as Partial<Bot>);
const CAL_NAME = CAL.name;

it("shows each person the higher of everyone's level and their own, and says when it comes from everyone", async () => {
  await draw(createElement(PersonAccessSection, { bot: withAccess("chat", { [BIA.key]: "edit", [CAL.key]: "view" }) }));
  expect(levelOf("Bia")?.value).toBe("edit");
  expect(levelOf(CAL_NAME)?.value).toBe("chat");
  const described = (name: string) => document.getElementById(levelControl(name)!.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
  expect(described("Bia")).toBe("");
  expect(described(CAL_NAME)).toBe("From Everyone");
  expect([...levelOf(CAL_NAME)!.options].filter((option) => option.disabled).map((option) => option.value)).toEqual(["none", "view"]);
});

it("shows what everyone gets and lets who manages bots change it, back to nobody too, keeping the people", async () => {
  await draw(createElement(PersonAccessSection, { bot: withAccess("chat", { [BIA.key]: "edit" }) }));
  expect(levelOf("Everyone")?.value).toBe("chat");
  await pickOption(levelControl("Everyone")!, "none");
  await settle();
  expect(server.calls).toEqual([{ path: "/api/bots/payroll/access", method: "PUT", body: { everyone: "none", people: { [BIA.key]: "edit" } } }]);
});

it("treats a bot set to everyone before levels existed as everyone chatting", async () => {
  await draw(createElement(PersonAccessSection, { bot: bot({ access: undefined, visibility: "everyone" } as Partial<Bot>) }));
  expect(levelOf("Everyone")?.value).toBe("chat");
  expect(levelOf("Bia")?.value).toBe("chat");
});
