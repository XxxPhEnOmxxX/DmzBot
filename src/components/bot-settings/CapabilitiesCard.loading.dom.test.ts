// @vitest-environment happy-dom
// The Capabilities card while its request is out, and when the answer never comes: through the app's own request helper.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const manages = vi.hoisted(() => ({ now: false }));
vi.mock("@/lib/interface-mode", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/interface-mode")>(), useAdvancedMode: () => false }));
vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(), useStoreDispatch: () => () => {},
  useStoreSelector: (read: (state: unknown) => unknown) => read({ config: { toolGroups: ["pages"], treg: { configured: true } } }),
}));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => manages.now }));
const { CapabilitiesCard } = await import("./CapabilitiesCard");
const { CAPABILITIES_WAIT_MS } = await import("./bot-capabilities");

const ANSWER = { capabilities: [{ id: "pages", on: true, tokens: 1, calls: 2, refused: 0 }], mcpCalls: {} };
let host: HTMLDivElement, root: Root;
/** The deadlines given, each ended by the test. */
let deadlines: { ms: number; end(): void }[];
let fetched: ReturnType<typeof vi.fn>;
/** As a browser's fetch: pending until its signal aborts it. */
const never = (_path: string, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
const render = async (id = "nib", bot: Partial<Bot> = {}) => { await act(async () => root.render(createElement(CapabilitiesCard, { key: id, bot: { id, name: "Nib", ...bot } as Bot, patch: () => {} }))); };
const alert = () => host.querySelector('[role="alert"]'), status = () => host.querySelector('[role="status"]');
const expire = async () => { await act(async () => deadlines.at(-1)!.end()); };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  deadlines = []; manages.now = false;
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    deadlines.push({ ms, end: () => controller.abort(new DOMException("timed out", "TimeoutError")) });
    return controller.signal;
  });
  fetched = vi.fn(never); vi.stubGlobal("fetch", fetched);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { deadlines.forEach((one) => one.end()); await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("says it is loading, and after the deadline that it could not, with a way to try again that asks anew", async () => {
  await render();
  expect(status()!.textContent).toBe("Loading what this bot can use…");
  expect(alert()).toBeNull();
  expect(deadlines.map((one) => one.ms)).toEqual([CAPABILITIES_WAIT_MS]);
  await expire();
  expect(status()).toBeNull();
  expect(alert()!.textContent).toContain("Couldn't load");
  expect(host.querySelector('[data-capability="memory"]')).not.toBeNull();

  await act(async () => alert()!.querySelector("button")!.click());
  expect(fetched).toHaveBeenCalledTimes(2);
  expect(status(), "it says it is trying").not.toBeNull();
  expect(alert()).toBeNull();
  expect(host.querySelector('[data-capability="memory"]'), "the switches stay in reach").not.toBeNull();
  fetched.mockImplementation(async () => new Response(JSON.stringify(ANSWER)));
  await expire();
  await act(async () => alert()!.querySelector("button")!.click());
  expect(host.querySelector('[data-capability="pages"]')!.textContent).toContain("2 times");
  expect(status()).toBeNull();
});

it("does not hand a request that never answered to the next card that opens", async () => {
  await render("ink");
  await render("other");
  await act(async () => deadlines.forEach((one) => one.end()));
  fetched.mockImplementation(async () => new Response(JSON.stringify(ANSWER)));
  await render("ink");
  expect(host.querySelector('[data-capability="pages"]')).not.toBeNull();
});

it.each([["cut short", "{\"capabilities\":[{"], ["another page's", "<!doctype html>"]])("takes an answer that is %s for a failure", async (_, body) => {
  fetched.mockImplementation(async () => new Response(body));
  await render();
  expect(alert()!.textContent).toContain("Couldn't load");
});

it("gives the profiles the same deadline, and says when they could not be read", async () => {
  manages.now = true;
  await render("nib", { capabilityProfile: "support" });
  expect(fetched.mock.calls.map(([path]) => path)).toEqual(["/api/bots/nib/capabilities", "/api/capability-profiles"]);
  expect(deadlines.map((one) => one.ms)).toEqual([CAPABILITIES_WAIT_MS, CAPABILITIES_WAIT_MS]);
  await act(async () => deadlines.forEach((one) => one.end()));
  expect(host.querySelector("[data-capability-profile]")!.textContent).toContain("Couldn't load the profiles");
});
