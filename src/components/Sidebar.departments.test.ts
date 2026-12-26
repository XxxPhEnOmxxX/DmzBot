import { Children, isValidElement, type EffectCallback, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Action, AppState, Bot, Group, Task } from "@/state/store";

const fixture = vi.hoisted(() => ({
  values: [] as unknown[], index: 0, advanced: false, phone: false, admin: null as boolean | null,
  state: {} as AppState, dispatch: vi.fn(), storage: new Map<string, string>(),
  requests: [] as Array<{ path: string; method: string; body: unknown }>,
}));
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.values)) fixture.values[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
    return [fixture.values[index], (next: unknown) => {
      fixture.values[index] = typeof next === "function" ? (next as (value: unknown) => unknown)(fixture.values[index]) : next;
    }];
  },
  useRef: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.values)) fixture.values[index] = { current: initial };
    return fixture.values[index];
  },
  useCallback: (callback: unknown) => callback,
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useEffect: (_effect: EffectCallback) => {},
  useLayoutEffect: () => {},
}));
vi.mock("react-dom", () => ({ createPortal: (node: ReactNode) => node }));
vi.mock("./MenuMotion", () => ({
  useMenuMotion: (open: boolean) => ({ shown: open, closing: false, className: "", exitProps: {} }),
  useHeldMenuMotion: (value: unknown) => ({ shown: value !== null, value, closing: false, className: "", exitProps: {} }),
}));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => fixture.advanced }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: () => {} }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.admin }));
vi.mock("@/state/store-select", async (importOriginal) => (await import("@/testing/plain-store-select")).plainStoreSelect(await importOriginal()));
vi.mock("@/state/store-ref", async (importOriginal) => (await import("@/testing/plain-store-select")).plainStoreRef(await importOriginal()));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) };
});

import { initialState } from "@/state/store";
import { BOTS_SECTION_ID, CHANNELS_SECTION_ID, userSectionId } from "@/lib/sidebar-layout";
import { SIDEBAR_DENSITY_KEY } from "@/lib/sidebar-preferences";
import { PHONE_LAYOUT } from "@/lib/use-media-query";
import { BotContextMenu, BotListItem, Sidebar, TeamMenuItems } from "./Sidebar";
const drawSidebar = (Sidebar as unknown as { type: (props: import("react").ComponentProps<typeof Sidebar>) => import("react").ReactNode }).type;
import { NEW_FOLDER } from "./SidebarBotDrag";
import { folderMarker } from "@/lib/my-folders";
import { SidebarSectionHeader } from "./SidebarSectionHeader";
import { ConfirmDialog } from "./ConfirmDialog";

const WORK = userSectionId(folderMarker("Work"));
const NEW = userSectionId(NEW_FOLDER);
/** The heading of the folder being named. */
const NAMING = "\u0000new";
/** The folders last saved, as the server got them. */
const saved = () => (fixture.requests.filter((request) => request.path === "/api/me/folders").at(-1)?.body as { folders: unknown } | undefined)?.folders;
const work = (...bots: string[]) => ({ name: "Work", bots, rooms: [] });

const bot = (id: string, extra: Partial<Bot> = {}): Bot => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true,
  color: "green", unread: false, modelSelection: { instanceId: "fake", model: "m" }, messages: [], ...extra,
});
const room: Group = {
  id: "room", threadId: "room-thread", name: "Launch room", memberIds: ["atlas"], messages: [],
  defaultResponder: { kind: "mentions" }, bulletin: "", unread: false, createdAt: 1,
};

type Props = { children?: ReactNode; [key: string]: unknown };
type RowProps = Parameters<typeof BotListItem>[0];
type HeaderProps = Parameters<typeof SidebarSectionHeader>[0];
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    return [child, ...nodes(child.props.children)];
  });
}
function render() {
  fixture.index = 0;
  const root = drawSidebar({ open: false, onClose: () => {} }) as ReactElement<Props>;
  return [root, ...nodes(root.props.children)];
}
const rows = () => render().filter((node) => node.type === BotListItem).map((node) => node.props as unknown as RowProps);
const row = (id: string) => rows().find((props) => props.bot.id === id)!;
const listed = () => rows().map((props) => props.bot.id);
const sections = () => render().map((node) => node.props["data-sidebar-section-id"]).filter(Boolean);
const section = (id: string) => render().find((node) => node.props["data-sidebar-section-id"] === id)!.props as unknown as {
  onDragOver: (event: unknown) => void; onDrop: (event: unknown) => void; children: ReactNode;
};
const headers = () => render().filter((node) => node.type === SidebarSectionHeader).map((node) => node.props as unknown as HeaderProps);
const header = (name: string) => headers().find((props) => props.name === name)!;
const actions = () => fixture.dispatch.mock.calls.map(([action]) => action as Action);

function transfer() {
  const data = new Map<string, string>();
  return { types: [] as string[], effectAllowed: "", dropEffect: "", setData(type: string, value: string) { data.set(type, value); this.types.push(type); }, getData: (type: string) => data.get(type) ?? "" };
}
let carried = transfer();
/** The bot rows a section's drop zone finds under it, each 54px tall from `top`. */
let rowElements: Array<{ dataset: { sidebarBotRow: string }; getBoundingClientRect: () => { top: number; bottom: number; height: number } }> = [];
const laidOut = (...ids: string[]) => {
  rowElements = ids.map((id, index) => ({ dataset: { sidebarBotRow: id }, getBoundingClientRect: () => ({ top: 30 + index * 56, bottom: 84 + index * 56, height: 54 }) }));
};
/** A drag event `offset` pixels into a 54px row. */
const at = (offset = 27) => ({
  dataTransfer: carried, clientY: offset, currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 54 }), querySelectorAll: () => rowElements },
  preventDefault: vi.fn(), stopPropagation: vi.fn(),
});
function drag(id: string) {
  carried = transfer();
  row(id).botDrag!.row(id).onDragStart(at() as never);
}

/** The person's folders, without the request that saved them. */
async function myFoldersAre(...folders: Array<{ name: string; bots: string[]; rooms: string[] }>) {
  changeMyFolders(() => folders, () => {});
  await vi.waitFor(() => expect(fixture.requests).toHaveLength(1));
  fixture.requests = [];
}

beforeEach(async () => {
  fixture.values = [];
  fixture.advanced = false;
  fixture.phone = false;
  fixture.admin = true;
  fixture.storage = new Map();
  fixture.requests = [];
  rowElements = [];
  fixture.dispatch.mockClear();
  fixture.state = {
    ...initialState,
    bots: [bot("atlas"), bot("bea"), bot("cleo"), bot("dodo", { section: "Sales" }), bot("echo")],
    groups: [room],
    sections: ["Sales"],
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), {
    innerWidth: 1280, innerHeight: 800, setTimeout, clearTimeout,
    matchMedia: (query: string) => ({ matches: fixture.phone && query === PHONE_LAYOUT, addEventListener() {}, removeEventListener() {} }),
  }));
  vi.stubGlobal("document", { body: {}, querySelector: () => null });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  forgetMyFoldersForTests();
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    fixture.requests.push({ path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify({ sections: ["Clients"], botIds: [] }), { status: 200 });
  });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => fixture.storage.get(key) ?? null,
    setItem: (key: string, value: string) => { fixture.storage.set(key, value); },
    removeItem: (key: string) => { fixture.storage.delete(key); },
  });
  await myFoldersAre(work("dodo", "echo"));
});
afterEach(() => vi.unstubAllGlobals());

const { changeMyFolders, forgetMyFoldersForTests } = await import("@/lib/use-my-folders");

describe("Simple's sidebar before anyone drags", () => {
  it("looks as it did: the same sections and rows, nothing marked, each row ready to drag", () => {
    expect(sections()).toEqual([BOTS_SECTION_ID, CHANNELS_SECTION_ID, WORK]);
    expect(listed()).toEqual(["atlas", "bea", "cleo", "dodo", "echo"]);
    for (const props of rows()) {
      expect(props.botDrop).toBeNull();
      expect(props.botDragging).toBe(false);
      expect(props.botDrag!.row(props.bot.id).draggable).toBe(true);
    }
    expect(headers().every((props) => !props.dropInto && !props.naming)).toBe(true);
  });

  it("leaves rows still on a phone, where the menu moves them", () => {
    fixture.phone = true;
    expect(rows().every((props) => props.botDrag === undefined)).toBe(true);
  });

  it("keeps every row draggable in the icons-only rail, where the whole tile is the drag source", () => {
    // The rail (density "icons") collapses the sidebar to bot tiles. sections.interactive is false there, so the
    // arrange used to answer with no drag handles at all and the rail could not be reordered.
    fixture.storage.set(SIDEBAR_DENSITY_KEY, "avatars");
    const icons = rows();
    expect(icons.length).toBeGreaterThan(0);
    for (const props of icons) {
      expect(props.density).toBe("icons");
      expect(props.botDragging).toBe(false);
      expect(props.botDrag!.row(props.bot.id).draggable).toBe(true);
    }
  });

  it("leaves the rail alone on a phone, where the row menu moves bots", () => {
    fixture.storage.set(SIDEBAR_DENSITY_KEY, "avatars");
    fixture.phone = true;
    const icons = rows();
    expect(icons.length).toBeGreaterThan(0);
    for (const props of icons) expect(props.botDrag).toBeUndefined();
  });

  it("reorders inside the rail's own list, and nothing else: no folder is created or left unseen", () => {
    fixture.storage.set(SIDEBAR_DENSITY_KEY, "avatars");
    drag("cleo");
    row("atlas").botDrag!.row("atlas").onDrop(at(5) as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["cleo", "atlas", "bea"] }]);
    expect(sections()).not.toContain(NEW);
    fixture.dispatch.mockClear();

    drag("cleo");
    row("atlas").botDrag!.row("atlas").onDragOver(at() as never);
    expect(row("atlas").botDrop).toBe("after");
    row("atlas").botDrag!.row("atlas").onDrop(at() as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["atlas", "cleo", "bea"] }]);
    expect(sections()).not.toContain(NEW);
  });

  it("refuses in the rail a drop that would change folder, which the person cannot see there", () => {
    fixture.storage.set(SIDEBAR_DENSITY_KEY, "avatars");
    drag("dodo");
    expect(section(WORK).onDragOver).toBeInstanceOf(Function);
    const over = at();
    section(BOTS_SECTION_ID).onDragOver(over as never);
    expect(over.preventDefault).not.toHaveBeenCalled();
    section(BOTS_SECTION_ID).onDrop(over as never);
    expect(actions()).toEqual([]);
    expect(rows().every((props) => !props.botDragging)).toBe(true);
  });
});

describe("dragging a bot", () => {
  it("shows a line where it lands and saves the new order", () => {
    drag("cleo");
    expect(row("cleo").botDragging).toBe(true);
    row("atlas").botDrag!.row("atlas").onDragOver(at(5) as never);
    expect(row("atlas").botDrop).toBe("before");
    row("atlas").botDrag!.row("atlas").onDrop(at(5) as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["cleo", "atlas", "bea"] }]);
    expect(fixture.requests).toEqual([{ path: "/api/bots/order", method: "PUT", body: { botIds: ["cleo", "atlas", "bea"] } }]);
    expect(rows().every((props) => !props.botDrop && !props.botDragging)).toBe(true);
  });

  it("onto the middle of a bot puts both in a new folder of their own, named in place, and Enter keeps the name", async () => {
    drag("cleo");
    row("atlas").botDrag!.row("atlas").onDragOver(at() as never);
    expect(row("atlas").botDrop).toBe("group");
    row("atlas").botDrag!.row("atlas").onDrop(at() as never);
    expect(actions()).toEqual([]);
    expect(sections()).toEqual([BOTS_SECTION_ID, CHANNELS_SECTION_ID, WORK, NEW]);
    const naming = header(NAMING).naming!;
    expect(naming.value).toBe("New folder");
    expect(naming.label).toBe("New folder name");
    expect(listed()).toEqual(["bea", "dodo", "echo", "atlas", "cleo"]);
    naming.onCommit("  ");
    // A folder is the person's own: nothing of the bot changes.
    expect(actions()).toEqual([]);
    await vi.waitFor(() => expect(saved()).toEqual([work("dodo", "echo"), { name: "New folder", bots: ["atlas", "cleo"], rooms: [] }]));
    expect(sections()).not.toContain(NEW);
  });

  it("gives a new folder the first free name, and Escape puts the bots back", async () => {
    await myFoldersAre(work("dodo", "echo"), { name: "New folder", bots: [], rooms: [] });
    drag("cleo");
    row("bea").botDrag!.row("bea").onDrop(at() as never);
    expect(header(NAMING).naming!.value).toBe("New folder 2");
    drag("atlas");
    const over = at();
    section(NEW).onDragOver(over as never);
    expect(over.preventDefault).not.toHaveBeenCalled();
    expect(header(NAMING).dropInto).toBe(false);
    header(NAMING).naming!.onCancel();
    expect(listed()).toEqual(["atlas", "bea", "cleo", "dodo", "echo"]);
    expect(actions()).toEqual([]);
  });

  it("into a folder over its heading, or between its rows", async () => {
    drag("atlas");
    section(WORK).onDragOver(at() as never);
    expect(header("Work").dropInto).toBe(true);
    section(WORK).onDrop(at() as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["dodo", "echo", "atlas"] }]);
    await vi.waitFor(() => expect(saved()).toEqual([work("dodo", "echo", "atlas")]));
    fixture.dispatch.mockClear();
    drag("bea");
    row("echo").botDrag!.row("echo").onDragOver(at(26) as never);
    expect(row("echo").botDrop).toBe("before");
    row("echo").botDrag!.row("echo").onDrop(at(26) as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["atlas", "dodo", "bea", "echo"] }]);
    await vi.waitFor(() => expect(saved()).toEqual([work("dodo", "echo", "atlas", "bea")]));
  });

  it("between rows or under the last one, by the nearest row; over a folder's heading, into it", async () => {
    drag("atlas");
    laidOut("dodo", "echo");
    section(WORK).onDragOver(at(10) as never);
    expect(header("Work").dropInto).toBe(true);
    section(WORK).onDragOver(at(85) as never);
    expect([header("Work").dropInto, row("echo").botDrop]).toEqual([false, "before"]);
    section(WORK).onDragOver(at(400) as never);
    expect(row("echo").botDrop).toBe("after");
    section(WORK).onDrop(at(85) as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["dodo", "atlas", "echo"] }]);
    await vi.waitFor(() => expect(saved()).toEqual([work("dodo", "echo", "atlas")]));
    fixture.dispatch.mockClear();
    drag("cleo");
    laidOut("bea", "cleo");
    section(BOTS_SECTION_ID).onDragOver(at(60) as never);
    expect(row("bea").botDrop).toBe("after");
  });

  it("out of a folder to the end of the main list, or a place in it", async () => {
    drag("echo");
    section(BOTS_SECTION_ID).onDragOver(at() as never);
    expect(row("cleo").botDrop).toBe("after");
    section(BOTS_SECTION_ID).onDrop(at() as never);
    expect(actions().every((action) => action.type === "botsOrdered")).toBe(true);
    await vi.waitFor(() => expect(saved()).toEqual([work("dodo")]));
    fixture.dispatch.mockClear();
    drag("dodo");
    row("bea").botDrag!.row("bea").onDrop(at(50) as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["atlas", "bea", "dodo", "cleo", "echo"] }]);
    await vi.waitFor(() => expect(saved()).toEqual([work()]));
  });

  it("offers a place to drop it out when every bot is in a folder", async () => {
    await myFoldersAre(work("atlas", "bea", "cleo", "dodo", "echo"));
    expect(sections()).not.toContain(BOTS_SECTION_ID);
    drag("dodo");
    expect(sections()[0]).toBe(BOTS_SECTION_ID);
    section(BOTS_SECTION_ID).onDragOver(at() as never);
    expect(render().some((node) => node.props["data-bot-drop-slot"] !== undefined)).toBe(true);
    section(BOTS_SECTION_ID).onDrop(at() as never);
    await vi.waitFor(() => expect(saved()).toEqual([work("atlas", "bea", "cleo", "echo")]));
  });

  it("never drops on group chats, and hands a heading's drag to the section order", () => {
    drag("atlas");
    const event = at();
    section(CHANNELS_SECTION_ID).onDragOver(event as never);
    expect(event.preventDefault).not.toHaveBeenCalled();
    section(CHANNELS_SECTION_ID).onDrop(event as never);
    expect(actions()).toEqual([]);
    expect(rows().every((props) => !props.botDragging)).toBe(true);
  });

  it("moves with Alt+Up/Down within its list and says where it went", () => {
    row("bea").botDrag!.step("bea", 1);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["atlas", "cleo", "bea"] }]);
    const live = render().find((node) => node.props["aria-live"] === "polite")!;
    expect(live.props.children).toBe("bea moved to position 3 of 3");
    fixture.dispatch.mockClear();
    row("atlas").botDrag!.step("atlas", -1);
    expect(actions()).toEqual([]);
  });

  it("works the same in Advanced, where the bots' list has a heading", () => {
    fixture.advanced = true;
    drag("dodo");
    row("atlas").botDrag!.row("atlas").onDrop(at() as never);
    expect(header(NAMING).naming!.value).toBe("New folder");
  });
});

describe("bots that are working or waiting on the person", () => {
  const busy = (id: string, extra: Partial<Bot>) => {
    fixture.state = { ...fixture.state, bots: fixture.state.bots.map((item) => (item.id === id ? { ...item, ...extra } : item)) };
  };

  it("keep their place in their own list while they work or wait, and after", () => {
    busy("cleo", { busy: true });
    busy("bea", { activity: "waiting-on-you" });
    busy("echo", { busy: true });
    expect(listed()).toEqual(["atlas", "bea", "cleo", "dodo", "echo"]);
    busy("cleo", { busy: false });
    busy("bea", { activity: "idle" });
    busy("echo", { busy: false });
    expect(listed()).toEqual(["atlas", "bea", "cleo", "dodo", "echo"]);
  });

  it("keep their place for a working thread too", () => {
    busy("cleo", { tasks: [{ threadId: "c1", title: "Run", createdAt: 1, busy: true } as Task] });
    busy("bea", { waitingForTeammates: true });
    expect(listed()).toEqual(["atlas", "bea", "cleo", "dodo", "echo"]);
  });

  it("Alt+Up/Down and drops use the person's own order, a working bot in its place", () => {
    busy("cleo", { busy: true });
    row("atlas").botDrag!.step("atlas", 1);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["bea", "atlas", "cleo"] }]);
    fixture.dispatch.mockClear();
    // A drop on the list itself finds its row in the shown order (cleo first) and places it by the person's own order.
    drag("atlas");
    laidOut("cleo", "atlas", "bea");
    section(BOTS_SECTION_ID).onDrop(at(190) as never);
    expect(actions()).toEqual([{ type: "botsOrdered", botIds: ["bea", "atlas", "cleo"] }]);
  });
});

describe("who may drag a bot", () => {
  it("gives a member without bots.manage and no folders nothing to drag", async () => {
    await myFoldersAre();
    const drawnEarlier = row("atlas").botDrag!;
    fixture.admin = false;
    expect(rows().map((props) => props.botDrag)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    carried = transfer();
    drawnEarlier.row("atlas").onDragStart(at() as never);
    drawnEarlier.step("atlas", 1);
    expect(carried.types).toEqual([]);
    expect(actions()).toEqual([]);
  });

  it("lets a member file into their own folders, and reorder nothing", async () => {
    fixture.admin = false;
    drag("atlas");
    row("cleo").botDrag!.row("cleo").onDrop(at(50) as never);
    expect(actions()).toEqual([]);
    drag("atlas");
    section(WORK).onDrop(at() as never);
    expect(actions()).toEqual([]);
    await vi.waitFor(() => expect(saved()).toEqual([work("dodo", "echo", "atlas")]));
  });
});

describe("a folder's menu", () => {
  const button = () => ({ getBoundingClientRect: () => ({ right: 280, bottom: 300 }), focus: vi.fn(), isConnected: true }) as unknown as HTMLButtonElement;
  const menu = () => render().find((node) => node.type === TeamMenuItems)!.props as unknown as Parameters<typeof TeamMenuItems>[0];
  const openMenu = (name: string) => { header(name).onMenu!(button()); return menu(); };

  it("renames it in place, in Simple and in Advanced", async () => {
    openMenu("Work").onRename();
    const naming = header("Work").naming!;
    expect(naming.value).toBe("Work");
    naming.onCommit("Clients");
    await vi.waitFor(() => expect(saved()).toEqual([{ name: "Clients", bots: ["dodo", "echo"], rooms: [] }]));
    expect(actions()).toEqual([]);
    fixture.advanced = true;
    header("Clients").onContextMenu!({ preventDefault: () => {}, clientX: 10, clientY: 10, currentTarget: { querySelector: () => button() } } as never);
    menu().onRename();
    expect(header("Clients").naming!.value).toBe("Clients");
  });

  it("deletes it saying the bots stay", () => {
    openMenu("Work").onDelete();
    const dialog = render().find((node) => node.type === ConfirmDialog && node.props.open === true)!;
    expect(dialog.props.body).toBe("Your bots and rooms stay. Only your folder goes.");
  });

  it("offers Move up and Move down only on the phone layout", () => {
    const desk = openMenu("Work");
    expect([desk.onMoveUp, desk.onMoveDown]).toEqual([undefined, undefined]);
    fixture.phone = true;
    const phone = openMenu("Work");
    expect(phone.onMoveUp).toBeTypeOf("function");
    expect(phone.onMoveDown).toBeTypeOf("function");
  });
});

describe("a bot's menu in Simple", () => {
  type MenuProps = Parameters<typeof BotContextMenu>[0];
  const menuProps = (botId: string, extra: Partial<MenuProps> = {}): MenuProps => ({
    menu: { botId, x: 0, y: 0 }, onClose: vi.fn(), onArchive: vi.fn(), onDelete: vi.fn(), onMoveToSection: vi.fn(),
    onNewFolder: vi.fn(), onNewTaskFolder: vi.fn(), onNewSection: vi.fn(), ...extra,
  });
  const open = (props: MenuProps) => {
    fixture.index = 0;
    const tree = nodes(BotContextMenu(props));
    const move = tree.find((node) => node.props["data-bot-menu-move"] !== undefined)!;
    (move.props.onClick as (event: { detail: number }) => void)({ detail: 1 });
    fixture.index = 0;
    const flyout = nodes(BotContextMenu(props)).find((node) => node.props["data-bot-menu-flyout"] === "move")!;
    return nodes(flyout.props.children).filter((node) => node.props.role === "menuitem");
  };
  const label = (node: ReactElement<Props>) => nodes(node.props.children).length
    ? Children.toArray(node.props.children).filter((part) => typeof part === "string").join("") : String(node.props.children);

  it("moves it to a folder, a new one or out of one, and names no department", async () => {
    await myFoldersAre(work("dodo"), { name: "Later", bots: [], rooms: [] });
    const props = menuProps("dodo");
    const items = open(props);
    expect(items.map(label)).toEqual(["Work", "Later", "New folder…", "Remove from folder"]);
    expect(items[0]!.props.disabled).toBe(true);
    (items[1]!.props.onClick as () => void)();
    await vi.waitFor(() => expect(saved()).toEqual([work(), { name: "Later", bots: ["dodo"], rooms: [] }]));
    expect(actions()).toEqual([]);
    (items[2]!.props.onClick as () => void)();
    expect(props.onNewSection).toHaveBeenCalledWith("dodo");
  });

  it("offers only New folder… to who has none yet", async () => {
    await myFoldersAre();
    expect(open(menuProps("dodo")).map(label)).toEqual(["New folder…"]);
  });
});

describe("deleting a Chief of Staff", () => {
  type MenuProps = Parameters<typeof BotContextMenu>[0];
  const askToDelete = (target: Bot) => (render().find((node) => node.type === BotContextMenu)!.props as unknown as MenuProps).onDelete(target);
  const openDialog = () => render().find((node) => node.type === ConfirmDialog && node.props.open === true);

  it("offers Archive first, which keeps its chats, and archives it as an ordinary bot", async () => {
    const chief = bot("atlas", { chiefOfStaff: true });
    fixture.state = { ...fixture.state, bots: [chief, bot("bea")] };
    askToDelete(chief);
    const dialog = openDialog()!;
    expect(dialog.props.body).toContain("Archive it instead to keep every conversation");
    const alternative = dialog.props.alternative as { label: string; onClick: () => void };
    expect(alternative.label).toBe("Archive instead");
    alternative.onClick();
    await vi.waitFor(() => expect(fixture.requests).toContainEqual({ path: "/api/bots/atlas", method: "PATCH", body: { hidden: true, chiefOfStaff: false } }));
    expect(openDialog()).toBeUndefined();
  });

  it("offers nothing else for any other bot, or for the last bot there is", () => {
    askToDelete(bot("bea"));
    expect(openDialog()!.props.alternative).toBeUndefined();
    const chief = bot("atlas", { chiefOfStaff: true });
    fixture.values = [];
    fixture.state = { ...fixture.state, bots: [chief] };
    askToDelete(chief);
    expect(openDialog()!.props.alternative).toBeUndefined();
  });
});
