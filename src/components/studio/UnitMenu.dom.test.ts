// @vitest-environment happy-dom
// "Configure" on a group or the company is offered only to who has something to change there.
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { TreeNode } from "@/lib/studio/tree";

const may = vi.hoisted(() => ({ bots: false, structure: false, leads: false, server: false, connectors: false, creates: false }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useNewBotMenus: () => ({ showNewBot: may.creates }), useCan: (one: string) => (one === "bots.manage" && may.bots) || (one === "server.manage" && may.server) || (one === "connectors.manage" && may.connectors) }));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => ({ structure: may.structure, units: [{ id: "buy", manages: may.leads }] }) }));
vi.mock("@/state/store-select", async (original) => ({ ...await original<object>(), useStoreDispatch: () => () => {} }));
import { useNodeActions } from "./UnitMenu";

const node = (kind: TreeNode["kind"], id: string) => ({ kind, id, name: id }) as TreeNode;
const offers = (of: TreeNode, item = "Configure"): boolean => {
  let labels: string[] = [];
  const Probe = () => { labels = useNodeActions(new Map(), undefined, undefined, undefined, () => {}).actionsOf(of).map((one) => one.label); return null; };
  const host = document.createElement("div"), root = createRoot(host);
  flushSync(() => root.render(h(Probe)));
  flushSync(() => root.unmount());
  return labels.includes(item);
};

beforeEach(() => { setLocale("en"); Object.assign(may, { bots: false, structure: false, leads: false, server: false, connectors: false, creates: false }); });

it("offers nothing to who neither answers for the group nor arranges the structure", () => {
  expect([offers(node("unit", "unit:buy")), offers(node("company", "company"))]).toEqual([false, false]);
});

it("offers the group to who answers for it, and not the company", () => {
  may.leads = true;
  expect([offers(node("unit", "unit:buy")), offers(node("company", "company"))]).toEqual([true, false]);
});

it("offers the company to who manages bots, and both to who arranges the structure", () => {
  may.bots = true;
  expect(offers(node("company", "company"))).toBe(true);
  may.bots = false; may.structure = true;
  expect([offers(node("unit", "unit:buy")), offers(node("company", "company"))]).toEqual([true, true]);
});

it.each(["server", "connectors"] as const)("offers the company, and no group, to who only has %s.manage: its node has something of theirs", (only) => {
  may[only] = true;
  expect([offers(node("unit", "unit:buy")), offers(node("company", "company"))]).toEqual([false, true]);
});

// 2027-01-01-13: a member who may make bots was offered one in groups the server refuses them.
it("offers a new bot in a group only to who may make bots and manages that group or every bot", () => {
  const here = (now: Partial<typeof may>) => { Object.assign(may, { bots: false, leads: false, creates: false }, now); return offers(node("unit", "unit:buy"), "New bot here"); };
  expect(here({ creates: true })).toBe(false);
  expect(here({ leads: true })).toBe(false);
  expect(here({ creates: true, leads: true })).toBe(true);
  expect(here({ creates: true, bots: true })).toBe(true);
});
