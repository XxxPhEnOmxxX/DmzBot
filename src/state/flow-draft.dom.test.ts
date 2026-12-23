// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChannelDetail, ChannelView } from "../../shared/event-channel-view";

const server = vi.hoisted(() => ({ api: vi.fn<(path: string, init?: { method?: string; body?: string }) => Promise<unknown>>() }));
vi.mock("@/state/store", () => ({ api: server.api }));
const { addToDraft, useFlowDraft } = await import("./flow-draft");
const { clearDrafts, DRAFT_LIMIT, readDraft, saveDraft } = await import("@/lib/flow-draft-store");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const detail = (revision: number, more: ChannelDetail["flow"]["nodes"] = []): ChannelDetail => ({
  channel: { id: "ch_1", revision } as ChannelView, slots: {}, log: true, fileValues: [],
  flow: { format: 1, id: "orders", version: "1.0.0", name: "Orders", nodes: [{ id: "in", type: "source" }, { id: "gather", type: "wait", ms: 0 }, ...more], links: [["in", "gather"]] },
});
const refusal = (status: number, body: object) => Object.assign(new Error("refused"), { status, body });
let root: Root, draft: ReturnType<typeof useFlowDraft>, channel: ChannelDetail | null;
const Page = ({ person }: { person: string }) => { draft = useFlowDraft(person, channel && "ch_1", channel); return null; };
const show = (person = "p_ada") => act(async () => root.render(createElement(Page, { person, key: person })));
const reopen = async (person?: string) => { act(() => root.unmount()); root = createRoot(document.createElement("div")); await show(person); };
const ms = () => draft.content.flow.nodes.find(({ id }) => id === "gather")?.ms;
const sent = () => server.api.mock.calls.filter(([path, init]) => init?.method !== undefined && !path.endsWith("/check")).map(([path, init]) => [path, JSON.parse(init!.body!) as unknown]);

beforeEach(async () => {
  localStorage.clear();
  channel = detail(3);
  server.api.mockReset().mockImplementation(async (path) => (path.endsWith("/check") ? { problems: [], confirm: null } : path === "/api/event-channels/ch_1" ? { channel: { id: "ch_1", revision: 4 } } : {}));
  root = createRoot(document.createElement("div"));
  await show();
});
afterEach(() => act(() => root.unmount()));

describe("a draft", () => {
  it("shows a change at once and sends nothing that saves it", async () => {
    await act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
    expect(ms()).toBe(4000);
    expect(draft.changes).toBe(1);
    expect(sent()).toEqual([]);
  });
  it("undoes a gesture whole, and typing in one option as one", async () => {
    await act(async () => draft.edit({ add: { id: "call", type: "wake" } }, { link: ["gather", "call"] }));
    await act(async () => draft.edit({ set: "gather", options: { ms: 1 } }));
    await act(async () => draft.edit({ set: "gather", options: { ms: 12 } }));
    expect(draft.changes).toBe(2);
    await act(async () => draft.undo());
    expect(ms()).toBe(0);
    await act(async () => draft.undo());
    expect(draft.content.flow.nodes).toHaveLength(2);
  });
  it("is still there after the page is closed, for that person alone", async () => {
    await act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
    await reopen("p_bia");
    expect(ms()).toBe(0);
    await reopen("p_ada");
    expect(ms()).toBe(4000);
    await act(async () => draft.discard());
    expect(ms()).toBe(0);
    expect(localStorage).toHaveLength(0);
  });
});

describe("saving", () => {
  let outcome: unknown;
  const save = (confirmed?: boolean) => act(async () => { outcome = await draft.save(confirmed); });
  const change = () => act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
  it("sends the edits and the revision they were made on, and forgets the draft", async () => {
    await change();
    await save();
    expect(sent()).toEqual([["/api/event-channels/ch_1", { revision: 3, edits: [{ set: "gather", options: { ms: 4000 } }] }]]);
    expect(outcome).toMatchObject({ is: "saved", channel: { id: "ch_1", revision: 4 } });
    expect(localStorage).toHaveLength(0);
  });
  it("creates a channel that is not there yet", async () => {
    channel = null;
    await reopen();
    server.api.mockResolvedValue({ channel: { id: "ch_9", revision: 1 } });
    await act(async () => draft.edit({ add: { id: "in", type: "source" } }));
    await save();
    expect(outcome).toMatchObject({ is: "saved", channel: { id: "ch_9" } });
    expect(sent().at(-1)).toEqual(["/api/event-channels", { edits: [{ add: { id: "in", type: "source" } }] }]);
  });
  it("takes nothing back while it is on its way, since it would be saved all the same", async () => {
    let answer!: (body: unknown) => void, saving!: Promise<unknown>;
    await change();
    server.api.mockImplementation((path) => (path.endsWith("/check") ? Promise.resolve({ problems: [], confirm: null }) : new Promise((done) => { answer = done; })));
    await act(async () => { saving = draft.save(); });
    await act(async () => draft.undo());
    expect(ms()).toBe(4000);
    await act(async () => { answer({ channel: { id: "ch_1", revision: 4 } }); await saving; });
    expect([ms(), draft.changes]).toEqual([4000, 0]);
  });
  it("gives the channel just made what was changed while it was being made", async () => {
    channel = null;
    await reopen();
    let answer!: (body: unknown) => void, saving!: Promise<unknown>;
    server.api.mockImplementation((path) => (path.endsWith("/check") ? Promise.resolve({ problems: [], confirm: null }) : new Promise((done) => { answer = done; })));
    await act(async () => draft.edit({ channel: { name: "Orders" } }));
    await act(async () => { saving = draft.save(); });
    await act(async () => draft.edit({ channel: { log: false } }));
    await act(async () => { answer({ channel: { id: "ch_9", revision: 1 } }); await saving; });
    expect([readDraft("p_ada", null), readDraft("p_ada", "ch_9")]).toEqual([[], [[{ channel: { log: false } }]]]);
  });
  it("asks for a yes when the server does, and only then sends it", async () => {
    await change();
    const confirm = { title: { key: "a" }, says: [], asks: [] };
    server.api.mockImplementation(async (path, init) => {
      if (init?.method === "PUT" && !init.body!.includes("confirmed")) throw refusal(409, { confirm });
      return path.endsWith("/check") ? { problems: [], confirm: null } : { channel: { id: "ch_1", revision: 4 } };
    });
    await save();
    expect(outcome).toEqual({ is: "confirm", confirmation: confirm });
    expect(draft.changes).toBe(1);
    await save(true);
    expect(sent().at(-1)![1]).toMatchObject({ confirmed: true });
    expect(outcome).toMatchObject({ is: "saved" });
  });
  it("says what a channel in use would lack, and keeps the draft", async () => {
    const lacks = [{ code: "slot-empty", slot: "south-team" }];
    server.api.mockImplementation(async (_path, init) => { if (init?.method === "PUT") throw refusal(409, { lacks }); return { problems: [], confirm: null }; });
    await change();
    await save();
    expect(outcome).toEqual({ is: "lacks", lacks });
    expect(draft.changes).toBe(1);
  });
  it("puts the changes on the newer channel, says which do not fit, and does not save by itself", async () => {
    await act(async () => draft.edit({ set: "extra", options: { ms: 1 } }));
    await change();
    const newer = detail(5, [{ id: "note", type: "state" }]);
    server.api.mockImplementation(async (path, init) => {
      if (init?.method === "PUT") throw refusal(409, { revision: 5 });
      return path.endsWith("/check") ? { problems: [], confirm: null } : newer;
    });
    await save();
    expect(outcome).toEqual({ is: "moved" });
    expect(draft.content.flow.nodes.map(({ id }) => id)).toEqual(["in", "gather", "note"]);
    expect(ms()).toBe(4000);
    expect(draft.refused).toMatchObject([{ why: "no-node", node: "extra" }]);
    expect(sent()).toHaveLength(1);
    server.api.mockImplementation(async (path) => (path.endsWith("/check") ? { problems: [], confirm: null } : { channel: { id: "ch_1", revision: 6 } }));
    await save();
    expect(sent().at(-1)![1]).toEqual({ revision: 5, edits: [{ set: "gather", options: { ms: 4000 } }] });
  });
  it("keeps the draft when the server refuses or cannot be reached", async () => {
    await change();
    server.api.mockRejectedValue(refusal(400, { problems: [{ code: "dead-end", node: "gather", message: "x" }] }));
    await save();
    expect(draft.problems).toMatchObject([{ code: "dead-end", node: "gather" }]);
    server.api.mockRejectedValue(new Error("offline"));
    await save();
    expect(outcome).toEqual({ is: "failed", error: "offline" });
    expect(ms()).toBe(4000);
  });
});

it("saves on a yes only the revision its card was about", async () => {
  let refuse!: (cause: unknown) => void, asking!: Promise<unknown>, outcome: unknown;
  const confirm = { title: { key: "a" }, says: [], asks: [] };
  server.api.mockImplementation((path, init) => {
    if (path.endsWith("/query")) return new Promise((_done, no) => { refuse = no; });
    if (init?.method === "PUT") return init.body!.includes("confirmed") ? Promise.resolve({ channel: { id: "ch_1", revision: 5 } }) : Promise.reject(refusal(409, { confirm }));
    return Promise.resolve(path.endsWith("/check") ? { problems: [], confirm: null } : detail(4));
  });
  await act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
  await act(async () => { asking = draft.query!(); await draft.save(); });
  await act(async () => { refuse(refusal(409, { revision: 4 })); await asking; });
  await act(async () => { outcome = await draft.save(true); });
  expect(outcome).toEqual({ is: "moved" });
  expect(sent().filter(([, body]) => (body as { confirmed?: boolean }).confirmed)).toEqual([]);
});

it("shows who may only look the channel as it is saved, and keeps their draft", async () => {
  await act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
  channel = { ...detail(3), channel: { id: "ch_1", revision: 3, canChange: false } as ChannelView };
  await reopen();
  expect([ms(), draft.changes]).toEqual([0, 0]);
  expect(readDraft("p_ada", "ch_1")).toHaveLength(1);
});

it("keeps no draft in the browser while it holds what looks like a secret, and says so", async () => {
  vi.useFakeTimers();
  try {
    let problems: object[] = [{ code: "secret", node: "in", message: "" }];
    server.api.mockImplementation(async () => ({ problems, confirm: null }));
    const typed = async (url: string) => { await act(async () => draft.edit({ set: "in", options: { url } })); await act(async () => { await vi.advanceTimersByTimeAsync(700); }); };
    await typed("https://u:hunter2@orders.test/");
    expect([JSON.stringify({ ...localStorage }).includes("hunter2"), draft.kept]).toEqual([false, false]);
    await act(async () => draft.edit({ set: "gather", options: { ms: 5 } }));
    expect(localStorage).toHaveLength(0);
    problems = [];
    await typed("https://orders.test/");
    expect([readDraft("p_ada", "ch_1").length, draft.kept]).toEqual([draft.changes, true]);
  } finally { vi.useRealTimers(); }
});

it("reads nothing out of a stored draft that is not one", () => {
  saveDraft("p_ada", "ch_1", addToDraft([], [{ remove: "in" }]));
  const [key] = Object.keys(localStorage);
  expect(readDraft("p_ada", "ch_1")).toEqual([[{ remove: "in" }]]);
  for (const bad of ["{", "7", "[[{\"evil\":1}]]", "[[{\"add\":null}]]", "[[{\"set\":\"in\"}]]"]) {
    localStorage.setItem(key!, bad);
    expect(readDraft("p_ada", "ch_1"), bad).toEqual([]);
  }
});

it("does not keep one over the limit, nor an old version of it, and says so", async () => {
  await act(async () => draft.edit({ set: "gather", options: { ms: 1 } }));
  expect(draft.kept).toBe(true);
  await act(async () => draft.edit({ set: "gather", options: { note: "a".repeat(DRAFT_LIMIT) } }));
  expect(draft.kept).toBe(false);
  expect(draft.content.flow.nodes[1]!.note).toHaveLength(DRAFT_LIMIT);
  expect(localStorage).toHaveLength(0);
});

it("clears every draft and nothing else", () => {
  localStorage.setItem("other", "1");
  saveDraft("p_ada", "ch_1", [[{ remove: "in" }]]);
  saveDraft("p_bia", null, [[{ remove: "in" }]]);
  clearDrafts();
  expect(Object.keys(localStorage)).toEqual(["other"]);
});

describe("testing", () => {
  const event = { body: '{"pineapple":1}', headers: { a: "b" } };
  it("asks only the server's test, which wakes nobody, with the unsaved edits, and keeps no event", async () => {
    server.api.mockImplementation(async (path) => (path.endsWith("/test") ? { problems: [], tested: [{ read: false }] } : { problems: [], confirm: null }));
    await act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
    let outcome: unknown;
    await act(async () => { outcome = await draft.test([event]); });
    expect(sent()).toEqual([["/api/event-channels/ch_1/test", { revision: 3, edits: [{ set: "gather", options: { ms: 4000 } }], requests: [event] }]]);
    expect(outcome).toEqual({ is: "tested", tested: [{ read: false }] });
    expect(JSON.stringify({ ...localStorage })).not.toContain("pineapple");
    expect(draft.changes).toBe(1);
  });
  it("tests a channel not created yet, without creating it", async () => {
    channel = null;
    await reopen();
    server.api.mockResolvedValue({ problems: [{ code: "source-count", message: "" }], tested: null });
    let outcome: unknown;
    await act(async () => { outcome = await draft.test([event]); });
    expect(sent()).toEqual([["/api/event-channels/test", { edits: [], requests: [event] }]]);
    expect(outcome).toEqual({ is: "problems", problems: [{ code: "source-count", message: "" }] });
  });
  it("takes the newer channel in when it changed, and tells what failed", async () => {
    server.api.mockImplementation(async (path) => { if (path.endsWith("/test")) throw refusal(409, { revision: 4 }); return path.endsWith("/check") ? { problems: [], confirm: null } : detail(4, [{ id: "new", type: "wake" }]); });
    let outcome: unknown;
    await act(async () => { outcome = await draft.test([event]); });
    expect(outcome).toEqual({ is: "moved" });
    expect(draft.content.flow.nodes).toHaveLength(3);
    server.api.mockRejectedValue(refusal(500, {}));
    await act(async () => { outcome = await draft.test([event]); });
    expect(outcome).toEqual({ is: "failed", error: "refused" });
  });
});

describe("asking the system", () => {
  let outcome: unknown;
  const ask = () => act(async () => { outcome = await draft.query!(); });
  const queried = { is: "wait", why: "busy" };
  it("sends what is on the screen, saves nothing and keeps nothing of what came", async () => {
    server.api.mockImplementation(async (path) => (path.endsWith("/query") ? { problems: [], queried } : { problems: [], confirm: null }));
    await act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
    const kept = JSON.stringify(localStorage);
    await ask();
    expect(sent()).toEqual([["/api/event-channels/ch_1/query", { revision: 3, edits: [{ set: "gather", options: { ms: 4000 } }] }]]);
    expect(outcome).toEqual({ is: "queried", queried });
    expect([draft.changes, JSON.stringify(localStorage)]).toEqual([1, kept]);
  });
  it("is not there for a channel not created yet", async () => {
    channel = null;
    await reopen();
    expect(draft.query).toBeUndefined();
  });
  it("tells a draft with problems, a newer channel and a server out of reach", async () => {
    server.api.mockImplementation(async () => ({ problems: [{ code: "no-source", message: "" }], queried: null }));
    await ask();
    expect(outcome).toMatchObject({ is: "problems", problems: [{ code: "no-source" }] });
    server.api.mockImplementation(async (path) => { if (path.endsWith("/query")) throw refusal(409, { revision: 4 }); return detail(4); });
    await ask();
    expect(outcome).toEqual({ is: "moved" });
    server.api.mockImplementation(async () => { throw new Error("offline"); });
    await ask();
    expect(outcome).toEqual({ is: "failed", error: "offline" });
  });
});

// Last in the file: a page that heard it keeps nothing more until it loads again.
it("stops keeping the draft when another tab signs out, and says so", async () => {
  await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: "dmz-channel-drafts-cleared", newValue: "1" })); });
  await act(async () => draft.edit({ set: "gather", options: { ms: 4000 } }));
  expect([draft.kept, ms(), localStorage.length]).toEqual([false, 4000, 0]);
});
