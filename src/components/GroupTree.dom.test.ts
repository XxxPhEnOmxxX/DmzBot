// @vitest-environment happy-dom
// The groups as a tree on the team map and the sidebar: every group on the map, on the sidebar only those holding a bot the
// person sees, all of it by keyboard; with no group, both screens are as they were.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { orgTree } from "@/lib/org-tree";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetIdentity } from "@/identity/use-identity";
import { scriptFetch, settle } from "@/testing/identity-dom";
import type { OrgUnitView, OrgView } from "../../shared/org";
import { GroupTree } from "./GroupTree";
import { SidebarGroups } from "./SidebarGroups";

vi.mock("./TeamCanvas", () => ({ TeamCanvas: () => createElement("div", { "data-canvas": true }) }));
const { initialState, StoreContext } = await import("@/state/store");
const { TeamMapPage } = await import("./TeamMapPage");
const { setLocale, t } = await import("@/lib/i18n");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const unit = (id: string, name: string, parentId: string | null = null): OrgUnitView => ({ id, name, parentId, label: "", defaultLevel: "chat", manages: false });
const UNITS = [unit("s", "Sul"), unit("c", "Caixa", "s"), unit("n", "Norte"), unit("v", "Vazio")];
const bot = (id: string, name: string, unitId?: string, over: object = {}) => ({ id, threadId: `${id}-t`, name, title: "", description: "", color: "green", notifications: true, unread: false, messages: [], modelSelection: { instanceId: "x", model: "y" }, ...(unitId ? { unitId } : {}), ...over });
const BOTS = [bot("balcao", "Balcão", "c"), bot("zeca", "Zeca", "n"), bot("solto", "Solto")];
const view = (units: OrgUnitView[] = UNITS): OrgView => ({ version: 1, structure: false, reach: "coordinators", units: structuredClone(units) });
const ME = { match: /identity\/me$/, body: { person: { id: "p1", email: "gina@acme.test", name: "Gina", profile: { id: "x", kind: "custom", name: "X" } }, permissions: [] } };

let host: HTMLDivElement;
let root: Root;
let sent: ReturnType<typeof scriptFetch>["sent"];
const dispatch = vi.fn();

const wait = async () => { await act(async () => { await settle(); }); await act(async () => { await settle(); }); };
const serve = (seen: OrgView) => { ({ sent } = scriptFetch([ME, { match: "/api/org", method: "GET", body: seen }])); };
const draw = async (node: ReturnType<typeof createElement>, bots: object[] = BOTS) => {
  await act(async () => { root.render(createElement(StoreContext.Provider, { value: { state: { ...initialState, bots }, dispatch } as never }, node)); });
  await wait();
};
const items = () => [...host.querySelectorAll<HTMLElement>('[role="treeitem"]')];
const names = () => items().map((item) => item.querySelector("[data-tree-name]")!.textContent);
const item = (name: string) => items().find((one) => one.querySelector("[data-tree-name]")!.textContent === name)!;
const press = async (key: string) => { await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }); };
const focused = () => document.activeElement!.querySelector("[data-tree-name]")?.textContent;

beforeEach(() => { forgetIdentity(); setLocale("en"); dispatch.mockReset(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("the tree of groups", () => {
  it("puts each bot under its group, groups and bots by name, and leaves a bot with no group or no such group out", () => {
    const tree = orgTree(UNITS, [...BOTS, bot("lost", "Lost", "gone"), bot("away", "Away", "c", { hidden: true })]);
    expect(tree.map((node) => node.unit.name)).toEqual(["Norte", "Sul", "Vazio"]);
    expect(tree[1]!.units.map((node) => [node.unit.name, node.bots.map((one) => one.name)])).toEqual([["Caixa", ["Balcão"]]]);
  });

  it("keeps, where only groups with bots are wanted, those and the groups above them", () => {
    const tree = orgTree(UNITS, [BOTS[0]!], { onlyWithBots: true });
    expect(tree.map((node) => [node.unit.name, node.units.map((child) => child.unit.name)])).toEqual([["Sul", ["Caixa"]]]);
  });

  it("is walked, folded and opened by keyboard alone", async () => {
    const opened = vi.fn();
    await draw(createElement(GroupTree, { nodes: orgTree(UNITS, BOTS), label: "Groups", onOpen: opened }));
    expect(host.querySelector('[role="tree"]')!.getAttribute("aria-label")).toBe("Groups");
    expect(names()).toEqual(["Norte", "Zeca", "Sul", "Caixa", "Balcão", "Vazio"]);
    expect(items().map((one) => one.getAttribute("aria-level"))).toEqual(["1", "2", "1", "2", "3", "1"]);
    expect(items().map((one) => one.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
    // A group with nothing in it has nothing to unfold, and says no number.
    expect(item("Vazio").hasAttribute("aria-expanded")).toBe(false);
    expect(item("Vazio").textContent).toBe("Vazio");

    act(() => item("Norte").focus());
    await press("ArrowDown");
    expect(focused()).toBe("Zeca");
    await press("ArrowLeft");
    expect(focused()).toBe("Norte");
    await press("ArrowLeft");
    expect(item("Norte").getAttribute("aria-expanded")).toBe("false");
    expect(names()).toEqual(["Norte", "Sul", "Caixa", "Balcão", "Vazio"]);
    await press("ArrowRight");
    expect(names()).toContain("Zeca");
    await press("ArrowRight");
    expect(focused()).toBe("Zeca");
    await press("End");
    expect(focused()).toBe("Vazio");
    await press("ArrowUp");
    expect(focused()).toBe("Balcão");
    await press("Enter");
    expect(opened).toHaveBeenCalledWith("balcao");
    await press("Home");
    await press("Enter");
    expect(item("Norte").getAttribute("aria-expanded")).toBe("false");
  });
});

describe("the sidebar", () => {
  it("shows the groups holding a bot the person sees, reads them again when told, and opens one", async () => {
    const seen = view();
    serve(seen);
    await draw(createElement(SidebarGroups));
    expect(names()).toEqual(["Norte", "Zeca", "Sul", "Caixa", "Balcão"]);
    await act(async () => { item("Zeca").click(); });
    expect(dispatch).toHaveBeenCalled();
    seen.units[2]!.name = "Leste";
    await act(async () => { publishLiveFrame({ kind: "org", version: 2 } as never); await new Promise((resolve) => setTimeout(resolve, 80)); });
    await wait();
    expect(names()[0]).toBe("Leste");
    const header = host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    await act(async () => { header.click(); });
    expect(items()).toEqual([]);
  });

  it("is as it was, and asks nothing, when no bot the person sees is in a group", async () => {
    serve(view());
    await draw(createElement(SidebarGroups), [BOTS[2]!]);
    expect(host.innerHTML).toBe("");
    expect(sent.filter((request) => request.path === "/api/org")).toEqual([]);
  });
});

describe("the team map", () => {
  const choice = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((one) => one.textContent === label);

  it("offers the groups beside the map, with every group and only the bots the person sees", async () => {
    serve(view());
    await draw(createElement(TeamMapPage));
    expect(host.querySelector("[data-canvas]")).not.toBeNull();
    expect(items()).toEqual([]);
    await act(async () => { choice(t("canvas.view.groups"))!.click(); });
    expect(names()).toEqual(["Norte", "Zeca", "Sul", "Caixa", "Balcão", "Vazio"]);
    expect(host.querySelector("[data-canvas]")).toBeNull();
    await act(async () => { choice(t("canvas.view.map"))!.click(); });
    expect(host.querySelector("[data-canvas]")).not.toBeNull();
  });

  it("offers no choice where there is no group", async () => {
    serve(view([]));
    await draw(createElement(TeamMapPage));
    expect(host.querySelector('[role="radio"]')).toBeNull();
    expect(host.querySelector("[data-canvas]")).not.toBeNull();
  });
});
