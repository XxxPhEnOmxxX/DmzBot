// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ provider: undefined as string | undefined }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual,
    useStore: () => ({ state: { ...actual.initialState, config: { live: { configured: true, voice: "", readTypedReplies: true, idleMinutes: 5, provider: fx.provider } } }, dispatch: vi.fn() }),
  };
});

const { LiveProviderSettings } = await import("./LiveProviderSettings");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

const offered = (provider?: string) => {
  fx.provider = provider;
  flushSync(() => root.render(createElement(LiveProviderSettings, { key: provider ?? "none" })));
  return [...host.querySelectorAll("option")].some((option) => option.value === "codex");
};

describe("the Codex call service", () => {
  it("is not offered in a browser, and only stays in the list while it is the saved choice", () => {
    expect(offered()).toBe(false);
    expect(offered("openai")).toBe(false);
    expect(offered("codex")).toBe(true);
  });
});
