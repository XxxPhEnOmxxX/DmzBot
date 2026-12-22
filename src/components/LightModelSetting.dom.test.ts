// @vitest-environment happy-dom
// Settings → AI, an account's light model (ADR 0018): who sees the picker, what it saves, and what it says when refused.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  advanced: true, api: vi.fn(),
  state: { instances: [] as InstanceInfo[], bots: [] as Bot[], config: {} as Record<string, unknown> },
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({
    state: fixture.state,
    dispatch: (action: { type: string; instances?: InstanceInfo[] }) => { if (action.type === "instances") fixture.state = { ...fixture.state, instances: action.instances! }; },
    refreshInstances: async () => {}, refreshModels: async () => {},
  }),
  api: (...args: unknown[]) => fixture.api(...args),
}));
vi.mock("@/lib/interface-mode", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/interface-mode")>(),
  useAdvancedMode: () => fixture.advanced, readAdvancedMode: () => fixture.advanced,
}));

const { setLocale } = await import("@/lib/i18n");
const { ApiError } = await import("@/state/api");
const { AiSignInSettings, EnginesSettings } = await import("./EnginesSettings");

const models = { default: "big", options: [{ id: "big", label: "Big" }, { id: "small", label: "Small" }, { id: "blocked", label: "Blocked", orgBlocked: true }] };
const kimi = (extra: Partial<InstanceInfo> = {}) => ({
  instanceId: "kimi", driverKind: "kimiAgent", displayName: "Kimi", cliDefault: "kimi", models,
  snapshot: { state: "available", authenticated: true }, ...extra,
}) as InstanceInfo;
const claude = (instanceId: string, displayName: string, authenticated = true) => ({
  instanceId, driverKind: "claudeAgent", displayName, cliDefault: "claude", models, snapshot: { state: "available", authenticated },
}) as InstanceInfo;

let host: HTMLDivElement, root: Root;
const draw = async () => { await act(async () => root.render(createElement(EnginesSettings, { simple: true, more: { id: "more", open: true, onToggle: () => {} } }))); };
const open = async (instance: InstanceInfo[], row = instance[0]!.instanceId) => {
  fixture.state = { ...fixture.state, instances: instance };
  await draw();
  await act(async () => host.querySelector<HTMLButtonElement>(`[data-simple-engine="${row}"] button`)!.click());
};
const setting = (id = "kimi") => host.querySelector<HTMLElement>(`[data-light-model="${id}"]`);
const picker = (id = "kimi") => setting(id)!.querySelector("select")!;
const pick = async (value: string) => {
  await act(async () => { picker().value = value; picker().dispatchEvent(new Event("change", { bubbles: true })); });
  await draw();
};
const patched = () => fixture.api.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([path, init]) => [path, JSON.parse(init.body)]);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  fixture.advanced = true;
  fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string) => path === "/api/instances/hidden" ? { instances: [] } : {});
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; setLocale("en"); vi.unstubAllGlobals(); });

const answer = (reply: () => unknown) => fixture.api.mockImplementation(async (path: string, init?: { method?: string }) =>
  path === "/api/instances/hidden" ? { instances: [] } : init?.method === "PATCH" ? reply() : {});

describe("an account's light model", () => {
  it("is None until picked, offers the account's usable models, saves one and clears it", async () => {
    await open([kimi()]);
    expect(picker().value).toBe("");
    expect([...picker().options].map((option) => [option.value, option.text])).toEqual([["", "None"], ["big", "Big"], ["small", "Small"]]);
    expect(setting()!.textContent).toContain("Answers teammates' questions and notices for the bots that turn this on.");
    answer(() => ({ instances: [kimi({ lightModel: "small" })] }));
    await pick("small");
    expect(picker().value).toBe("small");
    answer(() => ({ instances: [kimi()] }));
    await pick("");
    expect(picker().value).toBe("");
    expect(patched()).toEqual([["/api/instances/kimi", { lightModel: "small" }], ["/api/instances/kimi", { lightModel: null }]]);
  });

  it("keeps showing a saved model the account no longer lists", async () => {
    await open([kimi({ lightModel: "gone" })]);
    expect(picker().value).toBe("gone");
  });

  it("says the account refused it, and Try again saves the same model", async () => {
    await open([kimi({ lightModel: "small", lightModelRefused: true })]);
    expect(setting()!.querySelector('[role="status"]')!.textContent).toContain("This account refused Small, so bots are answering on their own model.");
    answer(() => ({ instances: [kimi({ lightModel: "small" })] }));
    await act(async () => setting()!.querySelector<HTMLButtonElement>("[data-light-model-retry]")!.click());
    await draw();
    expect(patched()).toEqual([["/api/instances/kimi", { lightModel: "small" }]]);
    expect(setting()!.querySelector('[role="status"]')).toBeNull();
  });

  it("says in the person's language that a bot is using the account, never the server's own text", async () => {
    setLocale("pt-br");
    await open([kimi()]);
    answer(() => { throw new ApiError("Wait for bots using this account to finish before changing its settings.", 409); });
    await pick("small");
    const alert = () => setting()!.querySelector('[role="alert"]')!.textContent!;
    expect(alert()).toBe("Há bots usando esta conta, ou as configurações dela estão sendo alteradas. Tente novamente quando terminarem.");
    expect(picker().value).toBe("");
    answer(() => { throw new ApiError("\"small\" is not one of this account's models.", 400); });
    await pick("small");
    expect(alert()).toBe("Não foi possível salvar o modelo leve. Tente novamente.");
  });

  it("is one per signed-in account on a shared card, each named", async () => {
    await open([claude("claude", "Claude"), claude("claude-2", "Work"), claude("claude-3", "Out", false)]);
    expect([...host.querySelectorAll("[data-light-model]")].map((row) => row.getAttribute("data-light-model"))).toEqual(["claude", "claude-2"]);
    expect(setting("claude-2")!.textContent).toContain("Light model · Work");
  });

  it("is not drawn in Simple, on a read-only engine, without a model list, or on the chat's sign-in card", async () => {
    await open([kimi({ readOnly: true })]);
    expect(setting()).toBeNull();
    await act(async () => root.render(null));
    await open([kimi({ models: { default: "", options: [] } })]);
    expect(setting()).toBeNull();
    await act(async () => root.render(null));
    fixture.advanced = false;
    await open([kimi()]);
    expect(setting()).toBeNull();
    fixture.advanced = true;
    fixture.state = { ...fixture.state, instances: [claude("claude", "Claude")] };
    await act(async () => root.render(createElement(AiSignInSettings)));
    expect(setting("claude")).toBeNull();
  });
});
