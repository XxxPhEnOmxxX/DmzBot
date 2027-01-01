// @vitest-environment happy-dom
// The accounts card takes the credential the server offers: a Claude token, or a Codex provider's key (2027-01-01-04).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";
import type { StoreSource } from "@/state/store-context";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ state: { instances: [] as InstanceInfo[], bots: [] as Bot[], config: {} as Record<string, unknown> }, api: vi.fn() }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: () => {}, refreshInstances: async () => {}, refreshModels: async () => {} }),
  api: fixture.api,
}));
const { StoreSourceContext } = await import("@/state/store-context");
const { EnginesSettings } = await import("./EnginesSettings");

const TOKEN = "fixture-planted-token-0123456789";
const claude = (extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", cliDefault: "claude", access: "subscription",
  install: { command: "install-claude", signInCommand: "claude" },
  snapshot: { state: "unavailable", reasonCode: "provider_login", reason: "Claude cannot run here" }, models: { default: "", options: [] },
  credential: { state: "missing" }, ...extra,
} as unknown as InstanceInfo);
const source = {
  getState: () => fixture.state, subscribe: () => () => {}, dispatch: () => {}, refreshInstances: async () => {}, refreshModels: async () => {}, flushBotPatches: async () => null,
} as unknown as StoreSource;

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  fixture.api.mockReset().mockResolvedValue({});
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const render = async (...instances: InstanceInfo[]) => {
  fixture.state = { instances, bots: [], config: {} };
  await act(async () => { root.render(createElement(StoreSourceContext.Provider, { value: source }, createElement(EnginesSettings))); });
};
const keys = () => [...container.querySelectorAll("[data-provider-key]")].map((node) => node.getAttribute("data-provider-key"));

describe("the credential on a provider's accounts card", () => {
  it("takes the Claude token while Claude cannot run here", async () => {
    await render(claude());
    expect(keys()).toEqual(["claude"]);
    const field = container.querySelector<HTMLInputElement>('[data-provider-key="claude"] input[type="password"]')!;
    field.value = TOKEN;
    await act(async () => { container.querySelector<HTMLFormElement>('[data-provider-key="claude"] form')!.requestSubmit(); });
    expect(fixture.api).toHaveBeenCalledWith("/api/instances/claude/credential", { method: "PUT", body: JSON.stringify({ secret: TOKEN }) });
    expect(container.innerHTML).not.toContain(TOKEN);
  });

  it("keeps one on each account once Claude runs, so a token can be replaced or removed", async () => {
    const ready = { state: "available", authenticated: true } as InstanceInfo["snapshot"];
    await render(claude({ snapshot: ready, credential: { state: "configured" } }), claude({ instanceId: "claude-work", displayName: "Work", snapshot: ready }));
    expect(keys()).toEqual(["claude", "claude-work"]);
    expect(container.querySelector('[data-account="claude"] [data-provider-key-state]')?.textContent).toBe("Token saved");
  });

  it("offers each account's while none of them can run", async () => {
    await render(claude(), claude({ instanceId: "claude-work", displayName: "Work" }));
    expect(keys()).toEqual(["claude", "claude-work"]);
  });

  it("shows a Codex provider's key", async () => {
    await render({ instanceId: "codex", driverKind: "codex", displayName: "Codex", cliDefault: "codex", models: { default: "m", options: [] },
      snapshot: { state: "available", authenticated: false, chatgptPlan: true }, credential: { state: "missing" } } as unknown as InstanceInfo);
    expect(keys()).toEqual(["codex"]);
  });

  it("shows nothing where the server offers no credential", async () => {
    await render(claude({ credential: undefined }));
    expect(keys()).toEqual([]);
  });

  it.each([["refused", "The provider refused this token"], ["expired", "This token has expired"]] as const)("never says ready or signed in over a token that is %s (2027-01-01-07)", async (state, words) => {
    const ready = { state: "available", authenticated: true } as InstanceInfo["snapshot"];
    await render(claude({ snapshot: ready, credential: { state } }));
    const row = container.querySelector('[data-account="claude"]')!;
    expect(row.getAttribute("data-account-state")).toBe("refused");
    expect(row.textContent).toContain(words);
    expect(container.textContent).not.toContain("Ready");
    expect(row.textContent).not.toMatch(/Signed in|Sign-in active/);
    expect(row.querySelector('[data-provider-key] input[type="password"]')).not.toBeNull();
    await render(claude({ snapshot: ready, credential: { state: "configured" } }));
    expect(container.querySelector('[data-account="claude"]')!.getAttribute("data-account-state")).toBe("signedIn");
    expect(container.textContent).toContain("Ready");
  });
});
