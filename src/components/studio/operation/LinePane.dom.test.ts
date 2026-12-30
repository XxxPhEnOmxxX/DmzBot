// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { LineDetail, LineMessage, LineReplySent, LineView } from "../../../../shared/work-lines";
import { setLocale } from "@/lib/i18n";
import { ApiError } from "@/state/api";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
const { LinePane } = await import("./LinePane");

const view = (more: Partial<LineView> = {}): LineView => ({ id: "l", origin: "contact", label: null, name: "Carla", mine: false, sessions: 1, status: "waiting", blocked: null, paused: false, taken: null, handedOn: [], since: 1, ...more });
let container: HTMLDivElement, root: Root, listed: ReturnType<typeof view>[], can: string[], closed: number, sent: unknown[], acted: () => unknown;
const settle = async () => { for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(0); flushSync(() => {}); };
const draw = async () => { flushSync(() => root.render(h(LinePane, { botId: "b", lineId: "l", onClose: () => closed++ }))); await settle(); };
const button = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === name);
const press = async (name: string) => { flushSync(() => button(name)!.click()); await settle(); };
const details = () => api.mock.calls.filter(([path, init]) => !String(path).includes("lines?page=") && init?.method !== "POST").length;
const field = () => container.querySelector("textarea");

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  listed = [view()];
  can = ["guide", "pause", "resume", "cancel", "take", "return"];
  closed = 0;
  sent = [];
  acted = () => ({ changed: true, line: listed[0] });
  api.mockReset().mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
    if (path.includes("lines?page=")) return { lines: listed, total: listed.length };
    if (init?.method === "POST") { sent.push(JSON.parse(init.body!)); return acted(); }
    return { line: listed[0], sessions: [], notes: "- Fragile", session: "t", messages: [{ id: "m", at: 1, role: "user", kind: "text", text: "Where is it?" }], earlier: null, can };
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); vi.useRealTimers(); });

it("reads the line once on opening, and watches only the list after that", async () => {
  await draw();
  expect(container.textContent).toContain("Where is it?");
  expect(container.textContent).toContain("- Fragile");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(details()).toBe(1);
  flushSync(() => container.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!.click());
  await settle();
  expect(details()).toBe(2);
});

it("offers only what the server says, for how the line stands", async () => {
  can = [];
  await draw();
  expect(field()).toBeNull();
  for (const name of ["Pause", "Resume", "Stop", "Take over", "Give back"]) expect(button(name), name).toBeUndefined();
});

it("guides, pauses and takes over by the action route", async () => {
  await draw();
  expect(button("Resume")).toBeUndefined();
  expect(button("Give back")).toBeUndefined();
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), "Offer Monday");
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press("Guide");
  await press("Take over");
  expect(sent).toEqual([{ action: "guide", text: "Offer Monday", session: "t" }, { action: "take" }]);
});

it("closes the field when someone else takes it, saying who and since when", async () => {
  await draw();
  listed = [view({ taken: { by: "Olga", mine: false, at: 5 } })];
  await vi.advanceTimersByTimeAsync(10_000);
  await settle();
  expect(field()).toBeNull();
  expect(container.textContent).toContain("Taken over by Olga");
  expect(button("Take over")).toBeUndefined();
});

it("closes and takes its text off the screen once the line is not theirs any more", async () => {
  await draw();
  listed = [];
  await vi.advanceTimersByTimeAsync(10_000);
  await settle();
  expect(closed).toBe(1);
  expect(container.textContent).not.toContain("Where is it?");
  expect(container.textContent).not.toContain("Fragile");
});

it("closes nothing when a reading still on its way fails after the pane is gone", async () => {
  let fail = (_error: unknown) => {};
  api.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
  await draw();
  flushSync(() => root.render(null));
  fail(new ApiError("Not there.", 404));
  await settle();
  expect(closed).toBe(0);
});

it("says why one was refused, reads again and does not repeat it", async () => {
  await draw();
  acted = () => { throw new ApiError("Olga has it.", 409); };
  await press("Pause");
  expect(sent).toHaveLength(1);
  expect(container.textContent).toContain("Olga has it.");
  expect(details()).toBe(2);
});

it("writes its dates in the app's language: who took it, and the sessions", async () => {
  setLocale("pt-br");
  const at = Date.UTC(2026, 11, 29, 12);
  listed = [view({ taken: { by: "Olga", mine: false, at } })];
  api.mockImplementation(async (path: string) => (path.includes("lines?page=") ? { lines: listed, total: 1 }
    : { line: listed[0], sessions: [{ thread: "t", openedAt: at }, { thread: "u", openedAt: at }], notes: "", session: "t", messages: [], earlier: null, can }));
  await draw();
  expect(container.querySelector('[role="status"]')!.textContent).toContain("29/12/2026");
  expect(container.querySelector("option")!.textContent).toContain("29/12/2026");
});

const mine = { by: "Ana", mine: true, at: 5 };
const posted = () => api.mock.calls.filter(([path, init]) => String(path).endsWith("/reply") && init?.method === "POST").map(([, init]) => JSON.parse(init.body) as { text: string; sendId: string });
const reply = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Write to them"]');
const write = async (text: string) => {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(reply(), text);
    reply()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
/** The server of a taken line: `answer` says what the reply route does. */
const taken = (answer: (body: { text: string; sendId: string }) => LineReplySent, messages: LineMessage[] = []) => {
  listed = [view({ taken: mine })];
  api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
    if (path.includes("lines?page=")) return { lines: listed, total: listed.length };
    if (path.endsWith("/reply")) return answer(JSON.parse(init!.body!));
    if (init?.method === "POST") { listed = [view()]; return { changed: true, line: listed[0] }; }
    return { line: listed[0]!, sessions: [], notes: "", session: "t", messages, earlier: null, can: ["return"] } satisfies LineDetail;
  });
};
const sentBack = ({ text }: { text: string }): LineReplySent => ({ repeated: false, session: "t", message: { id: "r", at: 2, role: "user", kind: "text", text, operator: true } });

it("offers the field to write to them to who took the line over alone", async () => {
  await draw();
  expect(reply()).toBeNull();
  flushSync(() => root.render(null));
  taken(sentBack);
  listed = [view({ taken: { ...mine, mine: false } })];
  await draw();
  expect(reply()).toBeNull();
  flushSync(() => root.render(null));
  taken(sentBack);
  await draw();
  expect(reply()).not.toBeNull();
  expect(button("Send")!.disabled).toBe(true);
  await write("   ");
  expect(button("Send")!.disabled).toBe(true);
});

it("sends what was written by the reply route, empties the field and reads the line again", async () => {
  taken(sentBack);
  await draw();
  await write("  It left today. ");
  await press("Send");
  await write("Anything else?");
  await press("Send");
  const [first, second] = posted();
  expect(api.mock.calls.find(([path]) => String(path).endsWith("/reply"))![0]).toBe("/api/bots/b/lines/l/reply");
  expect(first!.text).toBe("It left today.");
  expect(first!.sendId).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
  expect(second!.sendId).not.toBe(first!.sendId);
  expect(reply()!.value).toBe("");
});

it("sends the same words under the same id until the server answers for them, and other words under another", async () => {
  let fails = true;
  taken((body) => { if (fails) throw new TypeError("offline"); return sentBack(body); });
  await draw();
  await write("It left today.");
  await press("Send");
  expect(reply()!.value).toBe("It left today.");
  await press("Send");
  await write("It left yesterday.");
  await press("Send");
  fails = false;
  await press("Send");
  const ids = posted().map(({ sendId }) => sendId);
  expect([ids[1], ids[3]]).toEqual([ids[0], ids[2]]);
  expect(ids[2]).not.toBe(ids[0]);
});

it.each([
  [409, "An admin blocked this contact, and nothing can be sent to them."],
  [409, "Take over this conversation before answering in it."],
  [404, "That bot is gone."],
])("says why the server refused it (%i), and keeps what was written", async (status, words) => {
  taken(() => { throw new ApiError(words, status); });
  await draw();
  await write("It left today.");
  await press("Send");
  expect(container.querySelector('[role="alert"]')!.textContent).toBe(words);
  expect(reply()!.value).toBe("It left today.");
});

it("takes the field away once the line is given back", async () => {
  taken(sentBack);
  await draw();
  expect(reply()).not.toBeNull();
  await press("Give back");
  expect(reply()).toBeNull();
});

it("says what became of what did not reach them", async () => {
  const message = (id: string, out: LineMessage["out"]): LineMessage => ({ id, at: 1, role: "user", kind: "text", text: id, operator: true, out });
  taken(sentBack, [message("a", { is: "going" }), message("b", { is: "failed", why: "blocked" }), message("c", { is: "failed", why: "asked" }),
    message("d", { is: "failed", why: "blocked-by-them" }), message("e", { is: "failed", why: "window" }), message("f", { is: "sent" }), message("g", { is: "web" })]);
  await draw();
  expect([...container.querySelectorAll("li")].map((row) => row.querySelector("[data-line-out]")?.textContent ?? null)).toEqual([
    "Sending…", "Not sent: an admin blocked this contact.", "Not sent: they asked for no more messages.", "Not sent: they blocked this channel.", "Not sent.", null, null,
  ]);
});

it("never passes a reply of an operator with no name for something the other side said", async () => {
  const message = (id: string, more: Partial<LineMessage>): LineMessage => ({ id, at: 1, role: "user", kind: "text", text: id, ...more });
  taken(sentBack, [message("a", { operator: true }), message("b", { operator: true, by: "Olga" }), message("c", {})]);
  await draw();
  expect([...container.querySelectorAll("li > span")].map((who) => who.textContent)).toEqual(["Someone from the team", "Olga · operator", "Who the line is with"]);
});
