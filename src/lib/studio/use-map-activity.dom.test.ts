// @vitest-environment happy-dom
// Who is handing work to whom, asked every three seconds and only with the map in sight.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_TEAM_MAP_SNAPSHOT, type TeamMapSnapshot } from "@/lib/team-map";
import { useMapActivity } from "./use-map-activity";

const running = (threadId: string): TeamMapSnapshot => ({ collaborations: [], queued: [], running: [{ sourceBotId: "revisora", targetBotId: "ensaios", threadId }] });

interface Asked { path: string; signal: AbortSignal; answer(status: number, body: unknown): Promise<void> }
let asked: Asked[], activity: TeamMapSnapshot, draws: number, root: Root, hidden: boolean;

function Probe({ shown }: { shown: boolean }) {
  activity = useMapActivity(shown);
  draws += 1;
  return null;
}
const show = (shown: boolean) => act(async () => { root.render(createElement(Probe, { shown })); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  asked = [];
  draws = 0;
  hidden = false;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
  vi.stubGlobal("fetch", vi.fn((path: string, init: RequestInit) => new Promise<Response>((resolve) => {
    asked.push({ path, signal: init.signal!, answer: (status, body) => act(async () => { resolve(new Response(JSON.stringify(body), { status })); await vi.advanceTimersByTimeAsync(0); }) });
  })));
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the activity on the map", () => {
  it("is never asked for with the map hidden", async () => {
    await show(false);
    await wait(30_000);
    expect(asked).toEqual([]);
    expect(activity).toBe(EMPTY_TEAM_MAP_SNAPSHOT);
  });

  it("is asked for when the map shows and every three seconds", async () => {
    await show(true);
    expect(asked.map((one) => one.path)).toEqual(["/api/team-map"]);
    await asked[0]!.answer(200, running("t1"));
    expect(activity).toEqual(running("t1"));
    await wait(2_999);
    expect(asked).toHaveLength(1);
    await wait(1);
    expect(asked).toHaveLength(2);
  });

  it("stops when the map hides, drops the answer on its way and asks at once when it shows again", async () => {
    await show(true);
    await asked[0]!.answer(200, running("t1"));
    await wait(3_000);
    await show(false);
    expect(asked[1]!.signal.aborted).toBe(true);
    await asked[1]!.answer(200, running("t2"));
    await wait(30_000);
    expect(asked).toHaveLength(2);
    expect(activity).toEqual(running("t1"));
    await show(true);
    expect(asked).toHaveLength(3);
  });

  it("is not asked for behind a hidden page, and is once when the page shows", async () => {
    await show(true);
    await asked[0]!.answer(200, running("t1"));
    hidden = true;
    await wait(30_000);
    expect(asked).toHaveLength(1);
    hidden = false;
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(asked).toHaveLength(2);
  });

  it("waits for a slow answer instead of asking on top of it", async () => {
    await show(true);
    await wait(10_000);
    expect(asked).toHaveLength(1);
    await asked[0]!.answer(200, running("t1"));
    await wait(3_000);
    expect(asked).toHaveLength(2);
  });

  it("does not draw again when nothing changed", async () => {
    await show(true);
    await asked[0]!.answer(200, running("t1"));
    const held = activity, before = draws;
    await wait(3_000);
    await asked[1]!.answer(200, running("t1"));
    expect(activity).toBe(held);
    expect(draws).toBe(before);
    await wait(3_000);
    await asked[2]!.answer(200, EMPTY_TEAM_MAP_SNAPSHOT);
    expect(activity).toEqual(EMPTY_TEAM_MAP_SNAPSHOT);
  });

  it.each([["fails", 500, { error: "disk" }], ["is something else", 200, {}]])("keeps the last one when an answer %s, and asks again", async (_what, status, body) => {
    await show(true);
    await asked[0]!.answer(200, running("t1"));
    await wait(3_000);
    await asked[1]!.answer(status, body);
    expect(activity).toEqual(running("t1"));
    await wait(3_000);
    await asked[2]!.answer(200, running("t3"));
    expect(activity).toEqual(running("t3"));
  });
});
