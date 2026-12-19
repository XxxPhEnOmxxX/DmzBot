// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/lib/relay-server", async (original) => ({ ...await original<typeof import("@/lib/relay-server")>(), serverFetch: (...args: unknown[]) => fx.fetch(...args) }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, useStore: () => ({ state: { ...actual.initialState, config: {} }, dispatch: vi.fn() }) };
});

const { LocalComputerSection } = await import("./LocalComputerSection");

const status = {
  platform: "linux", runtime: "docker", available: ["docker"], daemonUp: true, image: true, imageMatches: true, managed: true,
  container: "stopped", network: "loopback", security: "hardened", persistence: "durable", desktopReady: false, ready: false, problem: null,
  image_ref: "img", base_image_ref: "img", driver_version: "1", container_name: "vm", workspace_path: "/w", workspace_guest_path: "/g", idle_timeout_ms: 0,
};
const answer = (url: string) => new Response(JSON.stringify(url.includes("/api/local-computer/status") ? status : { instances: [] }), { status: 200, headers: { "content-type": "application/json" } });

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  fx.fetch.mockReset().mockImplementation(async (url: string) => answer(String(url)));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const removeButton = () => [...host.querySelectorAll("button")].find((button) => (button.textContent?.trim() ?? "").startsWith("Delete"));

describe("deleting the shared computer in a browser", () => {
  it("asks with the browser's own confirm, and sends nothing when it is refused", async () => {
    const confirm = vi.fn(() => false);
    window.confirm = confirm;
    flushSync(() => root.render(createElement(LocalComputerSection, { privateOnly: true })));
    await vi.waitFor(() => expect(removeButton()).toBeDefined());
    flushSync(() => removeButton()!.click());
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fx.fetch.mock.calls.some(([url]) => String(url).includes("/api/local-computer/remove"))).toBe(false);
  });

  it("goes on to delete when it is accepted", async () => {
    window.confirm = vi.fn(() => true);
    flushSync(() => root.render(createElement(LocalComputerSection, { privateOnly: true })));
    await vi.waitFor(() => expect(removeButton()).toBeDefined());
    flushSync(() => removeButton()!.click());
    await vi.waitFor(() => expect(fx.fetch.mock.calls.some(([url]) => String(url).includes("/api/local-computer/remove"))).toBe(true));
  });
});
