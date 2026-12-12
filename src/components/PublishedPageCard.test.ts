// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@/state/store";

const dispatch = vi.fn();
const api = vi.fn(async (_path: string, _init?: RequestInit) => ({ ok: true }));
vi.mock("@/state/store", async () => {
  const { createContext } = await import("react");
  return { StoreContext: createContext(null), useStore: () => ({ state: {}, dispatch }), api: (path: string, init?: RequestInit) => api(path, init) };
});
const openExternalLink = vi.fn(async (_url: string) => {});
vi.mock("@/lib/app-links", () => ({ openExternalLink: (url: string) => openExternalLink(url) }));
import { StoreContext } from "@/state/store";
import { PublishedPageCard } from "./PublishedPageCard";

const URL = "https://pages.example.test/abcdefghijklmnopqrstuvwxyz/";
const page = (card: Message["publishedPage"]): Message => ({ id: "m1", at: 1, role: "bot", kind: "text", text: "fallback", publishedPage: card });
const live = page({ state: "live", title: "Bake sale", pageId: "abcdefghijklmnopqrstuvwxyz", url: URL, usage: { pages: 3, limit: 5 } });
/** The app's state with Pepper's chat open; Pepper's browser is on and installed. */
const app = (over: Record<string, unknown> = {}) => ({
  selectedId: "pepper", bots: [{ id: "pepper" }], groups: [{ id: "room" }],
  config: { features: { browser: true }, browserEngine: { kind: "engine" } }, ...over,
});

function render(message: Message, state = app()) {
  const container = document.createElement("div"), root = createRoot(container);
  flushSync(() => root.render(createElement(StoreContext.Provider, { value: { state, dispatch } as never },
    createElement(PublishedPageCard, { message }))));
  return { container, root };
}
const desktop = (bridge: Record<string, unknown> = {}) => { (window as { ogb?: unknown }).ogb = { platform: "darwin", ...bridge }; };
const buttons = (container: HTMLElement) => [...container.querySelectorAll("button")];

afterEach(() => { vi.clearAllMocks(); delete (window as { ogb?: unknown }).ogb; });

describe("a published page's card", () => {
  it("warns when an upload is uncertain and still lets the person unpublish it", async () => {
    const { container, root } = render(page({ ...live.publishedPage!, uncertain: true }));
    try {
      expect(container.textContent).toContain("This page may be live. Unpublish it to remove it.");
      buttons(container).find((button) => button.textContent === "Unpublish")!.click();
      await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/api/published-pages/abcdefghijklmnopqrstuvwxyz/unpublish", { method: "POST", body: "{}" }));
    } finally { root.unmount(); }
  });

  it("shows the title, the link and the usage; on the web Open and the link open a new tab; and it unpublishes the page", async () => {
    const { container, root } = render(live);
    try {
      expect(container.textContent).toContain("Bake sale");
      expect(container.textContent).toContain(URL);
      expect(container.textContent).toContain("3 of 5 pages");
      expect(buttons(container).map((button) => button.textContent)).toEqual(["Copy link", "Open", "Unpublish"]);
      buttons(container)[1]!.click();
      container.querySelector("a")!.click();
      expect(openExternalLink.mock.calls).toEqual([[URL], [URL]]);
      expect(dispatch).not.toHaveBeenCalled();
      expect(api).not.toHaveBeenCalled();
      buttons(container)[2]!.click();
      await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/api/published-pages/abcdefghijklmnopqrstuvwxyz/unpublish", { method: "POST", body: "{}" }));
    } finally { root.unmount(); }
  });

  it("in the desktop app, Open and the link open the system browser, and never send anything", () => {
    desktop();
    const { container, root } = render(live);
    try {
      buttons(container)[1]!.click();
      container.querySelector("a")!.click();
      expect(openExternalLink.mock.calls).toEqual([[URL], [URL]]);
      expect(dispatch).not.toHaveBeenCalled();
      expect(api).not.toHaveBeenCalled();
    } finally { root.unmount(); }
  });

  it("marks an owner-only page as only you, with no page usage", () => {
    const { container, root } = render(page({ ...live.publishedPage!, visibility: "owner", usage: undefined }));
    try {
      expect(container.textContent).toContain("Bake sale");
      expect(container.querySelector("[data-page-owner-only]")?.textContent).toBe("Only you");
      expect(container.textContent).not.toContain("of 5 pages");
      expect(buttons(container).map((button) => button.textContent)).toEqual(["Copy link", "Open", "Unpublish"]);
    } finally { root.unmount(); }
  });

  it("says when the page was unpublished, with no buttons", () => {
    const { container, root } = render(page({ state: "unpublished", title: "Bake sale", pageId: "abcdefghijklmnopqrstuvwxyz", url: URL, usage: { pages: 2, limit: 5 } }));
    try {
      expect(container.textContent).toContain("Unpublished. The link no longer opens.");
      expect(container.textContent).toContain("2 of 5 pages");
      expect(container.querySelectorAll("button")).toHaveLength(0);
    } finally { root.unmount(); }
  });

  it("names the plan at a paid plan's limit, and offers no button without the desktop app's Cloud sign-in", () => {
    const { container, root } = render(page({ state: "limit", title: "Bake sale", plan: "personal", upgrade: true, usage: { pages: 25, limit: 25 } }));
    try {
      expect(container.textContent).toContain("You’ve used all 25 pages on your Personal plan. Unpublish a page to make room.");
      expect(container.querySelectorAll("button")).toHaveLength(0);
    } finally { root.unmount(); }
  });
});
