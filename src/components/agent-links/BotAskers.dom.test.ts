// @vitest-environment happy-dom
// Who may ask a shared bot, chosen on its panel by who manages it (2026-12-13-14, L6h).
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { TOUCH_SCREEN } from "@/lib/use-media-query";
import { BotAskers } from "./BotAskers";

const api = vi.fn();
vi.mock("@/state/api", () => ({ api: (...args: unknown[]) => api(...args), ApiError: class extends Error { status = 0; } }));

const ASKERS = { groups: [{ id: "sales", name: "Sales" }], bots: [{ id: "keeper", name: "Keeper" }], people: [{ id: "bruno", name: "Bruno" }] };
let host: HTMLDivElement;
let root: Root;
const added = vi.fn();
const button = () => host.querySelector<HTMLButtonElement>("[data-link-asker-add]")!;
const show = async (answer: () => Promise<unknown>) => {
  api.mockImplementation(async (_path: string, init?: { method?: string }) => (init?.method ? { ok: true } : answer()));
  flushSync(() => root.render(createElement(BotAskers, { botId: "billing", onAdded: added })));
};

beforeEach(() => {
  setLocale("en");
  api.mockReset();
  added.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("who may ask a shared bot", () => {
  it("offers the server's candidates by kind, and lets the chosen one ask for what is ticked", async () => {
    await show(async () => ASKERS);
    await vi.waitFor(() => expect(host.querySelector("select")).not.toBeNull());
    expect(api).toHaveBeenCalledWith("/api/agent-links/askers/billing");
    const select = host.querySelector("select")!;
    expect([...select.options].map((option) => option.textContent)).toEqual(["Choose who", "The agents of the people in Sales", "The bot Keeper", "Bruno's agent"]);
    expect(button().disabled).toBe(true);
    flushSync(() => { select.value = "person:bruno"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    flushSync(() => button().click());
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/api/agent-links", { method: "POST", body: JSON.stringify({ toBot: "billing", from: { kind: "person", id: "bruno" }, can: ["ask"] }) }));
    await vi.waitFor(() => expect(added).toHaveBeenCalled());
  });

  it("keeps the keyboard on the form after adding, on the choice of who", async () => {
    await show(async () => ASKERS);
    await vi.waitFor(() => expect(host.querySelector("select")).not.toBeNull());
    const select = host.querySelector("select")!;
    flushSync(() => { select.value = "person:bruno"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    button().focus();
    flushSync(() => button().click());
    await vi.waitFor(() => expect(added).toHaveBeenCalled());
    expect(document.activeElement).toBe(host.querySelector("[aria-haspopup=listbox]"));
  });

  // On touch the choice is the platform's select, which takes no focus while it is off.
  it("keeps the keyboard there on the platform's select too", async () => {
    const real = window.matchMedia.bind(window);
    vi.spyOn(window, "matchMedia").mockImplementation((query) => (query === TOUCH_SCREEN ? { ...real(query), matches: true, addEventListener: () => {}, removeEventListener: () => {} } as MediaQueryList : real(query)));
    await show(async () => ASKERS);
    await vi.waitFor(() => expect(host.querySelector("select")).not.toBeNull());
    const select = host.querySelector("select")!;
    flushSync(() => { select.value = "person:bruno"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    button().focus();
    flushSync(() => button().click());
    await vi.waitFor(() => expect(added).toHaveBeenCalled());
    expect(document.activeElement).toBe(select);
  });

  it("shows nothing to who the server refuses", async () => {
    await show(async () => { throw new Error("forbidden"); });
    await vi.waitFor(() => expect(api).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.textContent).toBe("");
  });
});
