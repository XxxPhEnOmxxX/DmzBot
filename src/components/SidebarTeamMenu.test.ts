// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ state: { bots: [] as unknown[], groups: [] as unknown[] }, dispatch: vi.fn(), api: vi.fn(), admin: null as boolean | null }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  api: fixture.api,
}));

vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.admin }));

vi.mock("@/lib/use-my-folders", () => ({ useMyFolders: () => [{ name: "Today", bots: ["ada"], rooms: ["standup"] }] }));

const { folderMarker } = await import("@/lib/my-folders");
const { TeamMenuItems } = await import("./SidebarTeamMenu");

let root: Root;
let host: HTMLElement;
const onRead = vi.fn();
const noop = () => {};
const render = () => flushSync(() => root.render(createElement(TeamMenuItems, { name: folderMarker("Today"), onRead, onRename: noop, onDelete: noop })));
const markRead = () => host.querySelector<HTMLButtonElement>("[data-team-mark-read]");
const settle = () => new Promise((done) => setTimeout(done, 0));
const opsBot = (id: string, unread: boolean) => ({ id, threadId: `${id}-main`, section: "Ops", unread, tasks: [{ threadId: `${id}-main`, title: "Main", createdAt: 0, unread }] });

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.api.mockReset();
  fixture.admin = null;
  onRead.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("a personal folder's Mark all as read", () => {
  it("is offered only while something in the folder is unread", () => {
    fixture.state = { bots: [opsBot("ada", false), opsBot("bo", true)], groups: [{ id: "standup", unread: false, section: "Ops" }] };
    render();
    expect(markRead()).toBeNull();
    fixture.state = { bots: [opsBot("ada", true)], groups: [] };
    render();
    expect(markRead()?.textContent).toBe("Mark all as read");
  });

  it("reads what the person filed there, whatever department it came from, and closes the menu", async () => {
    fixture.state = { bots: [opsBot("ada", true), opsBot("bo", true)], groups: [{ id: "standup", unread: true, section: "Ops" }, { id: "other", unread: true, section: "Ops" }] };
    fixture.api.mockImplementation(async (path: string) => path.startsWith("/api/groups/") ? { group: { id: "standup", unread: false } } : { bot: { id: "ada" } });
    render();
    flushSync(() => markRead()!.click());
    await settle();
    expect(fixture.api.mock.calls.map(([path]) => path)).toEqual(["/api/bots/ada/read", "/api/groups/standup/read"]);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "botPatched", bot: { id: "ada" } });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "groupPatched", group: { id: "standup", unread: false } });
    expect(onRead).toHaveBeenCalled();
  });

  it("says so when a read fails, and keeps the menu open", async () => {
    fixture.state = { bots: [opsBot("ada", true)], groups: [] };
    fixture.api.mockRejectedValue(new Error("offline"));
    render();
    flushSync(() => markRead()!.click());
    await settle();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "error", message: expect.stringContaining("offline") });
    expect(onRead).not.toHaveBeenCalled();
  });
});
