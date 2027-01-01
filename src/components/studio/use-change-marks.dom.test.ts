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
const mark = (id: string, nodes: string[], undo: object | null = { change: `c-${id}` }, more: object = { request: "turn-1" }) => { marks[id] = { id, nodes, undo, ...more }; return frame({ kind: "studio-mark", id }); };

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

it("says why the rest stays when one of the marks has nothing that takes it back", async () => {
  await mark("1", ["bot:a"], null);
  await mark("2", ["bot:b"]);
  await act(async () => seen.undo());
  await settle();
  expect(seen.notice).toMatchObject({ text: "1 of 2 undone. The rest can't be undone from here.", stays: true });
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

it("says one change in the history's own lines, without waiting for the name", async () => {
  await mark("1", ["bot:new"], undefined, { request: "turn-1", lines: ["Paused Caixa.", "Moved Caixa to Pay."] });
  expect(seen.notice?.text).toBe("Paused Caixa.\nMoved Caixa to Pay.");
});

it("gives the place of the notice and of the outlines to another request, and keeps together only what one asked for", async () => {
  await mark("1", ["bot:a"], undefined, { request: "turn-1", lines: ["Paused Cobrança."] });
  await mark("2", ["bot:b"], undefined, { request: "turn-2", lines: ["Paused Caixa."] });
  expect(seen.notice?.text).toBe("Paused Caixa.");
  expect([...seen.nodes]).toEqual(["bot:b"]);
  // One that says no request is one of its own.
  await mark("3", ["bot:a"], undefined, {});
  await mark("4", ["bot:b"], undefined, {});
  expect([...seen.nodes]).toEqual(["bot:b"]);
  expect(seen.notice?.text).toBe("Your DmzBot changed Caixa.");
});

it("keeps the newer request when the undo of the older one ends", async () => {
  let release!: () => void;
  const asked = fetch as unknown as ReturnType<typeof vi.fn>, plain = asked.getMockImplementation() as typeof fetch;
  asked.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") await new Promise<void>((go) => { release = go; });
    return plain(input, init);
  });
  await mark("1", ["bot:a"]);
  await act(async () => seen.undo());
  await mark("2", ["bot:b"], undefined, { request: "turn-2" });
  await act(async () => release());
  await settle();
  expect([...seen.nodes]).toEqual(["bot:b"]);
  expect(seen.notice).toMatchObject({ text: "Your DmzBot changed Caixa.", canUndo: true });
});

it("keeps a mark of the same request that arrives while the undo is on its way", async () => {
  let release!: () => void;
  const asked = fetch as unknown as ReturnType<typeof vi.fn>, plain = asked.getMockImplementation() as typeof fetch;
  asked.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") await new Promise<void>((go) => { release = go; });
    return plain(input, init);
  });
  await mark("1", ["bot:a"]);
  await act(async () => seen.undo());
  await mark("2", ["bot:b"]);
  await act(async () => release());
  await settle();
  expect([...seen.nodes]).toEqual(["bot:b"]);
  expect(seen.notice).toMatchObject({ text: "Your DmzBot changed Caixa.", canUndo: true });
});

it("keeps the answer of an older undo out of the one asked after another request took its place", async () => {
  const release: (() => void)[] = [];
  const asked = fetch as unknown as ReturnType<typeof vi.fn>, plain = asked.getMockImplementation() as typeof fetch;
  asked.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") await new Promise<void>((go) => { release.push(go); });
    return plain(input, init);
  });
  await mark("1", ["bot:a"]);
  await act(async () => seen.undo());
  await mark("2", ["bot:b"], undefined, { request: "turn-2" });
  await act(async () => seen.undo());
  await act(async () => release[0]!());
  await settle();
  expect([...seen.nodes]).toEqual(["bot:b"]);
  expect(seen.notice).toMatchObject({ sending: true });
  await act(async () => release[1]!());
  await settle();
  expect([...seen.nodes]).toEqual([]);
  expect(seen.notice?.text).toBe("Undone");
});

it("says nothing again of a notice told a second time, closed or not", async () => {
  await mark("1", ["bot:a"]);
  await frame({ kind: "studio-mark", id: "1" });
  expect(seen.notice?.text).toBe("Your DmzBot changed Cobrança.");
  await act(async () => seen.dismiss());
  await frame({ kind: "studio-mark", id: "1" });
  expect(seen.notice).toBeNull();
  expect([...seen.nodes]).toEqual([]);
});

it("takes one whose first reading failed when it is told again", async () => {
  await frame({ kind: "studio-mark", id: "late" });
  await mark("late", ["bot:a"]);
  expect(seen.notice?.text).toBe("Your DmzBot changed Cobrança.");
});
