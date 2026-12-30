// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { StudioView } from "../../../../shared/studio";
import { CONFIG_MATRIX, PROFILES } from "@/testing/bot-config-matrix";
import { createStudioConfig, OpenNodeContext, type StudioConfig } from "../open/studio-config";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bot: {} as Record<string, unknown>, trusted: true };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [fixture.bot] }) }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: () => fixture.trusted }));
import { FoldersNode } from "./FoldersNode";

let host: HTMLDivElement, root: Root, config: StudioConfig, manages: boolean, writes: unknown[], refuse: string | null;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });
const draw = async () => {
  const view: StudioView = { version: "1", root: "company", places: [], links: [], unavailable: [], items: [], nodes: [{ id: "bot:led", kind: "bot", name: "Cotações", can: [{ op: "manage_bot", allowed: manages, ...(manages ? {} : { reason: "manages-bot" }) }] }] };
  await act(async () => root.render(h(OpenNodeContext.Provider, { value: { slot: null, side: undefined, config, bring: () => {} } }, h(FoldersNode, { bot: "bot:led", view, hold: () => () => {}, reload: () => {} }))));
  await settle();
};
const input = () => host.querySelector("input");
const type = (text: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), text); input()!.dispatchEvent(new Event("input", { bubbles: true })); });
const press = async (name: string) => { await act(async () => [...host.querySelectorAll("button")].find((one) => one.textContent === name)!.click()); await settle(); };

beforeEach(() => {
  setLocale("en");
  config = createStudioConfig(); manages = true; writes = []; refuse = null;
  fixture.trusted = true;
  fixture.bot = { id: "led", name: "Cotações", threadId: "t1", cwd: "/srv/cotacoes", tasks: [{ threadId: "t1" }] };
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path.startsWith("/api/bots?")) return reply({ bots: [fixture.bot] });
    if (init?.method !== "PATCH") return reply({});
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    writes.push(body);
    if (refuse) return reply({ error: refuse }, 400);
    fixture.bot = Object.fromEntries(Object.entries({ ...fixture.bot, ...body }).filter(([, value]) => value !== null));
    return reply({ bot: fixture.bot });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("changes the folder for who manages the bot, and undoes it", async () => {
  await draw();
  await type("/srv/novas");
  await press("Save");
  expect(writes).toEqual([{ cwd: "/srv/novas" }]);
  await press("Undo");
  await press("Use the private folder");
  expect(writes.slice(1)).toEqual([{ cwd: "/srv/cotacoes" }, { cwd: null }]);
});

it("keeps what was typed when the server refuses it, and when the node closes", async () => {
  refuse = "That folder does not exist";
  await draw();
  await type("/srv/errada");
  await press("Save");
  expect(host.querySelector("[role=alert]")!.textContent).toContain("That folder does not exist");
  await act(async () => root.render(null));
  await draw();
  expect(input()!.value).toBe("/srv/errada");
  expect(config.drafts.any()).toBe(true);
});

it("only shows it, and why, to who may not change it", async () => {
  manages = false;
  await draw();
  expect(input()).toBeNull();
  expect(host.textContent).toContain("/srv/cotacoes");
  expect(host.textContent).toContain("You don't manage this bot");
  manages = true; fixture.trusted = false;
  await draw();
  expect(input()).toBeNull();
  expect(host.textContent).toContain("You don't have permission for this");
});

it("says which other folder the conversation is pinned to", async () => {
  fixture.bot = { ...fixture.bot, tasks: [{ threadId: "t1", cwd: "/srv/antiga" }] };
  await draw();
  expect(host.textContent).toContain("pinned to /srv/antiga");
  fixture.bot = { ...fixture.bot, tasks: [{ threadId: "t1", cwd: "/data/task-workspaces/led/t1" }] };
  await draw();
  expect(host.textContent).not.toContain("pinned to");
});

it("lets each profile of the matrix change the folder, or not", async () => {
  const changes = CONFIG_MATRIX.find(({ id }) => id === "access.folder")!.changes!;
  for (const who of PROFILES) {
    // Who manages the bot is who the server says so to; bots.trust is what the matrix asks besides.
    manages = ["manager", "responsible"].includes(who);
    await act(async () => root.render(null));
    await draw();
    expect(input() !== null, `access.folder ${who}`).toBe(changes.includes(who));
  }
});
