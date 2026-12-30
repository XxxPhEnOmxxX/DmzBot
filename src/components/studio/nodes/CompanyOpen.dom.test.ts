// @vitest-environment happy-dom
// Each thing on the company's node asks what is asked where it is today.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { StudioView } from "../../../../shared/studio";

const may = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { server: false, bots: false, signedIn: false, structure: false, policy: false };
});
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useCan: (one: string) => one === "bots.manage" && may.bots || one === "server.manage" && may.server }));
// The dialog itself is the one Settings opens, with its own tests; here it matters who reaches it and where it lands.
vi.mock("../../NewBotDialog", () => ({ NewBotDialog: ({ defaultsMode }: { defaultsMode?: boolean }) => h("div", { "data-new-bot-editor": defaultsMode ? "defaults" : "create" }) }));
vi.mock("@/identity/use-identity", async (original) => ({ ...await original<object>(), useIdentity: () => ({ status: may.signedIn ? "server" : "desktop" }) }));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => ({ version: 1, structure: may.structure, reach: "open", units: [{ id: "buy", parentId: null, name: "Compras", label: "", defaultLevel: "chat", manages: false }] }) }));
import { CompanyOpen } from "./CompanyOpen";

let host: HTMLDivElement, root: Root;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });
const draw = async () => {
  const view: StudioView = { version: "1", root: "company", places: [], links: [], unavailable: [], items: [], nodes: [{ id: "company", kind: "company", name: "Acme", can: may.policy ? [{ op: "set_channel_policy", allowed: true }] : [] }] };
  await act(async () => root.render(h(CompanyOpen, { view, hold: () => () => {}, reload: () => {} })));
  await settle();
};
const buttons = () => [...host.querySelectorAll("button")].map((one) => one.textContent);
const selects = () => [...host.querySelectorAll("select")].map((one) => one.getAttribute("aria-label"));

beforeEach(() => {
  setLocale("en");
  Object.assign(may, { server: false, bots: false, signedIn: false, structure: false, policy: false });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ kinds: [], channels: [], policy: "allow", startsHeld: false }), { status: 200, headers: { "content-type": "application/json" } })));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it("draws nothing for who may do none of it", async () => {
  await draw();
  expect(host.textContent).toBe("");
});

it("offers the General instructions only to who manages bots", async () => {
  may.bots = true;
  await draw();
  expect(buttons()).toEqual(["Shared instructions"]);
});

it("offers the links between agents only where people sign in", async () => {
  may.signedIn = true;
  await draw();
  expect(buttons()).toEqual(["Manage links"]);
});

it("offers the reach between groups only to who may arrange the structure", async () => {
  may.structure = true;
  await draw();
  expect(selects()).toEqual(["Bots of different groups"]);
});

it("shows the channels policy only to who the reading says may set it", async () => {
  may.policy = true;
  await draw();
  expect(selects()).toHaveLength(1);
});

it("opens the defaults for new bots, out of the node, only to who has the server", async () => {
  may.server = true;
  await draw();
  expect(buttons()).toEqual(["Defaults for new bots"]);
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector("[data-new-bot-editor]")).toBeNull();
  expect(document.querySelector<HTMLElement>("[data-new-bot-editor]")!.dataset.newBotEditor).toBe("defaults");
});
