// @vitest-environment happy-dom
// Who may ask a shared bot, chosen on its panel by who manages it (2026-12-13-14, L6h).
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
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

  it("shows nothing to who the server refuses", async () => {
    await show(async () => { throw new Error("forbidden"); });
    await vi.waitFor(() => expect(api).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.textContent).toBe("");
  });
});
