// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ConfigStatus } from "@/state/config-status";

const fixture = vi.hoisted(() => ({
  calls: [] as Array<{ path: string; body: unknown }>,
  admin: true as boolean | null,
  config: { pausedByPerson: { bots: [] as string[] }, heldBots: [] as string[] } as Pick<ConfigStatus, "pausedByPerson" | "heldBots">,
}));
vi.mock("@/state/api", () => ({ api: async (path: string, init: { body: string }) => { fixture.calls.push({ path, body: JSON.parse(init.body) }); return { stopped: 2 }; } }));
vi.mock("@/state/store", () => ({ api: vi.fn(), useStore: () => ({ state: { config: fixture.config, bots: [], groups: [] }, dispatch: vi.fn() }) }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.admin }));
vi.mock("@/lib/use-my-folders", () => ({ useMyFolders: () => [] }));
import { TeamMenuItems } from "./SidebarTeamMenu";
import { RoutineList } from "./routines/RoutineList";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.calls = [];
  fixture.admin = true;
  fixture.config = { pausedByPerson: { bots: [] }, heldBots: [] };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const menu = (onRead = vi.fn()) => createElement(TeamMenuItems, { name: "Sales", onRead, onRename: vi.fn(), onDelete: vi.fn() });
it("offers no pause on a folder: a group is paused on the Groups page", async () => {
  await act(async () => root.render(menu()));
  expect(container.querySelector("[data-team-pause]")).toBeNull();
});

it("says on a routine that its bot is paused", async () => {
  const routine = { id: "r1", botId: "ada", name: "Morning report", enabled: true, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, prompt: "x" };
  await act(async () => root.render(createElement(RoutineList, { routines: [routine] as never, runs: [], bots: [{ id: "ada", name: "Ada" }] as never, heldBots: ["ada"],
    loading: false, error: false, onOpen: vi.fn(), onLogs: vi.fn(), onToggle: vi.fn() })));
  expect(container.querySelector("[data-routine-bot-held]")!.textContent).toBe("Its bot is paused, so this routine won’t run until the bot is resumed.");
});
