// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ held: [] as string[] }));
vi.mock("@/lib/use-permission", () => ({
  useCan: (permission: string) => fixture.held.includes(permission),
  useServerGrants: (permission: string) => fixture.held.includes(permission),
}));
vi.mock("@/components/settings/agent-network/AgentNetworkSection", () => ({ AgentNetworkSection: () => createElement("div", { "data-block": "agent-network" }) }));
vi.mock("@/components/settings/InternalAddresses", () => ({ InternalAddresses: () => createElement("div", { "data-block": "addresses" }) }));
vi.mock("@/identity/identity-api", () => ({ identityGet: async () => ({ ok: false, refusal: { message: "" } }), identityPatch: vi.fn(), identityPost: vi.fn(), identityPut: vi.fn() }));
const api = vi.hoisted(() => vi.fn(async (_path: string, _init?: RequestInit): Promise<unknown> => ({})));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));

import { ApiError } from "@/state/api";
import { SecurityPage } from "@/components/settings/pages/SecurityPage";
import { PublicLinkSettings } from "./PublicLinkSettings";

let held: { enabled: boolean; validity: { days: number[]; defaultDays: number | null; maxDays: number | null }; links: [] };
let container: HTMLDivElement, root: Root;
const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
const render = async (what: () => ReturnType<typeof SecurityPage>) => { await act(async () => root.render(createElement(what))); await settle(); };
const blocks = () => [...container.querySelectorAll("[data-block], [data-settings-block]")].map((each) => each.getAttribute("data-block") ?? each.getAttribute("data-settings-block"));
const field = (label: string) => [...container.querySelectorAll("label")].find((each) => each.textContent!.startsWith(label))!;
const input = (label: string) => document.getElementById(field(label).htmlFor) as HTMLInputElement;
const type = (label: string, value: string) => act(async () => {
  const target = input(label);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(target, value);
  target.dispatchEvent(new Event("input", { bubbles: true }));
});
const save = async () => { await act(async () => [...container.querySelectorAll("button")].find((each) => each.textContent === "Save")!.click()); await settle(); };
const puts = () => api.mock.calls.filter(([, init]) => init?.method === "PUT").map(([path, init]) => [path, JSON.parse(String(init!.body))]);

beforeEach(() => {
  fixture.held = [];
  held = { enabled: false, validity: { days: [7, 30, 90], defaultDays: 30, maxDays: null }, links: [] };
  api.mockReset().mockImplementation(async (_path, init) => {
    if (init?.method === "PUT") {
      const change = JSON.parse(String(init.body)) as Record<string, unknown>;
      held = { ...held, enabled: (change.enabled as boolean | undefined) ?? held.enabled };
    }
    return structuredClone(held);
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

describe("Settings → Security shows only what each permission covers", () => {
  it.each([
    ["security.manage", ["policy", "mail-server"]],
    ["agents.network", ["agent-network", "addresses"]],
    ["server.manage", ["public-links", "external-agents"]],
  ])("%s", async (permission, expected) => {
    fixture.held = [permission];
    await render(SecurityPage as never);
    expect(blocks()).toEqual(expected);
    expect(api.mock.calls.length > 0).toBe(permission === "server.manage");
  });
});

describe("the organization's side of public links", () => {
  it("is off from the factory and turns on with one switch", async () => {
    await render(PublicLinkSettings as never);
    const toggle = container.querySelector<HTMLButtonElement>("[role=switch]")!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => toggle.click());
    await settle();
    expect(puts()).toEqual([["/api/server/public-links/settings", { enabled: true }]]);
    expect(container.querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("true");
  });

  it("saves the offered days, the marked one and the ceiling", async () => {
    await render(PublicLinkSettings as never);
    expect(input("Days offered").value).toBe("7, 30, 90");
    expect(input("Longest").value).toBe("");
    await type("Days offered", "1, 15");
    await type("Longest", "20");
    const select = container.querySelector("select")!;
    await act(async () => { select.value = "15"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await save();
    expect(puts()).toEqual([["/api/server/public-links/settings", { days: [1, 15], defaultDays: 15, maxDays: 20 }]]);
  });

  it("shows why the server refused", async () => {
    await render(PublicLinkSettings as never);
    api.mockRejectedValue(new ApiError("no", 400, { errorKey: "serverError.publicLink.settings" }));
    await save();
    expect(container.querySelector("[role=alert]")?.textContent).toBeTruthy();
  });
});
