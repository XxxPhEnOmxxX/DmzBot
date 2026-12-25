// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const bot = (id: string, unitId: string | undefined, hidden = false) => ({ id, name: id, unitId, hidden, section: "Ops", modelSelection: { instanceId: "claude", model: "m" }, approvalMode: "ask", tasks: [] });
const state = { bots: [bot("ada", "north"), bot("bo", "north"), bot("cid", "south"), bot("gone", "north", true), bot("loose", undefined)], instances: [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", models: { default: "m", options: [] } }] };
const persist = vi.fn(async (id: string) => ({ id }));
vi.mock("@/state/store-select", () => ({ sameFields: () => false, useStoreDispatch: () => vi.fn(), useStoreSelector: <T,>(pick: (s: typeof state) => T) => pick(state) }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), persistBotUpdate: (id: string) => persist(id) }));
let admin = true;
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: () => admin }));
await import("@/components/TeamSettingsDialog"); // the lazy screen is slow to load the first time
const { GroupBotSettings } = await import("./GroupBotSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
const press = async (text: string) => {
  const button = [...document.querySelectorAll("button")].find((one) => one.textContent === text)!;
  await act(async () => { button.click(); });
};
const render = async () => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(GroupBotSettings, { unitId: "north", name: "North" })); });
};

beforeEach(() => { setLocale("en"); admin = true; persist.mockClear(); });
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

it("applies an approval level to the bots already in the group, and to no other", async () => {
  await render();
  await press("Settings for all bots…");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Applies to the 2 bots in this group"));
  await act(async () => { document.querySelectorAll<HTMLInputElement>("input[name=team-approval]")[1]!.click(); });
  await press("Apply to 2 bots");
  await vi.waitFor(() => expect(persist.mock.calls.map(([id]) => id)).toEqual(["ada", "bo"]));
});

it("is offered only to who manages bots", async () => {
  admin = false;
  await render();
  expect(document.querySelector("button")).toBeNull();
});
