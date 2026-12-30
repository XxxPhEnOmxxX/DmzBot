import { describe, expect, it } from "vitest";
import { initialState, reducer, type AppState, type Bot } from "./store";

const bot = (id: string) => ({ id, name: id, threadId: `${id}-1`, messages: [], tasks: [] }) as unknown as Bot;
const at = (more: Partial<AppState> = {}): AppState => ({ ...initialState, bots: [bot("led"), bot("law")], selectedId: "led", activeView: "chat", ...more });

describe("asking for a bot's configuration (2026-12-27-87)", () => {
  it("keeps the conversation that is open, and asks for the bot in it when none is named", () => {
    const other = reducer(at(), { type: "configure", section: "voice", botId: "law" });
    expect(other).toMatchObject({ selectedId: "led", activeView: "chat", mapOver: true, configAsk: { section: "voice", botId: "law" }, settingsOpen: false });
    expect(reducer(at(), { type: "configure", section: "access", page: "apps" }).configAsk).toMatchObject({ botId: "led", section: "access", page: "apps" });
  });

  it("is a new ask each time, and gone once somebody took it", () => {
    const once = reducer(at(), { type: "configure", section: "voice" }), twice = reducer(once, { type: "configure", section: "voice" });
    expect(twice.configAsk).not.toBe(once.configAsk);
    expect(reducer(twice, { type: "configured", ask: once.configAsk! }).configAsk, "one that was replaced").toBe(twice.configAsk);
    expect(reducer(twice, { type: "configured", ask: twice.configAsk! })).toMatchObject({ configAsk: null, mapOver: true });
  });

  it("leaves what covers the map: a page, the app's settings and the tools", () => {
    for (const behind of ["studio", "chat"] as const) {
      expect(reducer(at({ activeView: "routines", behind, appSettingsOpen: true, pluginsOpen: true, shortcutsOpen: true }), { type: "configure", section: "model" }))
        .toMatchObject({ activeView: behind, appSettingsOpen: false, pluginsOpen: false, shortcutsOpen: false });
    }
  });

  it("gives the conversation its place back when one is opened, the same or another", () => {
    const over = reducer(at(), { type: "configure", section: "voice" });
    for (const action of [{ type: "select", id: "led" }, { type: "select", id: "law" }, { type: "showChat" }, { type: "showStudio" }] as const) expect(reducer(over, action).mapOver, JSON.stringify(action)).toBe(false);
  });

  it("asks nothing for a bot of another of the person's places, named or open: its configuration is there", () => {
    const here = at();
    expect(reducer(here, { type: "configure", section: "voice", botId: "cloud:led" })).toBe(here);
    const open = at({ bots: [bot("s0123abcd:led")], selectedId: "s0123abcd:led" });
    expect(reducer(open, { type: "configure", section: "overview" })).toBe(open);
  });
});
