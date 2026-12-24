// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TraceList } from "../../shared/usage-trace";

let list: TraceList;
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return {
    ...actual, useStore: () => ({ state: actual.initialState, dispatch: vi.fn() }),
    api: vi.fn(async (path: string) => path.startsWith("/api/usage/traces") ? list : new Promise(() => {})),
  };
});
vi.mock("@/state/store-select", async (original) => {
  const { initialState } = await import("@/state/store");
  return { ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: typeof initialState) => unknown) => pick(initialState) };
});
const { UsageSection } = await import("./UsageSection");
const { SettingsLook } = await import("./SettingsPrimitives");
const { setLocale } = await import("@/lib/i18n");

const totals = { durationMs: 0, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 0, errors: 0 };
const run = { ...totals, id: "r1", title: "Weekly report", source: "owner" as const, startedAt: 0, endedAt: 0, running: false, timed: true, usageStatus: "complete" as const, bots: [] };
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLocale("en"); vi.unstubAllGlobals(); });

async function shown(settings: boolean, over: Partial<TraceList>): Promise<string> {
  list = { from: "", to: "", totals, roots: [run], hidden: 0, ...over };
  await act(async () => { root.render(createElement(SettingsLook.Provider, { value: settings }, createElement(UsageSection))); });
  return host.textContent ?? "";
}

describe.each([["Settings", true], ["the page of its own", false]])("the runs list in %s", (_name, settings) => {
  it("says how many turns it leaves out", async () => {
    const text = await shown(settings, { hidden: 1_204 });
    expect(text).toContain("Weekly report");
    expect(text).toContain("1,204 turns aren't listed: they're in conversations you can't see or that were deleted.");
  });

  it("says it in the singular, and in Portuguese", async () => {
    expect(await shown(settings, { hidden: 1 })).toContain("1 turn isn't listed: it's in a conversation you can't see or that was deleted.");
    setLocale("pt-br");
    act(() => root.unmount());
    root = createRoot(host);
    expect(await shown(settings, { hidden: 2 })).toContain("2 sessões não aparecem na lista: são de conversas que você não pode ver ou que foram apagadas.");
  });

  it("does not call a period empty when all of it is hidden", async () => {
    const text = await shown(settings, { roots: [], hidden: 3 });
    expect(text.match(/3 turns aren't listed/g)).toHaveLength(1);
    expect(text).not.toContain("No runs in this period yet.");
  });

  it("says nothing when nothing is hidden", async () => {
    expect(await shown(settings, {})).not.toContain("listed");
  });
});
