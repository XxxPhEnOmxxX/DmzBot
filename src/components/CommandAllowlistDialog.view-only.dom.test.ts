// @vitest-environment happy-dom
// Saving a rule in a shared bot takes "edit" (2026-12-27-36): who has less is not offered the form to be refused by.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addPhoneLayer, phoneLayerBack, phoneLayerCount } from "@/lib/phone-layers";

const fixture = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(),
  useStoreSelector: (select: (state: unknown) => unknown) => select(fixture.state),
}));
vi.mock("@/state/store", () => ({
  api: async () => ({ supported: true, rules: [{ id: "r1", command: "git status", cwd: "/w", providerInstanceId: "fake" }], context: { cwd: "/w", providerInstanceId: "fake" } }),
}));
const { CommandAllowlistDialog } = await import("./CommandAllowlistDialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); });

const show = async (yourAccess: string | undefined) => {
  fixture.state = { instances: [], bots: [{ id: "bot-1", ...(yourAccess ? { yourAccess } : {}) }] };
  await act(async () => root.render(createElement(CommandAllowlistDialog, { botId: "bot-1", botName: "Scout", onClose: () => {} })));
};

it.each([undefined, "edit"])("offers to add a rule to who may edit (%s)", async (access) => {
  await show(access);
  expect(document.body.querySelector("form")).not.toBeNull();
});

it("shows the rules and says who may add one to who may not edit", async () => {
  await show("chat");
  expect(document.body.textContent).toContain("git status");
  expect(document.body.querySelector("form")).toBeNull();
  expect(document.body.textContent).toContain("Only who can edit this bot can add rules.");
});

it("is what a phone's back closes, before what is under it", async () => {
  const closed = vi.fn(), under = vi.fn(), remove = addPhoneLayer(0, under);
  fixture.state = { instances: [], bots: [{ id: "bot-1" }] };
  await act(async () => root.render(createElement(CommandAllowlistDialog, { botId: "bot-1", botName: "Scout", onClose: closed })));
  await act(async () => phoneLayerBack());
  expect(closed).toHaveBeenCalledOnce();
  expect(under).not.toHaveBeenCalled();
  await act(async () => root.render(null));
  expect(phoneLayerCount()).toBe(1);
  remove();
});
