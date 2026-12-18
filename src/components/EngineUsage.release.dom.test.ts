// @vitest-environment happy-dom
// "Try again now" in server mode: without providers.manage it shows only on one's own conversation on that AI, and names it.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let permissions: string[] = [];
vi.mock("@/identity/use-identity", async (original) => ({
  ...await original<object>(),
  useIdentity: () => ({ status: "server", me: { permissions } }),
}));
const release = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/limit-resets", async (original) => ({ ...await original<object>(), releaseLimit: release, limitsCheckedAt: () => 0 }));
const bot = { id: "b", threadId: "t", modelSelection: { instanceId: "claude", model: "m" }, tasks: [] };
vi.mock("@/state/store-select", async (original) => ({
  ...await original<object>(),
  useStoreSelector: (select: (state: unknown) => unknown) => select({ bots: [bot], selectedId: "b", instances: [] }),
  useStoreDispatch: () => vi.fn(),
}));

const { UsageRows } = await import("./EngineUsage");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  release.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const button = async (engine: string) => {
  const limit = { engine, name: "AI", driver: "claude" as const, window: "weekly" as const, usedPercent: 100, resetsAt: Date.now() + 1000, blocked: true, held: true };
  flushSync(() => root.render(createElement(UsageRows, { limit })));
  return host.querySelector<HTMLButtonElement>("[data-usage-release]");
};

describe("Try again now in server mode", () => {
  it("names one's own conversation on that AI, and is not offered for another AI", async () => {
    permissions = [];
    expect(await button("codex")).toBeNull();
    const claude = await button("claude");
    flushSync(() => claude!.click());
    expect(release).toHaveBeenCalledWith("claude", { botId: "b", threadId: "t" });
  });

  it("is the server's own for providers.manage", async () => {
    permissions = ["providers.manage"];
    const codex = await button("codex");
    flushSync(() => codex!.click());
    expect(release).toHaveBeenCalledWith("codex", undefined);
  });
});
