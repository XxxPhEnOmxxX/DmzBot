// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import type { LiveFrame } from "@/lib/live-events";

const live = vi.hoisted(() => ({ listeners: new Set<(frame: never) => void>() }));
vi.mock("@/lib/live-events", () => ({ listenLiveFrames: (listener: { onFrame: (frame: never) => void }) => { live.listeners.add(listener.onFrame); return () => live.listeners.delete(listener.onFrame); } }));
const { useChangeMarks } = await import("./use-change-marks");

const view = { nodes: [{ id: "bot:a", name: "Cobrança" }, { id: "bot:b", name: "Caixa" }] } as unknown as StudioView;
let marks: Record<string, object>, calls: [string, unknown][], refuses: Set<string>, seen: ReturnType<typeof useChangeMarks>, root: Root;
const Probe = () => { seen = useChangeMarks(view); return null; };
const settle = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const frame = async (one: object) => { await act(async () => { for (const each of live.listeners) each(one as LiveFrame as never); }); await settle(); };
const mark = (id: string, nodes: string[], undo: object | null = { change: `c-${id}` }) => { marks[id] = { id, nodes, undo }; return frame({ kind: "studio-mark", id }); };

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  marks = {}; calls = []; refuses = new Set();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input), json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (init?.method === "POST") {
      calls.push([url, JSON.parse(String(init.body))]);
      return [...refuses].some((part) => url.includes(part)) ? json(409, { error: "Changed since." }) : json(200, {});
    }
    const found = marks[url.split("/").pop()!];
    return found ? json(200, found) : json(404, { error: "gone" });
  }));
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(h(Probe)));
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

it("says what the bot changed, by name for one and by count for more", async () => {
  expect(seen.notice).toBeNull();
  await mark("1", ["bot:a"]);
  expect(seen.notice).toMatchObject({ text: "Your DmzBot changed Cobrança.", canUndo: true, canSee: "bot:a" });
  expect([...seen.nodes]).toEqual(["bot:a"]);
  await mark("2", ["bot:b"]);
  expect(seen.notice?.text).toBe("Your DmzBot made 2 changes.");
  expect([...seen.nodes].sort()).toEqual(["bot:a", "bot:b"]);
});

it("says nothing at all of a change the person sees no node of, nor counts it, nor offers to undo it", async () => {
  await frame({ kind: "studio-mark", id: "nowhere" });
  await mark("1", []);
  expect(seen.notice).toBeNull();
  await mark("2", ["bot:a"]);
  expect(seen.notice?.text).toBe("Your DmzBot changed Cobrança.");
  await act(async () => seen.undo());
  await settle();
  expect(calls).toEqual([["/api/studio/changes/c-2/undo", {}]]);
});

it("waits for the reading to have the node before it says its name", async () => {
  await mark("1", ["bot:new"]);
  expect(seen.notice).toBeNull();
});

it("takes back from the last to the first, by the card when the mark has one", async () => {
  await mark("1", ["bot:a"]);
  await mark("2", ["bot:b"], { change: "c-2", threadId: "t", requestId: "r" });
  await act(async () => seen.undo());
  await settle();
  expect(calls).toEqual([["/api/threads/t/undo", { requestId: "r" }], ["/api/studio/changes/c-1/undo", {}]]);
  expect(seen.notice).toMatchObject({ text: "Undone", canUndo: false });
  expect([...seen.nodes]).toEqual([]);
});

it("says which did not return and stays until closed", async () => {
  await mark("1", ["bot:a"]);
  await mark("2", ["bot:b"]);
  refuses.add("c-1");
  await act(async () => seen.undo());
  await settle();
  expect(seen.notice).toMatchObject({ text: "1 of 2 undone. Changed since.", stays: true, canUndo: false });
  expect([...seen.nodes]).toEqual(["bot:a"]);
  await act(async () => seen.dismiss());
  expect(seen.notice).toBeNull();
  expect([...seen.nodes]).toEqual([]);
});

it("drops a mark that was undone on its card", async () => {
  await mark("1", ["bot:a"]);
  await frame({ kind: "message.patch", threadId: "t", message: { card: { undone: true, requestId: "r", studioRequest: { change: "c-1" } } } });
  expect(seen.notice).toBeNull();
});

it("takes back a card's mark by its receipt alone, and drops only the one undone on its card", async () => {
  await mark("1", ["bot:a"], { threadId: "t", requestId: "r1" });
  await mark("2", ["bot:b"], { threadId: "t", requestId: "r2" });
  await frame({ kind: "message.patch", threadId: "t", message: { card: { undone: true, requestId: "r1" } } });
  expect([...seen.nodes]).toEqual(["bot:b"]);
  await act(async () => seen.undo());
  await settle();
  expect(calls).toEqual([["/api/threads/t/undo", { requestId: "r2" }]]);
});
