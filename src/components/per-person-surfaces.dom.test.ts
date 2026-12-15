// @vitest-environment happy-dom
// Server mode (2026-12-13-04): what a team's Cloud showed about people comes on with them, what it had for sharing
// does not, and the screens that are not part of this change stay as they were.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { retryTeamPeople, setTeamPeople, type TeamPeople } from "@/state/team-people";

const identity = vi.hoisted(() => ({ state: { status: "local" } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));
const api = vi.hoisted(() => vi.fn(() => new Promise<unknown>(() => {})));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => false }));
vi.mock("@/lib/session", async (original) => ({ ...await original<typeof import("@/lib/session")>(), readSessionState: async () => ({ kind: "loopback" }) }));
// The full menu: the Simple one keeps the owner under More.
vi.mock("@/lib/interface-mode", async (original) => ({ ...await original<typeof import("@/lib/interface-mode")>(), useAdvancedMode: () => true }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }) }));

import { restrictedCopyRequest } from "@/lib/bot-duplicate";
import { AdminOnly } from "./AdminOnly";
import { AskToChat } from "./bot-access/AskToChat";
import { HeaderShare } from "./bot-access/HeaderShare";
import { EmptyChat } from "./ChatEmptyState";
import { useTeamInviteLink } from "./InvitePeople";
import { ResultsDestination } from "./routines/ResultsDestination";
import { BotContextMenu } from "./Sidebar";
import { SidebarPeople } from "./SidebarPeople";
import { OwnerPicker } from "./TeamOwner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADA_KEY = "p_AdaZyXwVuTsRqPoNmLkJiH", BIA_KEY = "p_BiaAbCdEfGhIjKlMnOpQrS";
const ADA = { key: ADA_KEY, email: "ada@acme.test", name: "Ada", role: "member" };
const BIA = { key: BIA_KEY, email: "bia@acme.test", name: "Bia", role: "member", you: true as const };
const people = (over: Partial<TeamPeople> = {}): TeamPeople => ({ people: [ADA, BIA], me: BIA, admin: false, needsYou: [], presence: true, perPerson: true, ...over });
const bot = (over: Partial<Bot> = {}): Bot => ({
  id: "scout", threadId: "scout-main", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "claude", model: "test" }, messages: [], yourAccess: "edit", ...over,
});

let root: Root | null = null;
/** What `child` puts on screen, portals included. */
function render(child: ReturnType<typeof createElement>, state: Partial<AppState> = {}): string {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, ...state } as AppState, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn() };
  act(() => root!.render(createElement(StoreContext.Provider, { value: value as never }, child)));
  return document.body.innerHTML;
}

beforeEach(() => {
  identity.state = { status: "server", me: { person: { id: "u1", email: BIA.email, name: "Bia" }, permissions: [] } };
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  setTeamPeople(null);
  api.mockClear();
});

describe("the bot menu in server mode", () => {
  const menu = (target: Bot) => render(createElement(BotContextMenu, {
    menu: { botId: target.id, x: 0, y: 0 }, onClose: vi.fn(), onArchive: vi.fn(), onDelete: vi.fn(),
    onMoveToSection: vi.fn(), onNewFolder: vi.fn(), onNewTaskFolder: vi.fn(), onRename: vi.fn(),
  }), { bots: [target, bot({ id: "other" })] });

  it("offers the owner change to the owner and to who manages bots, to nobody else", () => {
    setTeamPeople(people());
    expect(menu(bot({ reportsTo: BIA_KEY }))).toContain("Owner: Bia");
    expect(menu(bot({ reportsTo: ADA_KEY }))).not.toContain("Owner:");
    setTeamPeople(people({ admin: true }));
    expect(menu(bot({ reportsTo: ADA_KEY }))).toContain("Owner: Ada");
    setTeamPeople(null);
    expect(menu(bot({ reportsTo: BIA_KEY }))).not.toContain("Owner:");
  });

  it("keeps copying and deleting a bot as they were before the people loaded", () => {
    const owned = bot({ reportsTo: BIA_KEY });
    setTeamPeople(null);
    const before = menu(owned);
    setTeamPeople(people());
    const after = menu(owned);
    for (const label of [">Duplicate<", ">Delete<"]) expect(after.includes(label), label).toBe(before.includes(label));
  });
});

describe("the people in the sidebar, in server mode", () => {
  it("are faces with initials, the viewer's own opening the inbox of the bot their key owns", () => {
    setTeamPeople(people({ admin: true }));
    const inbox = bot({ chiefOfStaff: true, reportsTo: BIA_KEY, tasks: [{ threadId: "in", title: "Inbox", createdAt: 0, inbox: true, openAsks: 2 }] as Bot["tasks"] });
    const markup = render(createElement(SidebarPeople, { compact: false }), { bots: [inbox], config: {} as AppState["config"] });
    expect(markup).toContain('data-avatar="initials"');
    expect(markup).not.toContain("<img");
    expect(markup).toContain('data-inbox-waiting="2"');
    expect(markup, "inviting is a team's Cloud page").not.toContain("data-people-invite");
  });

  it("says they are loading, with no team in the config", () => {
    act(() => retryTeamPeople());
    expect(render(createElement(SidebarPeople, { compact: false }), { config: {} as AppState["config"] })).toContain('data-sidebar-people="loading"');
    identity.state = { status: "local" };
    expect(render(createElement(SidebarPeople, { compact: false }), { config: {} as AppState["config"] })).not.toContain("data-sidebar-people");
  });
});

describe("the owner picker in server mode", () => {
  it("marks the current owner and sends the chosen person's key", async () => {
    setTeamPeople(people({ admin: true }));
    render(createElement(OwnerPicker, { target: { botId: "scout", current: BIA_KEY.toLowerCase(), x: 0, y: 0 }, onClose: vi.fn() }));
    const rows = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    await act(async () => rows[0]!.click());
    expect(api).toHaveBeenCalledWith("/api/bots/scout/reports-to", { method: "PUT", body: JSON.stringify({ person: ADA_KEY }) });
  });
});

describe("what a team's Cloud had and server mode does not", () => {
  it("has no Share at the chat's head, which needs a team's name", () => {
    setTeamPeople(people({ admin: true }));
    expect(render(createElement(HeaderShare, { bot: bot({ reportsTo: BIA_KEY }) }), { config: {} as AppState["config"] })).toBe("<div></div>");
  });

  it("asks nobody for access to a bot", () => {
    setTeamPeople(people());
    expect(render(createElement(AskToChat, { bot: bot({ reportsTo: ADA_KEY }) }))).not.toContain("data-ask-to-chat");
  });

  it("copies a bot with its restrictions, as before the people loaded", () => {
    const source = { visibility: "admins" as const, toolScope: undefined, helperModel: undefined };
    setTeamPeople(people());
    expect(restrictedCopyRequest(source)).toMatchObject({ visibility: "admins" });
  });
});

describe("screens outside this change, with the people loaded", () => {
  const Invite = () => createElement("p", null, String(useTeamInviteLink()));
  const screens: Array<[string, ReturnType<typeof createElement>]> = [
    ["a locked page", createElement(AdminOnly, { children: createElement("b", null, "controls") })],
    ["the invite link", createElement(Invite)],
    ["where a routine posts", createElement(ResultsDestination, { bot: bot({ tasks: [] }), value: null, onChange: vi.fn() })],
  ];

  // React's generated ids differ from one mount to the next.
  const shown = (screen: ReturnType<typeof createElement>) => render(screen).replace(/(id|for|aria-describedby)="[^"]*"/g, "$1");

  it.each(screens)("%s is as it was before them", (_name, screen) => {
    const before = shown(screen);
    setTeamPeople(people({ admin: true }));
    expect(shown(screen)).toBe(before);
  });

  // The rest need a whole page to render: the ratchet is that they ask for a team's Cloud people alone.
  it.each([
    "AdminOnly", "InvitePeople", "SidebarProfileMenu", "SimpleHelperIntro", "TeamWelcome", "cloud-welcome/CloudWelcome",
    "routines/ResultsDestination", "TriggersPage", "automations/AutomationsCalendar", "settings/pages/StoragePage",
    "bot-settings/PermissionsSection", "ChatErrorBanner", "bot-access/AccessOverview", "bot-access/AskToChat", "NewBotDialog",
  ])("%s reads the team's Cloud people, never the server mode's", (name) => {
    const source = readFileSync(join(__dirname, `${name}.tsx`), "utf8");
    expect(source).toContain("useCloudTeamPeople()");
    expect(source).not.toContain("useTeamPeople()");
  });
});

it("moves owner options by arrow, Home and End keys without selecting them", () => {
  setTeamPeople(people());
  const onClose = vi.fn();
  render(createElement(OwnerPicker, { target: { botId: "scout", current: BIA_KEY, x: 10, y: 10 }, onClose }));
  const [ada, bia] = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
  ada!.focus();
  for (const [key, next] of [["ArrowDown", bia], ["ArrowUp", ada], ["End", bia], ["Home", ada]] as const) {
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
    expect(document.activeElement, key).toBe(next);
    expect(bia!.getAttribute("aria-checked")).toBe("true");
  }
  expect(api).not.toHaveBeenCalled();
  act(() => { ada!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(onClose).toHaveBeenCalledOnce();
});

it("keeps the whole owner picker on screen when it opens near the bottom", () => {
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(360);
  setTeamPeople(people());
  for (const [y, top] of [[window.innerHeight - 40, window.innerHeight - 360 - 8], [100, 100]] as const) {
    render(createElement(OwnerPicker, { target: { botId: "scout", current: BIA_KEY, x: 10, y }, onClose: vi.fn() }));
    expect(document.querySelector<HTMLElement>("[data-owner-picker]")!.style.top).toBe(`${top}px`);
  }
  height.mockRestore();
});

it("opens the owner picker on the current owner and gives the keyboard back to what opened it", () => {
  setTeamPeople(people());
  const Opens = () => {
    const [open, setOpen] = useState(false);
    return createElement("div", null, createElement("button", { id: "opener", onClick: () => setOpen(true) }),
      createElement(OwnerPicker, { target: open ? { botId: "scout", current: BIA_KEY, x: 10, y: 10 } : null, onClose: () => setOpen(false) }));
  };
  render(createElement(Opens));
  const opener = document.querySelector<HTMLButtonElement>("#opener")!;
  opener.focus();
  act(() => opener.click());
  expect(document.activeElement?.textContent).toContain("Bia");
  expect(document.activeElement?.getAttribute("aria-checked")).toBe("true");
  act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(document.querySelector("[data-owner-picker]")).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("keeps the keyboard on the chosen owner while the server answers, and sends the choice once", async () => {
  setTeamPeople(people());
  api.mockClear();
  render(createElement(OwnerPicker, { target: { botId: "scout", current: BIA_KEY, x: 10, y: 10 }, onClose: vi.fn() }));
  const ada = document.querySelector<HTMLButtonElement>('[role="menuitemradio"]')!;
  ada.focus();
  await act(async () => ada.click());
  await act(async () => ada.click());
  expect(api).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(ada);
  expect([ada.disabled, ada.getAttribute("aria-disabled")]).toEqual([false, "true"]);
});

describe("a bot this person has no conversation with", () => {
  it("asks for a first message only of whoever may write one", () => {
    expect(render(createElement(EmptyChat, { bot: bot({ yourAccess: "chat" }) }))).toContain("Send a message to start the conversation");
    expect(render(createElement(EmptyChat, { bot: bot({ yourAccess: "view" }) }))).not.toContain("Send a message");
    expect(render(createElement(EmptyChat, { bot: bot({ yourAccess: "view", description: "Counts chairs." }) }))).toContain("Counts chairs.");
  });
});
