// @vitest-environment happy-dom
// Server mode (2026-12-17-29): Delete is offered to the bot's owner without bots.manage, in both sidebar menus and in the
// bot's panel, and asks to confirm as always. Nobody else gains it, and a Team Cloud and local mode are as before.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setTeamPeople, type TeamPeople } from "@/state/team-people";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ advanced: false, manages: false, bots: [] as Bot[], onDelete: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    api: async () => ({}),
    useStore: () => ({ state: { ...original.initialState, bots: fixture.bots }, dispatch: vi.fn(), flushBotPatches: async () => {} }),
  };
});
vi.mock("@/lib/session", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/session")>(), readSessionState: async () => ({ kind: "session", id: "s", label: "", expiresAt: 0 }) }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, readAdvancedMode: () => fixture.advanced, setAdvancedMode: vi.fn() }));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => fixture.advanced }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.manages, useCanCustomizeNewBot: () => true }));
vi.mock("./Avatar", () => ({ BotAvatar: () => null, MascotAvatar: () => null }));

const { BotContextMenu } = await import("./SidebarBotMenu");
const { SettingsPage } = await import("./bot-panel/SettingsPage");
const { useBotSettingsDerived } = await import("./bot-settings/useBotSettingsDerived");

const bot = (owner: string, extra: Partial<Bot> = {}): Bot => ({
  id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", soul: "", createdBy: owner,
  notifications: true, color: "green", unread: false, messages: [], modelSelection: { instanceId: "claude", model: "claude-opus-5-5" }, ...extra,
});
const ana = { key: "p_ana", email: "ana@example.test", name: "Ana", role: "member" as const, you: true as const };
const server = { people: [ana], me: ana, admin: false, needsYou: [], perPerson: true } satisfies TeamPeople;

let host: HTMLDivElement;
let root: Root;
const deleteRow = (shown: Bot) => {
  fixture.bots = [shown];
  flushSync(() => root.render(createElement(BotContextMenu, {
    menu: { botId: shown.id, x: 0, y: 0 }, onClose: () => {}, onRename: () => {}, onDuplicate: () => {}, onArchive: () => {},
    onDelete: fixture.onDelete, onMoveToSection: () => {}, onNewTaskFolder: () => {},
  } as unknown as Parameters<typeof BotContextMenu>[0])));
  return [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Delete");
};

beforeEach(() => {
  fixture.manages = false;
  fixture.onDelete.mockReset();
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  document.body.innerHTML = "";
  setTeamPeople(null);
});

describe.each([["simple", false], ["advanced", true]])("Delete in a bot's %s menu", (_name, advanced) => {
  beforeEach(() => { fixture.advanced = advanced as boolean; });

  it("is offered to its owner in server mode, and asks for the bot to be deleted", () => {
    setTeamPeople(server);
    const row = deleteRow(bot("p_ana"));
    expect(row).toBeDefined();
    flushSync(() => row!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(fixture.onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: "scout" }));
  });

  it("is not offered to anyone else, on their own DmzBot, or where there is no server mode", () => {
    setTeamPeople(server);
    expect(deleteRow(bot("p_bia"))).toBeUndefined();
    expect(deleteRow(bot("p_ana", { defaultBot: { person: "p_ana" } as Bot["defaultBot"] }))).toBeUndefined();
    setTeamPeople(null);
    expect(deleteRow(bot("p_ana"))).toBeUndefined();
  });
});

describe("Delete in a bot's panel", () => {
  const row = (shown: Bot) => {
    fixture.bots = [shown];
    const Panel = () => createElement(SettingsPage, { bot: shown, derived: useBotSettingsDerived(shown) });
    flushSync(() => root.render(createElement(Panel)));
    return { delete: host.querySelector('[data-panel-row="delete"]'), archive: host.querySelector('[data-panel-row="archive"]') };
  };

  it("is offered to the owner alone, with no Archive, which stays for who manages bots", () => {
    setTeamPeople(server);
    expect(row(bot("p_ana")).delete).not.toBeNull();
    expect(row(bot("p_ana")).archive).toBeNull();
    expect(row(bot("p_bia")).delete).toBeNull();
  });
});

// ADR 0014: whoever answers for the bot's group is told so on the bot's own copy (yourManage).
describe.each([["simple", false], ["advanced", true]])("the responsible of a bot's group, %s", (_name, advanced) => {
  beforeEach(() => { fixture.advanced = advanced as boolean; });

  it("is offered Delete in its menu, and neither it nor the chief of staff without the mark", () => {
    setTeamPeople(server);
    expect(deleteRow(bot("p_bia", { yourManage: true }))).toBeDefined();
    expect(deleteRow(bot("p_bia"))).toBeUndefined();
  });

  it("is offered Archive and Delete in the bot's panel", () => {
    setTeamPeople(server);
    const shown = bot("p_bia", { yourManage: true });
    fixture.bots = [shown];
    function Panel() {
      return createElement(SettingsPage, { bot: shown, derived: useBotSettingsDerived(shown) });
    }
    flushSync(() => root.render(createElement(Panel)));
    expect(["archive", "delete"].filter((row) => host.querySelector(`[data-panel-row="${row}"]`))).toEqual(["archive", "delete"]);
  });
});
