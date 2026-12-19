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

const { LiveKeySetup } = await import("./LiveKeySetup");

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

const typeKey = (value: string) => {
  const input = host.querySelector("input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true })));
};

describe("saving a Live key in the browser", () => {
  it.each([
    ["openai", { live: { key: "sk-test" } }],
    ["gemini", { tts: { geminiKey: "sk-test" } }],
    ["fish", { tts: { fishKey: "sk-test" } }],
    ["elevenlabs", { tts: { key: "sk-test" } }],
  ])("sends the %s key to the server and hands the answer to the store", async (provider, patch) => {
    fx.config = { live: { provider } };
    fx.api.mockResolvedValue({ live: { configured: true } });
    const saved = vi.fn();
    flushSync(() => root.render(createElement(LiveKeySetup, { onSaved: saved })));
    typeKey("sk-test");
    flushSync(() => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(fx.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify(patch) });
    expect(fx.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: { live: { configured: true } } });
  });
});
