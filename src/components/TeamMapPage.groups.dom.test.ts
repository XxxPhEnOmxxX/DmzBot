// @vitest-environment happy-dom
// The map's cards are the groups: moving a bot between them changes its group, asking first (2026-12-13-11).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";
import type { OrgView } from "../../shared/org";

const fixture = vi.hoisted(() => ({ canvas: null as null | Record<string, any>, sent: [] as unknown[], refuse: false, manage: true, view: null as unknown }));
vi.mock("./TeamCanvas", () => ({ TeamCanvas: (props: Record<string, unknown>) => { fixture.canvas = props; return null; } }));
vi.mock("./CanvasComputers", () => ({ CanvasComputers: () => null }));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => fixture.view }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useCan: () => fixture.manage }));
vi.mock("@/lib/org-api", async (original) => ({
  ...await original<object>(),
  loadGains: async () => ({ ok: true, data: { gains: ["Mail"] } }),
  setBotUnit: async (botId: string, unitId: string | null) => {
    fixture.sent.push([botId, unitId]);
    return fixture.refuse ? { ok: false, refusal: { status: 403, message: "not yours to move" } } : { ok: true, data: {} };
  },
}));
const bot = (id: string, unitId?: string) => ({ id, name: id, unitId, threadId: `t-${id}`, messages: [], tasks: [], hidden: false }) as unknown as Bot;
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  const state = { ...actual.initialState, bots: [bot("Ana", "u1"), bot("Bia")] };
  return { ...actual, useStore: () => ({ state, dispatch: () => {} }), api: async () => ({ collaborations: [], queued: [], running: [], computers: [] }) };
});
const { TeamMapPage } = await import("./TeamMapPage");

const view: OrgView = {
  version: 1, structure: false, reach: "open",
  units: [{ id: "u1", parentId: null, name: "Vendas", label: "", defaultLevel: "chat", manages: true, coordinatorId: "Ana" },
    { id: "u2", parentId: null, name: "Caixa", label: "", defaultLevel: "chat", manages: true }],
  movable: [{ id: "Ana", name: "Ana", unitId: "u1" }, { id: "Bia", name: "Bia", unitId: null }],
};
let host: HTMLDivElement, root: Root;
const wait = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 1)); });
const show = async () => { await act(async () => root.render(createElement(TeamMapPage))); await wait(); };
const press = async (name: string) => {
  const button = [...document.body.querySelectorAll("button")].find((one) => one.textContent?.trim() === name);
  expect(button, name).toBeTruthy();
  await act(async () => button!.click()); await wait();
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(fixture, { canvas: null, sent: [], refuse: false, manage: true, view });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const cards = () => (fixture.canvas!.sections as Array<{ key: string; name: string; chiefs: Bot[]; members: Bot[] }>)
  .map((card) => [card.name, [...card.chiefs, ...card.members].map((one) => one.id)]);
const ana = bot("Ana", "u1"), bia = bot("Bia");

it("draws the groups as cards, with no department to create, rename or delete", async () => {
  await show();
  expect(cards()).toEqual([["No group", ["Bia"]], ["Vendas", ["Ana"]], ["Caixa", []]]);
  expect(document.body.textContent).not.toContain("Create department");
});

it("asks before a move, saying what the bot gets, then puts it in the group", async () => {
  await show();
  let moved: Promise<boolean>;
  await act(async () => { moved = fixture.canvas!.onMove(ana, "u2"); });
  await wait();
  expect(fixture.sent).toEqual([]);
  expect(document.body.textContent).toContain("Put Ana in Caixa?");
  expect(document.body.textContent).toContain("Mail");
  await press("Put in group");
  await expect(moved!).resolves.toBe(true);
  expect(fixture.sent).toEqual([["Ana", "u2"]]);
});

// Security: the map offers only what Settings → Groups does, and shows the server's refusal.
it("offers no drop to who may not move the bot", async () => {
  fixture.manage = false;
  await show();
  expect(fixture.canvas!.mayDrop(bia, "u2"), "a bot in no group is bots.manage's").toBe(false);
  expect(fixture.canvas!.mayDrop(ana, ""), "so is taking one out").toBe(false);
  expect(fixture.canvas!.mayDrop(ana, "u2")).toBe(true);
});

it("leaves the bot where it was and says why when the server refuses", async () => {
  fixture.refuse = true;
  await show();
  let moved: Promise<boolean>;
  await act(async () => { moved = fixture.canvas!.onMove(ana, ""); });
  const settled = moved!.then(() => "moved", () => "refused");
  await wait();
  await press("Move bot");
  await expect(settled).resolves.toBe("refused");
  expect(document.querySelector("[role=alert]")?.textContent).toContain("not yours to move");
});
