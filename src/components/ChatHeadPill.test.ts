import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { ChatHeadPill } from "./ChatHeadPill";

const bot = (threadId: string, title = "New thread"): Bot => ({
  id: "rooms", threadId, mainThreadId: "main", name: "Rooms", title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "claude", model: "test" }, messages: [],
  tasks: [{ threadId: "main", title: "Shared chat", createdAt: 1 }, { threadId: "own", title, createdAt: 2 }],
} as unknown as Bot);
const pill = (of: Bot, memoryAlert?: string, settingsOpen = false) => renderToStaticMarkup(createElement(StoreContext.Provider,
  { value: { state: { ...initialState, settingsOpen } as AppState, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn() } as never },
  createElement(ChatHeadPill, { bot: of, state: "idle", onToggle: vi.fn(), memoryAlert })));

it("says nothing extra in the main chat, and another conversation keeps its own name", () => {
  expect(pill(bot("main"))).not.toContain("Shared chat");
  expect(pill(bot("own"))).toContain("Untitled chat");
  expect(pill(bot("own", "Quarter numbers"))).toContain("Quarter numbers");
});

it("puts a red exclamation by the name when memory is past its limit", () => {
  const alert = "60 lines are not being loaded";
  const markup = pill(bot("main"), alert);
  expect(markup).toContain("data-memory-limit");
  expect(markup).toContain("text-danger");
  expect(markup).toContain(alert);
  expect(pill(bot("main"))).not.toContain("data-memory-limit");
});

it("keeps the chevron hidden until the pill is hovered or focused", () => {
  const chevron = pill(bot("main")).match(/<span[^>]*data-chathead-chevron[^>]*>/)![0];
  const classes = chevron.match(/class="([^"]*)"/)![1]!.split(" ");
  expect(classes).toEqual(expect.arrayContaining(["w-0", "opacity-0", "group-hover:opacity-100", "group-focus-visible:opacity-100"]));
});

it("fades out and leaves the tab order while the bot panel is open, and comes back when it closes", () => {
  const slot = (html: string) => html.match(/<div[^>]*data-chathead-pill-slot[^>]*>/)![0];
  const open = slot(pill(bot("main"), undefined, true));
  expect(open).toContain('data-chathead-pill-slot="covered"');
  expect(open).toContain('inert=""');
  expect(open.match(/class="([^"]*)"/)![1]!.split(" ")).toEqual(expect.arrayContaining(["opacity-0", "pointer-events-none", "motion-reduce:transition-none"]));
  const shut = slot(pill(bot("main")));
  expect(shut).toContain('data-chathead-pill-slot="shown"');
  expect(shut).not.toContain("inert");
  expect(shut).not.toContain("opacity-0");
});

it("says of the bot's name nothing about a panel that opens here: it goes to the map", () => {
  const button = pill(bot("main")).match(/<button[^>]*data-chathead-pill[^>]*>/)![0];
  expect(button).not.toContain("aria-expanded=");
  expect(button).not.toContain("aria-controls=");
});

it("dots another conversation that needs a look, and says how many", () => {
  const busy = { ...bot("main"), tasks: [{ threadId: "main", title: "Shared chat", createdAt: 1 }, { threadId: "own", title: "Older notes", createdAt: 0, unread: true }] } as Bot;
  expect(pill(busy)).toMatch(/<span[^>]*data-chathead-elsewhere[^>]*aria-label="Other activity \(1\)"/);
  expect(pill(bot("main"))).not.toContain("data-chathead-elsewhere");
});
