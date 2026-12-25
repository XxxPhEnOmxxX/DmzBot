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
const linkStatus = vi.fn(async (_path: string): Promise<unknown> => { throw new Error("Not found."); });
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api: (path: string) => linkStatus(path) }));
vi.mock("@/lib/use-permission", () => ({ useCan: () => true }));
const openExternalLink = vi.fn(async (_url: string) => {});
vi.mock("@/lib/app-links", () => ({ openExternalLink: (url: string) => openExternalLink(url) }));
import { StoreContext } from "@/state/store";
import { PublishedPageCard } from "./PublishedPageCard";

const URL = "https://pages.example.test/abcdefghijklmnopqrstuvwxyz/";
const page = (card: Message["publishedPage"]): Message => ({ id: "m1", at: 1, role: "bot", kind: "text", text: "fallback", publishedPage: card });
const live = page({ state: "live", title: "Bake sale", pageId: "abcdefghijklmnopqrstuvwxyz", url: URL });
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
const buttons = (container: HTMLElement) => [...container.querySelectorAll("button")];

afterEach(() => { vi.clearAllMocks(); });

describe("a published page's card", () => {
  it("shows the title and the link; on the web Open and the link open a new tab; and it unpublishes the page", async () => {
    const { container, root } = render(live);
    try {
      expect(container.textContent).toContain("Bake sale");
      expect(container.textContent).toContain(URL);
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

  it("marks the page as only you", () => {
    const { container, root } = render(live);
    try {
      expect(container.textContent).toContain("Bake sale");
      expect(container.querySelector("[data-page-owner-only]")?.textContent).toBe("Only you");
      expect(buttons(container).map((button) => button.textContent)).toEqual(["Copy link", "Open", "Unpublish"]);
    } finally { root.unmount(); }
  });

  it("carries the page's public link for its person, and no longer says only you once anyone may open it", async () => {
    linkStatus.mockResolvedValue({ enabled: true, validity: { days: [30], defaultDays: 30, maxDays: null },
      link: { pageId: "abcdefghijklmnopqrstuvwxyz", state: "public", title: "Bake sale", path: "/p/AAAAAAAAAAAAAAAAAAAAAA/", expiresAt: null, visits: 0 } });
    const { container, root } = render(live);
    try {
      await vi.waitFor(() => expect(container.textContent).toContain("Public, with no end date"));
      expect(linkStatus).toHaveBeenCalledWith("/api/public-links/abcdefghijklmnopqrstuvwxyz");
      expect(container.querySelector("[data-page-owner-only]")).toBeNull();
    } finally { root.unmount(); }
  });

  it("reads the link again when the bot asks for it, on a card drawn beside one already there", async () => {
    linkStatus.mockResolvedValue({ enabled: true, validity: { days: [30], defaultDays: 30, maxDays: null }, link: null } as never);
    const first = render(live);
    await vi.waitFor(() => expect(linkStatus).toHaveBeenCalledTimes(1));
    const asked = render(page({ ...live.publishedPage!, linkRequest: "req1" }));
    try {
      await vi.waitFor(() => expect(linkStatus).toHaveBeenCalledTimes(2));
    } finally { first.root.unmount(); asked.root.unmount(); }
  });

  it("draws no link controls in a room for someone who is not the page's person", async () => {
    linkStatus.mockRejectedValue(new Error("Not found."));
    const { container, root } = render({ ...page({ ...live.publishedPage!, linkRequest: "req1" }), from: { botId: "pepper", name: "Pepper", color: "blue" } } as Message, app({ selectedId: "room" }));
    try {
      await vi.waitFor(() => expect(linkStatus).toHaveBeenCalled());
      await Promise.resolve();
      expect(container.querySelector("[data-public-link]")).toBeNull();
      expect(buttons(container).map((button) => button.textContent)).toEqual(["Copy link", "Open", "Unpublish"]);
    } finally { root.unmount(); }
  });

  it("says when the page was unpublished, with no buttons", () => {
    const { container, root } = render(page({ state: "unpublished", title: "Bake sale", pageId: "abcdefghijklmnopqrstuvwxyz", url: URL }));
    try {
      expect(container.textContent).toContain("Unpublished. The link no longer opens.");
      expect(container.querySelectorAll("button")).toHaveLength(0);
      expect(linkStatus).not.toHaveBeenCalled();
    } finally { root.unmount(); }
  });
});
