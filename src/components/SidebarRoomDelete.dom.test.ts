// @vitest-environment happy-dom
// A room's menu offers to delete it only to who the server lets: its creator, or server.manage (2026-12-17-10).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialState, type Group } from "@/state/store";

let permissions: string[] | null = null;
vi.mock("@/identity/use-identity", async (original) => ({
  ...await original<object>(),
  useIdentity: () => (permissions ? { status: "server", me: { permissions } } : { status: "local" }),
}));
let state = initialState;
vi.mock("@/state/store-select", async (original) => ({
  ...await original<object>(),
  useStoreSelector: (select: (value: typeof initialState) => unknown) => select(state),
  useStoreDispatch: () => vi.fn(),
}));
vi.mock("@/state/store-ref", () => ({ useStoreRef: () => ({ state: () => state }) }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));

const { RoomContextMenu } = await import("./Sidebar");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function offersDelete(own: boolean): Promise<boolean> {
  const group = { id: "g", threadId: "t", name: "Room", memberIds: [], messages: [], ...(own ? { createdByMe: true } : {}) } as unknown as Group;
  state = { ...initialState, groups: [group] };
  await act(async () => root.render(createElement(RoomContextMenu, { menu: { groupId: "g", x: 0, y: 0 }, onClose: vi.fn(), onMoveToSection: vi.fn(), onDelete: vi.fn() })));
  return [...document.querySelectorAll("[data-room-menu] [role=menuitem]")].some((item) => item.textContent === "Delete group chat");
}

describe("delete in a room's menu", () => {
  it.each([
    ["the creator", ["rooms.create"], true, true],
    ["someone else", ["rooms.create"], false, false],
    ["who holds server.manage", ["server.manage"], false, true],
    ["anyone in the local mode", null, false, true],
  ] as const)("in server mode goes to %s", async (_, held, own, offered) => {
    permissions = held ? [...held] : null;
    expect(await offersDelete(own)).toBe(offered);
  });
});
