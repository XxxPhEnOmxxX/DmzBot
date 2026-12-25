// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicLinksAdmin as Admin } from "../../../shared/published-page";

const api = vi.hoisted(() => vi.fn(async (_path: string, _init?: RequestInit): Promise<unknown> => ({})));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
const openExternalLink = vi.hoisted(() => vi.fn(async (_url: string) => {}));
vi.mock("@/lib/app-links", () => ({ openExternalLink }));

import { PublicLinksAdmin } from "./PublicLinksAdmin";

const DAY = 24 * 60 * 60_000;
const validity = { days: [7, 30], defaultDays: 30, maxDays: null };
const link = (over: Partial<Admin["links"][number]>): Admin["links"][number] => ({
  pageId: "abcdefghijklmnopqrstuvwxyz", botId: "pepper", botName: "Pepper", title: "Bake sale", state: "public", path: "/p/AAAAAAAAAAAAAAAAAAAAAA/",
  expiresAt: Date.now() + 5 * DAY, live: false, approvedBy: "ana", approvedByName: "Ana", visits: 4, lastVisitAt: Date.now() - DAY, ...over,
});
let links: Admin["links"];
let container: HTMLDivElement, root: Root;
const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
const render = async () => { await act(async () => root.render(createElement(PublicLinksAdmin))); await settle(); };
const named = (name: string, within: ParentNode = document.body) => [...within.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name);
const press = async (name: string, within?: ParentNode) => { await act(async () => named(name, within)!.click()); await settle(); };

beforeEach(() => {
  links = [link({}), link({ pageId: "zyxwvutsrqponmlkjihgfedcba", title: "Old offer", state: "expired", expiresAt: Date.now() - DAY, visits: 0, lastVisitAt: undefined })];
  api.mockReset().mockImplementation(async (path, init) => {
    if (init?.method === "DELETE") { links = links.filter((each) => !path.endsWith(each.pageId)); return { ok: true }; }
    return { enabled: true, validity, links };
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

describe("the list of every public link", () => {
  it("says for each what it is, whose, until when and how much it was visited", async () => {
    await render();
    const [first, second] = [...container.querySelectorAll("li")];
    expect(first!.textContent).toContain("Bake sale");
    expect(first!.textContent).toContain("Pepper");
    expect(first!.textContent).toContain("Approved by Ana");
    expect(first!.textContent).toContain("Public until");
    expect(first!.textContent).toContain("Visits: 4");
    expect(first!.textContent).toContain("Last visit");
    expect(second!.textContent).toContain("Expired on");
    expect(named("Open", second!)).toBeUndefined();
  });

  it("opens a public one", async () => {
    await render();
    await press("Open", container.querySelector("li")!);
    expect(openExternalLink).toHaveBeenCalledWith(`${window.location.origin}/p/AAAAAAAAAAAAAAAAAAAAAA/`);
  });

  it("takes one down only after a second gesture", async () => {
    await render();
    await press("Remove public link", container.querySelector("li")!);
    expect(api.mock.calls.some(([, init]) => init?.method)).toBe(false);
    await press("Remove public link", document.querySelector("[role=alertdialog]")!);
    expect(api.mock.calls.filter(([, init]) => init?.method).map(([path, init]) => [init!.method, path])).toEqual([["DELETE", "/api/server/public-links/abcdefghijklmnopqrstuvwxyz"]]);
    expect(container.querySelectorAll("li")).toHaveLength(1);
  });

  it("says when it could not be read", async () => {
    api.mockRejectedValue(new Error("offline"));
    await render();
    expect(container.querySelector("[role=alert]")).not.toBeNull();
  });
});
