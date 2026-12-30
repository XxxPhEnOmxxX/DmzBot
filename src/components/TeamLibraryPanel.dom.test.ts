// @vitest-environment happy-dom
// 2026-12-27-89, T12: a team of the organization's library says what it asks to have connected, and one yes goes back.
import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/state/api";

const api = vi.fn(async (_path: string, _init?: RequestInit): Promise<unknown> => ({}));
vi.mock("@/state/store", async () => {
  const { createContext } = await import("react");
  return { StoreContext: createContext(null), useStore: () => ({ state: {}, dispatch: vi.fn() }), api: (path: string, init?: RequestInit) => api(path, init) };
});
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => vi.fn(), useStoreSelector: () => undefined }));
const { TeamLibraryPanel } = await import("./TeamLibraryPanel");

const entry = {
  packageId: "p1", ref: "r", name: "Sales desk", tagline: "Leads.", kind: "team", publisher: { organizationId: "o", name: "Acme", self: true }, mode: "available",
  release: { version: "1.0.0", sha256: "x", sizeBytes: 1, formatVersion: 2, publishedAt: 1, notes: "" },
  contents: { bots: 1, skills: 0, presets: 0, rooms: 0, routines: 0, connections: 0, botNames: ["Quill"] }, scanFindings: 0, blob: "ready", installed: null,
};
const document_ = { package: { name: "Sales desk", tagline: "Leads.", agents: [{ key: "quill", name: "Quill", appearance: { color: "purple" } }], requirements: { apps: [] } } };
const needs = [{ agent: "quill", name: "Quill", needs: ["web"] }];

const button = (label: string) => [...document.querySelectorAll("button")].find((each) => each.textContent?.trim() === label || each.getAttribute("aria-label") === label);
const box = () => document.querySelector<HTMLInputElement>("[data-import-needs] input[type=checkbox]")!;
const added = () => api.mock.calls.filter(([path]) => path === "/api/org-library/add").map(([, init]) => JSON.parse(init!.body as string));

async function preview(add: () => Promise<unknown>) {
  api.mockImplementation(async (path: string) => path === "/api/org-library" ? { organization: { id: "o", name: "Acme" }, packages: [entry] }
    : path === "/api/org-library/packages/p1" ? { document: document_, creates: false, needs }
    : path === "/api/org-library/add" ? add() : { repositoryUrl: null, teams: [] });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  flushSync(() => root.render(createElement(TeamLibraryPanel, { onClose: vi.fn(), onImported: vi.fn(), returnFocusRef: createRef<HTMLButtonElement>() })));
  await vi.waitFor(() => expect(button("Details about Sales desk") ?? button("Add Sales desk")).toBeTruthy());
  button("Add Sales desk")!.click();
  await vi.waitFor(() => expect(box()).not.toBeNull());
  return () => { root.unmount(); container.remove(); };
}
const confirm = () => [...document.querySelectorAll("button")].find((each) => each.getAttribute("aria-label") === "Add Sales desk")!.click();

afterEach(() => { vi.clearAllMocks(); document.body.innerHTML = ""; });

describe("adding a team of the organization's library", () => {
  it("connects nothing unless ticked, and then sends the whole list", async () => {
    const unmount = await preview(async () => ({ alreadyAdded: true }));
    try {
      expect(box().checked).toBe(false);
      box().click();
      confirm();
      await vi.waitFor(() => expect(added()).toEqual([{ packageId: "p1", needs: { quill: ["web"] } }]));
    } finally { unmount(); }
  });

  it("reads the release again, unticked, when the server says it changed", async () => {
    const unmount = await preview(async () => { throw new ApiError("It changed. Open it again.", 409); });
    try {
      box().click();
      confirm();
      await vi.waitFor(() => expect(api.mock.calls.filter(([path]) => path === "/api/org-library/packages/p1")).toHaveLength(2));
      await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toContain("It changed."));
      expect(box().checked).toBe(false);
    } finally { unmount(); }
  });
});
