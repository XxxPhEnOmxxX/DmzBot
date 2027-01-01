// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, InstanceInfo } from "@/state/store";
import type { StoreSource } from "@/state/store-context";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: fixture.api }));
const { StoreSourceContext } = await import("@/state/store-context");
const { ProviderKey } = await import("./ProviderKey");

const SECRET = "sk-fixture-planted-0123456789";
const declaration = { keyEnv: "KIMI_MODEL_API_KEY", header: "authorization", baseUrlEnv: "KIMI_MODEL_BASE_URL", baseUrl: "https://models.example.com/v1", models: ["any-model"] };
const engine = (extra: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "kimi", driverKind: "kimiAgent", displayName: "Kimi", access: "subscription",
  snapshot: { state: "available" }, models: { default: "", options: [] }, credential: { state: "missing" }, declaration, ...extra,
} as InstanceInfo);

let root: Root;
let container: HTMLDivElement;
let state: Partial<AppState>;
const refreshInstances = vi.fn(async () => {});
const source: StoreSource = {
  getState: () => state as AppState, subscribe: () => () => {}, dispatch: vi.fn(), refreshInstances, refreshModels: vi.fn(async () => {}), flushBotPatches: async () => null,
};

const render = (instance: InstanceInfo) => flushSync(() => root.render(createElement(StoreSourceContext.Provider, { value: source }, createElement(ProviderKey, { instance }))));
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label);
const keyField = () => container.querySelector<HTMLInputElement>('input[type="password"]')!;
const submit = async (form: string) => { flushSync(() => container.querySelector<HTMLFormElement>(form)!.requestSubmit()); await settle(); };

beforeEach(() => {
  fixture.api.mockReset().mockResolvedValue({ state: "configured" });
  refreshInstances.mockClear();
  state = { bots: [{ id: "b1", name: "Kiwi", modelSelection: { instanceId: "kimi", model: "any-model" } }] as AppState["bots"] };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); });

describe("an AI's provider key in Settings", () => {
  it("shows nothing to someone the server told nothing about the key", () => {
    render(engine({ credential: undefined, declaration: undefined }));
    expect(container.innerHTML).toBe("");
  });

  it.each([["missing", "No key saved"], ["configured", "Key saved"], ["refused", "The provider refused this key"], ["expired", "This key has expired"]] as const)("says %s in words", (state_, words) => {
    render(engine({ credential: { state: state_ } }));
    expect(container.querySelector("[data-provider-key-state]")!.textContent).toBe(words);
    expect(text()).toContain("https://models.example.com/v1");
  });

  it("saves a pasted key once and leaves no trace of it in the page", async () => {
    render(engine());
    expect(keyField().value).toBe("");
    keyField().value = SECRET;
    await submit("[data-provider-key-form]");
    expect(fixture.api).toHaveBeenCalledWith("/api/instances/kimi/credential", { method: "PUT", body: JSON.stringify({ secret: SECRET }) });
    expect(keyField().value).toBe("");
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(refreshInstances).toHaveBeenCalled();
  });

  it("does not echo the key when saving it fails", async () => {
    fixture.api.mockRejectedValue(new Error("Enter the key on one line, without spaces."));
    render(engine());
    keyField().value = SECRET;
    await submit("[data-provider-key-form]");
    expect(text()).toContain("Enter the key on one line");
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(keyField().value).toBe("");
  });

  it("offers Replace and Remove for a saved key, and removes it only once confirmed", async () => {
    render(engine({ credential: { state: "configured" } }));
    expect(button("Replace key")).toBeDefined();
    flushSync(() => button("Remove key")!.click());
    expect(fixture.api).not.toHaveBeenCalled();
    flushSync(() => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')].find((node) => node.textContent?.trim() === "Remove")!.click());
    await settle();
    expect(fixture.api).toHaveBeenCalledWith("/api/instances/kimi/credential", { method: "DELETE" });
  });

  it("declares an address with the names the engine reads, and no key field before one is declared", async () => {
    render(engine({ declaration: undefined }));
    expect(keyField()).toBeNull();
    flushSync(() => button("Own address")!.click());
    const field = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    expect([field("keyEnv").value, field("header").value, field("baseUrlEnv").value]).toEqual(["KIMI_MODEL_API_KEY", "authorization", "KIMI_MODEL_BASE_URL"]);
    field("baseUrl").value = "https://models.example.com/v1";
    field("models").value = "any-model, other-model";
    await submit("[data-provider-declaration]");
    expect(fixture.api).toHaveBeenCalledWith("/api/instances/kimi/declaration", { method: "PUT", body: JSON.stringify({
      keyEnv: "KIMI_MODEL_API_KEY", header: "authorization", baseUrl: "https://models.example.com/v1", baseUrlEnv: "KIMI_MODEL_BASE_URL", models: ["any-model", "other-model"],
    }) });
  });

  it("removes the address only once confirmed, saying who loses the AI", async () => {
    render(engine());
    flushSync(() => button("Own address")!.click());
    flushSync(() => button("Remove address")!.click());
    expect(text()).toContain("Kiwi");
    expect(text()).toContain("the saved key is deleted");
    expect(fixture.api).not.toHaveBeenCalled();
    flushSync(() => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button, [role="alertdialog"] button')].find((node) => node.textContent?.trim() === "Remove")!.click());
    await settle();
    expect(fixture.api).toHaveBeenCalledWith("/api/instances/kimi/declaration", { method: "DELETE" });
  });

  it("offers no address form for an engine that takes none", () => {
    render(engine({ driverKind: "claudeAgent", declaration: undefined, credential: { state: "configured" } }));
    expect(button("Own address")).toBeUndefined();
    expect(keyField()).not.toBeNull();
  });

  it("asks a Claude account for the token of `claude setup-token`, with the provider's terms beside it", async () => {
    const claude = { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", declaration: undefined };
    render(engine(claude));
    expect(text()).toContain("Claude token");
    expect(text()).not.toContain("Provider key");
    expect(text()).toContain("claude setup-token");
    expect(container.querySelector("[data-terms-notice]")?.textContent).toBe("The provider's terms may not allow one account used by several people.");
    expect(keyField().placeholder).toBe("Paste the token");
    expect(button("Save token")).toBeDefined();
    render(engine({ ...claude, credential: { state: "configured" } }));
    expect(text()).toContain("Token saved");
    expect(button("Replace token")).toBeDefined();
    flushSync(() => button("Remove token")!.click());
    expect(text()).toContain("Remove the token of Claude?");
    expect(text()).toContain("goes back to its sign-in, if it has one");
  });

  it("says nothing about tokens or terms for an engine with its own address", () => {
    render(engine());
    expect(text()).not.toContain("setup-token");
    expect(container.querySelector("[data-terms-notice]")).toBeNull();
  });
});

describe("a Claude token where the bots could not use it", () => {
  const claude = (credential: InstanceInfo["credential"]) => engine({ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", declaration: undefined, credential });
  const notice = (name: string) => container.querySelector(`[data-provider-notice="${name}"]`)?.textContent ?? "";

  it("warns of a sign-in file on the server, before and after the token is saved", () => {
    for (const state of ["missing", "configured"] as const) {
      render(claude({ state, loginFile: "~/.claude/.credentials.json" }));
      expect(notice("login-file"), state).toContain("~/.claude/.credentials.json");
      expect(notice("login-file"), state).toContain("then save the Claude token");
    }
    render(claude({ state: "configured" }));
    expect(notice("login-file")).toBe("");
  });

  it("does not let a token be saved with the sandbox off, and says why", () => {
    render(claude({ state: "missing", sandboxOff: true }));
    expect(notice("sandbox-off")).not.toBe("");
    expect(container.querySelector<HTMLButtonElement>('[data-provider-key-form] button[type="submit"]')!.disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('[data-provider-key-form] input')!.disabled).toBe(true);
  });

  it("signs Claude in with no terminal: the link, then the code, and never the token's command to run", async () => {
    const claude = engine({ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", declaration: undefined });
    fixture.api.mockImplementation(async (path: string) => path.endsWith("/start")
      ? { auth: { phase: "waiting", flowId: "f1", authorizationUrl: "https://claude.ai/oauth/authorize?code=true", expiresAt: new Date(Date.now() + 900_000).toISOString() } } : { ok: true });
    render(claude);
    flushSync(() => button("Sign in with Claude")!.click());
    flushSync(() => container.querySelector<HTMLElement>("[data-claude-open]")!.click());
    await settle();
    expect(container.querySelector<HTMLAnchorElement>("a[data-claude-open]")!.href).toBe("https://claude.ai/oauth/authorize?code=true");
    const code = container.querySelector<HTMLInputElement>("[data-claude-code] input")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(code, "alice-12345678#state");
      code.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submit("[data-claude-code]");
    expect(fixture.api).toHaveBeenCalledWith("/api/instances/claude/credential/complete", { method: "POST", body: JSON.stringify({ flowId: "f1", code: "alice-12345678#state" }) });
    expect(refreshInstances).toHaveBeenCalled();
    expect(container.querySelector("[data-claude-sign-in]")).toBeNull();
  });

  it("offers no such sign-in for another AI, nor with the sandbox off", () => {
    render(engine());
    expect(container.querySelector("[data-claude-token-sign-in]")).toBeNull();
    render(engine({ driverKind: "claudeAgent", declaration: undefined, credential: { state: "missing", sandboxOff: true } }));
    expect(container.querySelector("[data-claude-token-sign-in]")).toBeNull();
  });
});
