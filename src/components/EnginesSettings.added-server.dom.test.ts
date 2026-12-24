// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import type { ProviderUse } from "../../shared/provider-use";

const fixture = vi.hoisted(() => ({ state: { instances: [] as InstanceInfo[], bots: [] as Bot[], config: {} as Record<string, unknown> }, calls: [] as Array<{ path: string; method?: string }>,
  inUse: {} as Record<string, ProviderUse>, refuse: null as ProviderUse | null }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({
    state: fixture.state,
    dispatch: (action: { type: string; instances?: InstanceInfo[] }) => { if (action.type === "instances" && action.instances) fixture.state = { ...fixture.state, instances: action.instances }; },
    refreshInstances: async () => {}, refreshModels: async () => {},
  }),
  api: async (path: string, init?: { method?: string }) => {
    fixture.calls.push({ path, method: init?.method });
    if (path === "/api/instances/in-use") return { inUse: fixture.inUse };
    if (init?.method !== "DELETE") return {};
    if (fixture.refuse) throw new ApiError("refused", 409, { error: "refused", inUse: fixture.refuse });
    const instanceId = decodeURIComponent(path.split("/").pop()!);
    return { instances: fixture.state.instances.filter((instance) => instance.instanceId !== instanceId) };
  },
}));
import { ApiError } from "@/state/api";
import { EnginesSettings } from "./EnginesSettings";

const use = (extra: Partial<ProviderUse>): ProviderUse => ({ bots: [], unseenBots: 0, conversations: [], unseenConversations: 0, newBotDefault: false, running: false, ...extra });

function lmStudio(instanceId: string): InstanceInfo {
  return {
    instanceId, driverKind: "openai-compat", displayName: "LM Studio", access: "api", url: "http://127.0.0.1:1234/v1",
    snapshot: { state: "available", authenticated: true }, models: { default: "gemma", options: [] },
  } as unknown as InstanceInfo;
}

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  fixture.state = { instances: [lmStudio("openai-compat-a"), lmStudio("openai-compat-b")], bots: [], config: {} };
  fixture.calls = []; fixture.inUse = {}; fixture.refuse = null;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const render = async () => {
  await act(async () => { root.render(createElement(EnginesSettings, { simple: true, more: { id: "more", open: true, onToggle: () => {} } })); });
};
const buttons = (within: ParentNode, label: string) => [...within.querySelectorAll("button")].filter((item) => item.textContent === label);
const click = async (target: Element | undefined) => { expect(target).toBeTruthy(); await act(async () => { (target as HTMLElement).click(); }); };
const row = (instanceId: string) => container.querySelector(`[data-simple-engine="${instanceId}"]`)!;
const fold = (instanceId: string) => container.querySelector(`[data-provider-fold="${instanceId}"]`)!;

describe("Settings → AI → an added server's Manage", () => {
  it("removes a duplicate LM Studio after asking, and keeps the other one", async () => {
    await render();
    await click(row("openai-compat-b").querySelector("button")!);
    await click(buttons(fold("openai-compat-b"), "Remove")[0]);
    expect(fixture.calls.filter((call) => call.method === "DELETE")).toEqual([]);
    const dialog = document.querySelector("[role=alertdialog]")!;
    expect(dialog.textContent).toContain("Remove LM Studio?");
    await click(buttons(dialog, "Remove")[0]);
    expect(fixture.calls.filter((call) => call.method === "DELETE")).toEqual([{ path: "/api/instances/openai-compat-b", method: "DELETE" }]);
    expect(fixture.state.instances.map((instance) => instance.instanceId)).toEqual(["openai-compat-a"]);
  });

  const openFold = async () => { await render(); await click(row("openai-compat-b").querySelector("button")!); };
  const remove = () => buttons(fold("openai-compat-b"), "Remove")[0]!;

  it("writes out beside the button what the server says holds the account, even what this person's bots do not show", async () => {
    fixture.inUse = { "openai-compat-b": use({ bots: [{ name: "Kiwi" }], unseenBots: 2, newBotDefault: true }) };
    await openFold();
    expect(remove().disabled).toBe(true);
    expect(document.getElementById(remove().getAttribute("aria-describedby")!)!.textContent)
      .toBe("This account is still in use. Bots: Kiwi and 2 more you can't see. It is the model in “Defaults for new bots”. Choose another model there first.");
    await act(async () => setLocale("pt-br"));
    await render();
    expect(fold("openai-compat-b").textContent).toContain("Bots: Kiwi e mais 2 que você não vê. É o modelo em “Padrões para novos bots”.");
  });

  it("goes by the server's answer, not by the bots on screen", async () => {
    fixture.state = { ...fixture.state, bots: [{ id: "kiwi", modelSelection: { instanceId: "openai-compat-b", model: "gemma" } } as unknown as Bot] };
    await openFold();
    expect(remove().disabled).toBe(false);
  });

  it("asks again when a bot's model changes, and offers the removal once nothing holds the account", async () => {
    const on = (instanceId: string) => [{ id: "kiwi", modelSelection: { instanceId, model: "gemma" } } as unknown as Bot];
    fixture.inUse = { "openai-compat-b": use({ bots: [{ name: "Kiwi" }] }) };
    fixture.state = { ...fixture.state, bots: on("openai-compat-b") };
    await openFold();
    expect(remove().disabled).toBe(true);
    fixture.inUse = {};
    fixture.state = { ...fixture.state, bots: on("openai-compat-a") };
    await render();
    await vi.waitFor(async () => { await act(async () => {}); expect(remove().disabled).toBe(false); });
  });

  it("shows the refusal's own reason once, and holds the button, when the use began after the screen asked", async () => {
    fixture.refuse = use({ unseenConversations: 1 });
    await openFold();
    await click(remove());
    await click(buttons(document.querySelector("[role=alertdialog]")!, "Remove")[0]);
    expect(remove().disabled).toBe(true);
    expect(fold("openai-compat-b").textContent!.split("Conversations with their own model: 1 you can't see.")).toHaveLength(2);
  });
});
