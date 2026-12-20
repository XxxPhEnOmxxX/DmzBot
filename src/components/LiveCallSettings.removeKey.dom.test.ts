// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ config: {} as Record<string, unknown>, api: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    api: (...args: unknown[]) => fx.api(...args),
    useStore: () => ({ state: { ...actual.initialState, config: fx.config }, dispatch: fx.dispatch }),
  };
});

const { LiveCallSettings } = await import("./LiveCallSettings");

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  fx.dispatch.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("removing the Live key in the browser", () => {
  it("clears it on the server and hands the answer to the store", async () => {
    fx.config = { live: { configured: true, keySource: "live", voice: "marin", readTypedReplies: true, idleMinutes: 5 } };
    fx.api.mockResolvedValue({ live: { configured: false } });
    flushSync(() => root.render(createElement(LiveCallSettings, { onClose: vi.fn() })));
    const remove = [...host.querySelectorAll("button")].find((button) => button.textContent === "Remove key")!;
    flushSync(() => remove.click());
    await vi.waitFor(() => expect(fx.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: { live: { configured: false } } }));
    expect(fx.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ live: { key: "" } }) });
  });
});
