// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { LAST_CONVERSATION_KEY } from "@/lib/last-conversation";
import { homeFor, landing } from "./home";
import { openingConversation, openingView, placeBehind, readPlace, rememberPlace } from "./place";

const bot = (id: string, more: Partial<Bot> = {}) => ({ id, name: id, threadId: `${id}-1`, messages: [], ...more }) as unknown as Bot;
const STUDIO = { view: "studio" }, chat = (botId: string) => ({ view: "chat", botId });

beforeEach(() => sessionStorage.clear());

describe("where the app opens", () => {
  it("opens the Studio for who talks with several bots, or with none", () => {
    expect(homeFor([bot("payables"), bot("release")], "ana", null)).toEqual(STUDIO);
    expect(homeFor([], "ana", null)).toEqual(STUDIO);
  });

  it("opens the only bot the person talks with", () => {
    expect(homeFor([bot("payables")], "ana", null)).toEqual(chat("payables"));
  });

  it.each([["only seen", { yourAccess: "view" }], ["managed without reading", { settingsOnly: true }], ["hidden", { hidden: true }], ["hidden from the list", { defaultBot: {}, sidebarHidden: true }], ["the DmzBot of someone else", { defaultBot: { person: "rui" } }]] as [string, Partial<Bot>][])("does not count a bot %s", (_, more) => {
    expect(homeFor([bot("payables"), bot("other", more)], "ana", null)).toEqual(chat("payables"));
    expect(homeFor([bot("other", more)], "ana", null)).toEqual(STUDIO);
  });

  it("counts the person's own DmzBot, also before knowing who they are", () => {
    const own = bot("dmzbot", { defaultBot: { person: "ana" } });
    for (const viewer of ["ana", undefined]) {
      expect(homeFor([own], viewer, null)).toEqual(chat("dmzbot"));
      expect(homeFor([own, bot("payables")], viewer, null)).toEqual(STUDIO);
    }
  });

  it("goes back to what this tab had on the screen", () => {
    expect(homeFor([bot("payables")], "ana", { view: "studio" })).toEqual(STUDIO);
    expect(homeFor([bot("payables"), bot("release")], "ana", { view: "chat", botId: "release" })).toEqual(chat("release"));
    expect(homeFor([bot("payables"), bot("release")], "ana", { view: "chat", botId: "a-room" })).toEqual(chat("a-room"));
  });
});

describe("what a tab remembers", () => {
  it("keeps the map or the conversation, by id alone", () => {
    expect(readPlace()).toBeNull();
    rememberPlace({ activeView: "chat", selectedId: "payables" });
    expect(readPlace()).toEqual(chat("payables"));
    expect(Object.values({ ...sessionStorage }).join()).not.toContain("Contas");
    rememberPlace({ activeView: "studio", selectedId: "payables" });
    expect(readPlace()).toEqual(STUDIO);
  });

  it("on another page, keeps what was behind it", () => {
    rememberPlace({ activeView: "routines", behind: "studio", selectedId: "payables" });
    expect(readPlace()).toEqual(STUDIO);
    rememberPlace({ activeView: "routines", selectedId: "payables" });
    expect(readPlace()).toEqual(chat("payables"));
  });

  it.each(["{", "null", '{"view":"chat"}', '{"view":"other"}', '{"view":"chat","botId":3}'])("ignores %s", (kept) => {
    sessionStorage.setItem("dmz-studio-place", kept);
    expect(readPlace()).toBeNull();
  });

  it("opens the same where storage is blocked", () => {
    vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    rememberPlace({ activeView: "chat", selectedId: "payables" });
    expect(readPlace()).toBeNull();
    expect(openingView()).toBe("studio");
    vi.unstubAllGlobals();
  });

  it("starts on the map, or on the conversation this tab had", () => {
    expect(openingView()).toBe("studio");
    rememberPlace({ activeView: "chat", selectedId: "payables" });
    expect(openingView()).toBe("chat");
  });
});

it("asks first for this tab's conversation, else for the last one of the browser", () => {
  expect(openingConversation()).toBeUndefined();
  localStorage.setItem(LAST_CONVERSATION_KEY, "release");
  expect(openingConversation()).toBe("release");
  rememberPlace({ activeView: "chat", selectedId: "payables" });
  expect(openingConversation()).toBe("payables");
  localStorage.clear();
});

it("lands on a conversation only when it is the one that opened", () => {
  expect(landing(undefined, "payables")).toEqual({});
  expect(landing({ view: "chat", botId: "payables" }, "payables")).toEqual({ activeView: "chat" });
  expect(landing({ view: "chat", botId: "gone" }, "payables")).toEqual({ activeView: "studio" });
  expect(landing({ view: "studio" }, "payables")).toEqual({ activeView: "studio" });
});

it("knows what is behind a page", () => {
  expect(placeBehind({ activeView: "studio" })).toBe("studio");
  expect(placeBehind({ activeView: "chat", behind: "studio" })).toBe("chat");
  expect(placeBehind({ activeView: "team-files", behind: "studio" })).toBe("studio");
  expect(placeBehind({ activeView: "team-files" })).toBe("chat");
});
