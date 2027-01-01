// @vitest-environment happy-dom
// A bot's own switch for the light model (ADR 0018): off by default, usable once its AI has one, only for who may edit it.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatched: [] as unknown[], instances: [] as InstanceInfo[], admin: false }));
vi.mock("@/state/store-select", async (importOriginal) => (await import("@/testing/plain-store-select")).plainStoreSelect(await importOriginal()));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, instances: fixture.instances }, dispatch: (action: unknown) => fixture.dispatched.push(action) }) };
});
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useServerGrants: () => fixture.admin }));
vi.mock("../ModelPicker", () => ({ ModelPicker: () => null, EffortRow: () => null }));

const { setLocale } = await import("@/lib/i18n");
const { ModelSection } = await import("./ModelSection");
const { BotEditorContext } = await import("./BotEditorContext");
const { findSettings } = await import("@/lib/studio/config/find-setting");

const engine = (lightModel?: string) => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available" },
  models: { default: "big", options: [{ id: "big", label: "Big" }, { id: "small", label: "Small" }] }, ...(lightModel ? { lightModel } : {}),
}) as InstanceInfo;
const bot = (extra: Partial<Bot> = {}) => ({ id: "nib", name: "Nib", yourAccess: "edit", modelSelection: { instanceId: "claude", model: "big" }, ...extra }) as unknown as Bot;

let host: HTMLDivElement, root: Root;
const render = async (value: Bot, draft = false) => {
  await act(async () => root.render(createElement(BotEditorContext.Provider, { value: { request: (async () => ({})) as never, draft } }, createElement(ModelSection, { bot: value }))));
};
const card = () => host.querySelector<HTMLElement>("[data-light-peer-turns]");
const toggle = () => card()!.querySelector<HTMLButtonElement>('[role="switch"]')!;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  Object.assign(fixture, { dispatched: [], instances: [engine("small")], admin: false });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("teammates' questions and notices on the light model", () => {
  it("is off until turned on, names the model and says it costs less", async () => {
    await render(bot());
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(toggle().getAttribute("aria-label")).toBe("Teammates' questions and notices on the light model");
    expect(card()!.textContent).toContain("answers on Claude Small instead of its own model");
    expect(card()!.textContent).toContain("It costs less.");
    expect(card()!.textContent).not.toContain("general memory");
    await act(async () => toggle().click());
    await render(bot({ lightPeerTurns: true }));
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    await act(async () => toggle().click());
    expect(fixture.dispatched).toEqual([true, false].map((lightPeerTurns) => ({ type: "updateBot", botId: "nib", patch: { lightPeerTurns } })));
  });

  it("is disabled with the reason while the bot's AI has no light model, yet one left on can be turned off", async () => {
    fixture.instances = [engine(), { ...engine("small"), instanceId: "other" }];
    await render(bot());
    expect(toggle().disabled).toBe(true);
    expect(card()!.textContent).toContain("This bot's AI has no light model yet. An admin picks one in Settings → AI.");
    await render(bot({ lightPeerTurns: true }));
    expect(toggle().disabled).toBe(false);
  });

  it("is drawn only for who may edit the bot, and not while creating one", async () => {
    await render(bot({ yourAccess: "chat" }));
    expect(card()).toBeNull();
    fixture.admin = true;
    await render(bot({ yourAccess: "chat" }));
    expect(card()).not.toBeNull();
    await render(bot(), true);
    expect(card()).toBeNull();
  });

  it("is found by searching the settings for the light model", () => {
    const owner = { edits: true, setsUp: true, talks: true, advanced: true, shared: true, operators: true, can: () => true, apps: [] };
    expect(findSettings("light model", owner).map(({ id }) => id)).toContain("light");
  });
});
