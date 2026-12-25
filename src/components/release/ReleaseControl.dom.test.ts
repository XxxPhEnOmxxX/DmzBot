// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  bots: [] as unknown[],
  grants: {} as Record<string, { all: boolean; bots: string[] }>,
  puts: [] as Array<[string, unknown]>,
  takesEffect: undefined as "now" | "next-turn" | undefined,
  down: false,
  units: [] as Array<{ id: string; name: string }>,
}));
vi.mock("@/state/store", () => ({
  api: vi.fn(async (path: string, init?: RequestInit) => {
    if (fixture.down) throw new Error("down");
    if (init?.method === "PUT") {
      const choice = JSON.parse(String(init.body)) as { scope: string; bots?: string[]; groups?: string[] };
      fixture.puts.push([path, choice]);
      return { all: choice.scope === "all", bots: choice.bots ?? [], ...(choice.groups?.length ? { groups: choice.groups } : {}), ...(fixture.takesEffect ? { takesEffect: fixture.takesEffect } : {}) };
    }
    return { grants: fixture.grants };
  }),
}));
vi.mock("@/lib/org-api", () => ({ loadOrg: async () => ({ ok: true, data: { units: fixture.units } }) }));
vi.mock("@/lib/org-events", () => ({ useOrgChanges: () => {} }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (read: (state: unknown) => unknown) => read({ bots: fixture.bots }), sameFields: () => false }));

import { resetGrants } from "@/lib/resource-grants";
import { setLocale } from "@/lib/i18n";
const { ReleaseControl } = await import("./ReleaseControl");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const open = async (props: Record<string, unknown> = {}) => {
  await act(async () => root.render(createElement(ReleaseControl, { resource: "mcp:crm", name: "crm", ...props } as never)));
  await flush();
};
const button = (label: string) => Array.from(host.querySelectorAll("button")).find((one) => one.textContent === label || one.getAttribute("aria-label") === label)!;
const click = (element: HTMLElement) => act(async () => { element.click(); });
const radio = (label: string) => Array.from(host.querySelectorAll("label")).find((one) => one.textContent === label)!.querySelector<HTMLInputElement>("input")!;

beforeEach(() => {
  setLocale("en");
  resetGrants();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fixture.bots = [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }, { id: "h", name: "Hidden", hidden: true }];
  fixture.grants = {};
  fixture.puts = [];
  fixture.takesEffect = undefined;
  fixture.down = false;
  fixture.units = [];
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("who can use a resource", () => {
  it("says who uses it, and starts at nobody", async () => {
    await open();
    expect(host.textContent).toContain("Used by nobody yet");
    fixture.grants = { "mcp:crm": { all: false, bots: ["a", "b"] } };
    await act(async () => root.unmount());
    root = createRoot(host);
    resetGrants();
    await open();
    expect(host.textContent).toContain("Used by 2 bots");
  });

  it("offers all bots, these bots or nobody, and saves the choice", async () => {
    await open();
    await click(button("Who can use crm?"));
    expect(Array.from(host.querySelectorAll("legend, label")).map((one) => one.textContent).slice(0, 4)).toEqual(["Who can use it", "All bots", "These bots", "Nobody yet"]);
    expect(radio("Nobody yet").checked).toBe(true);
    await click(radio("These bots"));
    expect(host.textContent).not.toContain("Hidden");
    await click(Array.from(host.querySelectorAll("label")).find((one) => one.textContent === "Beta")!.querySelector("input")!);
    await click(button("Save"));
    await flush();
    expect(fixture.puts).toEqual([["/api/resource-grants/mcp/crm", { scope: "bots", bots: ["b"] }]]);
    expect(host.textContent).toContain("Used by Beta");
    expect(host.querySelector("fieldset")).toBeNull();
  });

  it("says when a withdrawal only counts from the next turn", async () => {
    fixture.grants = { "mcp:crm": { all: true, bots: [] } };
    fixture.takesEffect = "next-turn";
    await open();
    await click(button("Who can use crm?"));
    await click(radio("Nobody yet"));
    await click(button("Save"));
    await flush();
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Takes effect from each bot's next turn.");
  });

  it("changes nothing when cancelled", async () => {
    await open();
    await click(button("Who can use crm?"));
    await click(radio("All bots"));
    await click(button("Cancel"));
    expect(fixture.puts).toEqual([]);
    expect(host.textContent).toContain("Used by nobody yet");
  });

  it("says the releases could not be read, and offers no change", async () => {
    fixture.down = true;
    await open();
    expect(host.textContent).toContain("Couldn't read who can use this.");
    expect(button("Who can use crm?")).toBeUndefined();
  });
});

describe("releasing to groups", () => {
  const check = (name: string) => click(Array.from(host.querySelectorAll("label")).find((one) => one.textContent === name)!.querySelector("input")!);

  it("offers the groups beside the bots, saves them and says so", async () => {
    fixture.units = [{ id: "s", name: "Sales" }, { id: "d", name: "Desk" }];
    await open();
    await click(button("Who can use crm?"));
    await click(radio("These bots and groups"));
    await check("Sales");
    await click(button("Save"));
    await flush();
    expect(fixture.puts).toEqual([["/api/resource-grants/mcp/crm", { scope: "bots", bots: [], groups: ["s"] }]]);
    expect(host.textContent).toContain("Used by the group Sales");
  });

  it("opens on the saved groups and counts bots and groups apart", async () => {
    fixture.units = [{ id: "s", name: "Sales" }, { id: "d", name: "Desk" }];
    fixture.grants = { "mcp:crm": { all: false, bots: ["a"], groups: ["s", "d"] } as never };
    await open();
    expect(host.textContent).toContain("Used by bots: 1 · groups: 2");
    await click(button("Who can use crm?"));
    expect(radio("These bots and groups").checked).toBe(true);
    await check("Desk");
    await click(button("Save"));
    await flush();
    expect(fixture.puts[0]![1]).toEqual({ scope: "bots", bots: ["a"], groups: ["s"] });
  });
});
