// @vitest-environment happy-dom
// The structure as the Studio keeps it: read when it opens and at each word that it changed, never losing what is shown.
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_ROOT, type StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import { useStudio } from "./use-studio";

const view = (version: string, name = "Oficinas Aurora"): StudioView => ({
  version, root: STUDIO_ROOT, nodes: [{ id: STUDIO_ROOT, kind: STUDIO_ROOT, name, can: [] }], places: [], items: [], links: [], unavailable: [],
});

interface Asked { path: string; held: string | null; signal: AbortSignal; answer(status: number, body?: unknown): Promise<void>; drop(): Promise<void> }
let branches: ReadonlySet<string> | undefined;
let asked: Asked[], shown: ReturnType<typeof useStudio>, draws: number, root: Root, hidden: boolean;

function Probe() {
  shown = useStudio(branches);
  draws += 1;
  return null;
}
const open = (child = createElement(Probe)) => act(async () => { root.render(child); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const changed = () => publishLiveFrame({ kind: "studio" });
const opened = async (first = view("v1")) => { await open(); await asked[0]!.answer(200, first); };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  asked = [];
  branches = new Set();
  draws = 0;
  hidden = false;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
  vi.stubGlobal("fetch", vi.fn((path: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
    asked.push({
      path, held: new Headers(init.headers).get("if-none-match"), signal: init.signal!,
      answer: (status, body) => act(async () => { resolve(new Response(body === undefined ? null : JSON.stringify(body), { status })); await vi.advanceTimersByTimeAsync(0); }),
      drop: () => act(async () => { reject(new TypeError("Failed to fetch")); await vi.advanceTimersByTimeAsync(0); }),
    });
  })));
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("reading the structure", () => {
  it("reads once when it opens, and is loading until the answer", async () => {
    await open();
    expect(asked.map(({ path, held }) => [path, held])).toEqual([["/api/studio?open=", null]]);
    expect(shown).toMatchObject({ view: null, status: "loading" });
    await asked[0]!.answer(200, view("v1"));
    expect(shown).toMatchObject({ view: view("v1"), status: "ready" });
    await wait(60_000);
    expect(asked).toHaveLength(1);
  });

  it("says what the server names by a code in the language in use, and again when that changes", async () => {
    const people = { ...view("v1"), nodes: [...view("v1").nodes, { id: "people:others", kind: "people", name: "Other people", can: [] }] };
    setLocale("en");
    await opened(people);
    expect(shown.view!.nodes[1]!.name).toBe("Other people");
    act(() => { setLocale("pt-BR"); });
    expect(shown.view!.nodes[1]!.name).toBe("Outras pessoas");
    act(() => { setLocale("en"); });
    expect(asked).toHaveLength(1);
  });

  it("says which one it holds, and a 304 keeps the same object without drawing again", async () => {
    await opened();
    const held = shown.view, before = draws;
    changed();
    await wait(50);
    expect(asked[1]!.held).toBe('"v1"');
    await asked[1]!.answer(304);
    expect(shown.view).toBe(held);
    expect(shown.status).toBe("ready");
    expect(draws).toBe(before);
  });

  it("keeps the same object when a proxy turns the 304 into the same reading", async () => {
    await opened();
    const held = shown.view;
    changed();
    await wait(50);
    await asked[1]!.answer(200, view("v1"));
    expect(shown.view).toBe(held);
  });

  it("makes one reading of three frames in 50 ms, and none of other frames", async () => {
    await opened();
    changed();
    await wait(20);
    changed();
    await wait(20);
    changed();
    await wait(60);
    expect(asked).toHaveLength(2);
    await asked[1]!.answer(200, view("v2", "Aurora"));
    expect(shown.view?.version).toBe("v2");
    publishLiveFrame({ kind: "org", version: 3 });
    await wait(1_000);
    expect(asked).toHaveLength(2);
  });

  it("reads once more after a reading that was under way when things changed", async () => {
    await open();
    changed();
    await wait(50);
    changed();
    await wait(50);
    expect(asked).toHaveLength(1);
    await asked[0]!.answer(200, view("v1"));
    expect(shown.view?.version).toBe("v1");
    expect(asked).toHaveLength(2);
    expect(asked[1]!.held).toBe('"v1"');
    await asked[1]!.answer(200, view("v2"));
    expect(shown.view?.version).toBe("v2");
    expect(asked).toHaveLength(2);
  });

  it("reads again when the stream came back without what was missed", async () => {
    await opened();
    publishMissedFrames();
    await wait(50);
    expect(asked).toHaveLength(2);
  });

  it("does not read behind a hidden page, and reads when it shows again", async () => {
    await opened();
    hidden = true;
    changed();
    await wait(5_000);
    expect(asked).toHaveLength(1);
    hidden = false;
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(asked).toHaveLength(2);
  });
});

describe("a reading that fails", () => {
  it("keeps the last good one and says it is stale, until one succeeds", async () => {
    await opened();
    const held = shown.view;
    changed();
    await wait(50);
    await asked[1]!.drop();
    expect(shown).toMatchObject({ status: "stale" });
    expect(shown.view).toBe(held);
    act(() => shown.reload());
    expect(shown.status).toBe("stale");
    await asked[2]!.answer(304);
    expect(shown.status).toBe("ready");
    expect(shown.view).toBe(held);
  });

  it("is failed with nothing to show, and trying again is loading", async () => {
    await open();
    await asked[0]!.answer(500, { error: "disk" });
    expect(shown).toMatchObject({ view: null, status: "failed" });
    await act(async () => shown.reload());
    expect(shown.status).toBe("loading");
    await asked[1]!.answer(200, view("v1"));
    expect(shown).toMatchObject({ view: view("v1"), status: "ready" });
  });

  it.each([["a page that is not the reading", {}], ["a node with no name", { ...view("v1"), nodes: [{ id: "bot:a", kind: "bot", can: [] }] }]])("is failed with %s", async (_what, body) => {
    await open();
    await asked[0]!.answer(200, body);
    expect(shown).toMatchObject({ view: null, status: "failed" });
  });

  it("is stale when what comes after a good one is outside the schema", async () => {
    await opened();
    changed();
    await wait(50);
    await asked[1]!.answer(200, { ...view("v2"), links: "none" });
    expect(shown).toMatchObject({ view: view("v1"), status: "stale" });
  });

  it("gives up on one that never answers", async () => {
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const late = new AbortController();
      setTimeout(() => late.abort(), ms);
      return late.signal;
    });
    await open();
    expect(asked[0]!.signal.aborted).toBe(false);
    await wait(30_000);
    expect(asked[0]!.signal.aborted).toBe(true);
  });
});

describe("asking again by hand", () => {
  it("does not wait for the one under way, whose late answer is dropped", async () => {
    await opened();
    changed();
    await wait(50);
    act(() => shown.reload());
    expect(asked).toHaveLength(3);
    expect(asked[1]!.signal.aborted).toBe(true);
    await asked[2]!.answer(200, view("v3"));
    await asked[1]!.answer(200, view("v2"));
    expect(shown).toMatchObject({ view: view("v3"), status: "ready" });
    changed();
    await wait(50);
    expect(asked[3]!.held).toBe('"v3"');
  });

  it("is not spoiled by the late failure of the one before", async () => {
    await opened();
    changed();
    await wait(50);
    act(() => shown.reload());
    await asked[1]!.drop();
    expect(shown.status).toBe("ready");
    await asked[2]!.answer(200, view("v3"));
    expect(shown).toMatchObject({ view: view("v3"), status: "ready" });
  });

  it("stands for the frames that were waiting", async () => {
    await opened();
    changed();
    act(() => shown.reload());
    await asked[1]!.answer(304);
    await wait(1_000);
    expect(asked).toHaveLength(2);
  });
});

describe("holding it during a gesture", () => {
  const next = async (at: number, status: number, body?: unknown) => {
    changed();
    await wait(50);
    await asked[at]!.answer(status, body);
  };

  it("lets a new reading in only when let go", async () => {
    await opened();
    const letGo = shown.hold();
    await next(1, 200, view("v2"));
    expect(shown).toMatchObject({ view: view("v1"), status: "ready" });
    act(letGo);
    expect(shown.view?.version).toBe("v2");
  });

  it("holds the newest of several, and asks by it", async () => {
    await opened();
    const letGo = shown.hold();
    await next(1, 200, view("v2"));
    await next(2, 200, view("v3"));
    expect(asked[2]!.held).toBe('"v2"');
    await next(3, 304);
    expect(shown.view?.version).toBe("v1");
    act(letGo);
    expect(shown.view?.version).toBe("v3");
  });

  it("keeps the same object when what changed went back", async () => {
    await opened();
    const held = shown.view, letGo = shown.hold();
    await next(1, 200, view("v2"));
    await next(2, 200, view("v1"));
    act(letGo);
    expect(shown.view).toBe(held);
  });

  it("waits for every one that holds, and letting go twice counts once", async () => {
    await opened();
    const first = shown.hold(), second = shown.hold();
    await next(1, 200, view("v2"));
    act(first);
    act(first);
    expect(shown.view?.version).toBe("v1");
    act(second);
    expect(shown.view?.version).toBe("v2");
  });

  it("still lets the first reading in, for there is nothing to hold", async () => {
    await open();
    shown.hold();
    await asked[0]!.answer(200, view("v1"));
    expect(shown).toMatchObject({ view: view("v1"), status: "ready" });
  });

  it("says a later one failed and still lets in the one that waits", async () => {
    await opened();
    const letGo = shown.hold();
    await next(1, 200, view("v2"));
    await next(2, 500, {});
    expect(shown).toMatchObject({ view: view("v1"), status: "stale" });
    act(letGo);
    expect(shown).toMatchObject({ view: view("v2"), status: "stale" });
  });
});

it("gives the same functions at every draw", async () => {
  await open();
  const { reload, hold } = shown;
  await asked[0]!.answer(200, view("v1"));
  expect([shown.reload, shown.hold]).toEqual([reload, hold]);
  expect(shown.reload).toBe(reload);
  expect(shown.hold).toBe(hold);
});

it("stops when it leaves the screen, and starts again with it", async () => {
  await open(createElement(StrictMode, null, createElement(Probe)));
  expect(asked[0]!.signal.aborted).toBe(true);
  await asked.at(-1)!.answer(200, view("v1"));
  expect(shown.status).toBe("ready");
  const before = asked.length;
  changed();
  await act(async () => root.render(null));
  changed();
  await wait(1_000);
  expect(asked).toHaveLength(before);
});

describe("the branches whose items come", () => {
  const look = async (...ids: string[]) => { branches = new Set(ids); await open(); };

  it("are in the first reading, which waits until they are known", async () => {
    branches = undefined;
    await open();
    changed();
    await wait(100);
    expect(asked).toHaveLength(0);
    await look("bot:b", "bot:a");
    expect(asked.map(({ path }) => path)).toEqual(["/api/studio?open=bot:a,bot:b"]);
  });

  it("are asked for when one opens, keeping what is shown, and not when one closes", async () => {
    await opened();
    await look("bot:a");
    expect(asked.map(({ path, held }) => [path, held])).toEqual([["/api/studio?open=", null], ["/api/studio?open=bot:a", '"v1"']]);
    expect(shown).toMatchObject({ view: view("v1"), status: "ready" });
    await asked[1]!.answer(200, view("v2"));
    expect(shown.view).toEqual(view("v2"));
    await look();
    expect(asked).toHaveLength(2);
    await look("bot:a");
    expect(asked, "they are still here").toHaveLength(2);
  });

  it("are read again at each change, the ones open by then", async () => {
    await opened();
    await look("bot:a");
    await asked[1]!.answer(200, view("v2"));
    changed();
    await wait(50);
    expect(asked[2]!.path).toBe("/api/studio?open=bot:a");
    await asked[2]!.answer(200, view("v3"));
    await look();
    changed();
    await wait(50);
    await asked[3]!.answer(200, view("v4"));
    await look("bot:a");
    expect(asked.slice(3).map(({ path }) => path), "they left with the last reading").toEqual(["/api/studio?open=", "/api/studio?open=bot:a"]);
  });

  it("take the place of a reading under way that lacks them", async () => {
    await opened();
    changed();
    await wait(50);
    await look("bot:a");
    expect(asked[1]!.signal.aborted).toBe(true);
    expect(asked[2]!.path).toBe("/api/studio?open=bot:a");
    await look();
    await look("bot:a");
    expect(asked).toHaveLength(3);
  });

  it("say the reading failed when they did not come, and come with another try", async () => {
    await opened();
    await look("bot:a");
    await asked[1]!.drop();
    expect(shown.status).toBe("stale");
    act(() => shown.reload());
    expect(asked[2]!.path).toBe("/api/studio?open=bot:a");
    await asked[2]!.answer(200, view("v2"));
    expect(shown).toMatchObject({ view: view("v2"), status: "ready" });
  });

  it("come with everything when they are too many for an address", async () => {
    branches = new Set(Array.from({ length: 201 }, (_, at) => `bot:${at}`));
    await open();
    expect(asked[0]!.path).toBe("/api/studio");
  });
});
