// @vitest-environment happy-dom
// The group's node shows to a person what Settings → Groups shows them, and not a line more.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { OrgUnitView, OrgView } from "../../../../shared/org";
import type { StudioView } from "../../../../shared/studio";

const live = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { org: null as unknown, failed: false, again: 0 };
});
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => live.org, useOrgRead: () => ({ view: live.org, failed: live.failed, again: () => { live.again += 1; } }) }));
import { UnitOpen } from "./UnitOpen";

const studio: StudioView = { version: "1", root: "company", places: [], links: [], unavailable: [], items: [], nodes: [] };

let host: HTMLDivElement, root: Root, writes: { path: string; method: string; body: unknown }[];
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });
const ana = { id: "p1", name: "Ana", role: "member" as const, active: true };
const PROFILES = {
  /** Answers for the group and may arrange the structure. */
  manager: { structure: true, unit: { manages: true, people: [ana], coordinatorId: "led", work: { bot: null, person: null, pick: "load" as const, types: [], resource: false } } },
  /** Answers for the group, without the structure. */
  responsible: { structure: false, unit: { manages: true, people: [ana], work: { bot: null, person: null, pick: "load" as const, types: [], resource: true } } },
  /** Is in the group. */
  member: { structure: false, unit: { manages: false, people: [ana] } },
  /** Is not in it. */
  outsider: { structure: false, unit: { manages: false } },
} satisfies Record<string, { structure: boolean; unit: Partial<OrgUnitView> }>;
type Profile = keyof typeof PROFILES;
const org = (profile: Profile): OrgView => {
  const { structure, unit } = PROFILES[profile];
  const own: OrgUnitView = { id: "buy", parentId: null, name: "Compras", label: "", defaultLevel: "chat", ...unit } as OrgUnitView;
  return { version: 1, structure, reach: "open", units: [own], ...(structure || own.manages ? { candidates: [{ id: "p2", name: "Bia", email: "bia@example.com" }], movable: [{ id: "led", name: "Cotador", unitId: "buy" }] } : {}) };
};
const draw = async (profile: Profile) => {
  live.org = org(profile);
  await act(async () => root.render(h(UnitOpen, { node: "unit:buy", view: studio, hold: () => () => {}, reload: () => {} })));
  await settle();
};
const buttons = () => [...host.querySelectorAll("button")].map((one) => one.textContent);
const selects = () => [...host.querySelectorAll("select")].map((one) => one.getAttribute("aria-label"));
const input = (label: string) => [...host.querySelectorAll("label")].find((one) => one.textContent === label)?.control as HTMLInputElement | undefined;

beforeEach(() => {
  setLocale("en");
  writes = [];
  Object.assign(live, { failed: false, again: 0 });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") writes.push({ path, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const body = path.endsWith("/context") ? { text: "", updatedAt: null, previous: null, inheritedBytes: 0, maxBytes: 1000 } : path.endsWith("/defaults") ? { own: {}, effective: {} } : {};
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it("gives the name form to who may arrange the structure, and to nobody else", async () => {
  await draw("manager");
  expect(input("Name")!.value).toBe("Compras");
  for (const profile of ["responsible", "member", "outsider"] as const) {
    await draw(profile);
    expect(input("Name"), profile).toBeUndefined();
  }
});

it("offers the instructions and the new bot defaults only to who manages the group", async () => {
  for (const [profile, offered] of [["manager", true], ["responsible", true], ["member", false], ["outsider", false]] as const) {
    await draw(profile);
    expect(buttons().includes("Shared instructions"), profile).toBe(offered);
    expect(buttons().includes("New bot defaults"), profile).toBe(offered);
  }
});

it("lists the people to who is sent them, and says they are hidden to who is not", async () => {
  await draw("member");
  expect(host.textContent).toContain("Ana");
  expect(selects()).toEqual([]);
  expect(buttons(), "nothing to take anyone out with").toEqual([]);
  await draw("outsider");
  expect(host.textContent).not.toContain("Ana");
});

it("shows the resource bot rows only where the server sends the group's work", async () => {
  await draw("responsible");
  expect(selects()).toContain("Resource bot");
  await draw("member");
  expect(selects()).not.toContain("Resource bot");
});

it("saves the name through the group's route, keeping where it is", async () => {
  await draw("manager");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input("Name"), "Compras e afins"); input("Name")!.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await settle();
  expect(writes).toEqual([{ path: "/api/org/units/buy", method: "PATCH", body: { name: "Compras e afins", label: "", defaultLevel: "chat", parentId: null } }]);
});

const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const choose = async (label: string, value: string, from: ParentNode = host) => {
  await act(async () => { const select = from.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
};
const press = async (name: string, from: ParentNode = host) => {
  await act(async () => [...from.querySelectorAll("button")].find((one) => one.textContent === name)!.click());
  await settle();
};
const rename = async (name: string) => { live.org = { ...org("manager"), units: [{ ...org("manager").units[0]!, name }] }; await act(async () => root.render(h(UnitOpen, { node: "unit:buy", view: studio, hold: () => () => {}, reload: () => {} }))); await settle(); };
const warned = () => [...host.querySelectorAll('[role="status"]')].some((one) => one.textContent?.startsWith("This changed while you were editing"));
const saveButton = () => host.querySelector<HTMLButtonElement>('button[type="submit"]')!;

it("says so when another person changes the field being typed, and keeps what was typed", async () => {
  await draw("manager");
  await type(input("Name")!, "Suprimentos");
  await rename("Aquisições");
  expect(input("Name")!.value).toBe("Suprimentos");
  expect(warned()).toBe(true);
});

it("says nothing when only an untouched name changes", async () => {
  await draw("manager");
  await rename("Aquisições");
  expect(input("Name")!.value).toBe("Aquisições");
  expect(warned()).toBe(false);
});

it("counts a name the server trims as saved", async () => {
  await draw("manager");
  await type(input("Name")!, "Compras ");
  expect(saveButton().disabled, "only a space more").toBe(true);
  await type(input("Name")!, "Vendas ");
  expect(saveButton().disabled).toBe(false);
  await rename("Vendas");
  expect(saveButton().disabled).toBe(true);
  expect(warned()).toBe(false);
});

it("shows the failure and tries again when the groups cannot be read", async () => {
  live.org = null;
  live.failed = true;
  await act(async () => root.render(h(UnitOpen, { node: "unit:buy", view: studio, hold: () => () => {}, reload: () => {} })));
  await press("Try again");
  expect(live.again).toBe(1);
});

it("picks the coordinator through the group's route, offered to who manages it and to nobody else", async () => {
  for (const [profile, offered] of [["manager", true], ["responsible", true], ["member", false], ["outsider", false]] as const) {
    await draw(profile);
    expect(selects().includes("Coordinator"), profile).toBe(offered);
  }
  await draw("manager");
  await choose("Coordinator", "led");
  expect(writes).toEqual([{ path: "/api/org/units/buy/coordinator", method: "PUT", body: { botId: "led" } }]);
});

it("puts a person in, changes their role and takes them out", async () => {
  await draw("manager");
  await choose("Add a person", "p2");
  await press("Add");
  await choose("Role of Ana", "responsible");
  await press("Remove Ana");
  expect(writes).toEqual([
    { path: "/api/org/units/buy/people/p2", method: "PUT", body: { role: "member" } },
    { path: "/api/org/units/buy/people/p1", method: "PUT", body: { role: "responsible" } },
    { path: "/api/org/units/buy/people/p1", method: "DELETE", body: undefined },
  ]);
});

it("saves the context and the new bot defaults in the node's window", async () => {
  await draw("manager");
  await press("Shared instructions");
  await type(document.querySelector("textarea")!, "Comprar até sexta.");
  await press("Save", document.querySelector('[role="dialog"]')!);
  await press("", document.querySelector('[role="dialog"]')!);
  await press("New bot defaults");
  await choose("Capability profile", document.querySelector<HTMLSelectElement>('select[aria-label="Capability profile"]')!.options[1]!.value, document);
  await press("Save defaults", document.querySelector('[role="dialog"]')!);
  expect(writes.map(({ path, method }) => `${method} ${path}`)).toEqual(["PUT /api/org/units/buy/context", "PUT /api/org/units/buy/defaults"]);
  expect(writes[0]!.body).toEqual({ text: "Comprar até sexta." });
});
