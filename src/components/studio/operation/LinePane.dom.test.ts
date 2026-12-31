// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { WINDOW_HELD_DAYS } from "../../../../shared/messengers";
import { LINE_NOT_OUT, type LineDetail, type LineMessage, type LineReplySent, type LineView } from "../../../../shared/work-lines";
import { loadLocale, setLocale } from "@/lib/i18n";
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
    "Sending…", "Not sent: an admin blocked this contact.", "Not sent: they asked for no more messages.", "Not sent: they blocked this channel.", "Not sent: it waited 7 days for the person to write and they did not.", null, null,
  ]);
});

it("says of one refused after it was accepted that the time to reply had closed, not that it waited", async () => {
  taken(sentBack, [{ id: "a", at: 1, role: "user", kind: "text", text: "a", operator: true, out: { is: "failed", why: "window-late" } }]);
  await draw();
  expect(container.querySelector("[data-line-out]")!.textContent).toBe("Not delivered: the time to reply to this person had already closed.");
});

it("says of one with no template to tell them with that the channel lacks it, not that it waited", async () => {
  taken(sentBack, [{ id: "a", at: 1, role: "user", kind: "text", text: "a", operator: true, out: { is: "failed", why: "window-no-reminder" } }]);
  await draw();
  expect(container.querySelector("[data-line-out]")!.textContent).toBe("Not sent: the time to reply to this person had already closed, and this channel has no template that says something waits.");
});

it("says of one that did not leave that the time to reply had closed, when there is a template and no leave to send it", async () => {
  taken(sentBack, [{ id: "a", at: 1, role: "user", kind: "text", text: "a", operator: true, out: { is: "failed", why: "window-closed" } }]);
  await draw();
  expect(container.querySelector("[data-line-out]")!.textContent).toBe("Not sent: the time to reply to this person had already closed.");
});

const failedBy = (why: "window" | "window-late" | "window-no-reminder" | "window-closed" | "gone", more: Partial<LineMessage> = {}): LineMessage => ({ id: "a", at: 1, role: "bot", kind: "text", text: "Your order left.", out: { is: "failed", why }, ...more });

it.each(["window", "window-late", "window-no-reminder", "window-closed"] as const)("offers to send again what the closed window kept (%s): it fills the field and sends nothing", async (why) => {
  taken(sentBack, [failedBy(why)]);
  await draw();
  await press("Send again");
  expect(reply()!.value).toBe("Your order left.");
  expect(document.activeElement).toBe(reply());
  expect(posted()).toEqual([]);
});

it("offers it to who took the line over alone, only where there is text, and only for the window", async () => {
  taken(sentBack, [failedBy("window")]);
  listed = [view({ taken: { ...mine, mine: false } })];
  await draw();
  expect(button("Send again")).toBeUndefined();
  flushSync(() => root.render(null));
  taken(sentBack, [failedBy("window", { text: undefined }), failedBy("gone", { id: "b" })]);
  await draw();
  expect(button("Send again")).toBeUndefined();
});

it("offers nothing to send again where the subject was closed", async () => {
  taken(sentBack, [{ ...failedBy("window"), out: { is: "failed", why: "closed" } }]);
  await draw();
  expect(container.querySelector("[data-line-out]")!.textContent).toBe("Not sent: the matter was closed.");
  expect(button("Send again")).toBeUndefined();
});

it("does not write over what is in the field: the button waits and says why", async () => {
  taken(sentBack, [failedBy("window")]);
  await draw();
  await write("Half written");
  expect(button("Send again")!.disabled).toBe(true);
  expect(container.textContent).toContain("Send or clear what is written first.");
  expect(reply()!.value).toBe("Half written");
});

it("has its own words for every reason something did not leave", async () => {
  for (const locale of ["en", "pt-br"] as const) {
    await loadLocale(locale);
    setLocale(locale);
    taken(sentBack, LINE_NOT_OUT.map((why) => ({ id: why, at: 1, role: "bot", kind: "text", text: why, out: { is: "failed", why } })));
    await draw();
    const said = [...container.querySelectorAll("[data-line-out]")].map((row) => row.textContent!);
    expect(said).toHaveLength(LINE_NOT_OUT.length);
    expect(new Set(said).size, `${locale}: no two alike`).toBe(said.length);
    for (const text of said) expect(text, locale).not.toMatch(/studio\.|\{|^(Not sent|Não foi enviada)\.$/);
    expect(said[LINE_NOT_OUT.indexOf("window")]).toContain(String(WINDOW_HELD_DAYS));
    flushSync(() => root.render(null));
  }
  setLocale("en");
});

// Reading someone else's line is written down, so it is read again only when something in it failed since.
it("reads the line once more when the list counts a new thing that did not leave, and never else", async () => {
  listed = [view({ failedOuts: 1 })];
  await draw();
  await vi.advanceTimersByTimeAsync(40_000);
  await settle();
  expect(details()).toBe(1);
  listed = [view({ failedOuts: 2 })];
  await vi.advanceTimersByTimeAsync(10_000);
  await settle();
  expect(details()).toBe(2);
  await vi.advanceTimersByTimeAsync(40_000);
  await settle();
  expect(details()).toBe(2);
});

it("never passes a reply of an operator with no name for something the other side said", async () => {
  const message = (id: string, more: Partial<LineMessage>): LineMessage => ({ id, at: 1, role: "user", kind: "text", text: id, ...more });
  taken(sentBack, [message("a", { operator: true }), message("b", { operator: true, by: "Olga" }), message("c", {})]);
  await draw();
  expect([...container.querySelectorAll("li > span")].map((who) => who.textContent)).toEqual(["Someone from the team", "Olga · operator", "Who the line is with"]);
});

const ids = () => posted().map(({ sendId }) => sendId);
const lost = () => { throw new TypeError("offline"); };

it("releases the words the reading shows as said, so that saying them again is another message", async () => {
  const kept: LineMessage[] = [{ id: "old", at: 1, role: "user", kind: "text", text: "Ok.", operator: true }];
  let answers = false;
  // The server kept it and the answer was lost on the way.
  taken((body) => { if (answers) return sentBack(body); kept.push({ id: `n${kept.length}`, at: 2, role: "user", kind: "text", text: body.text, operator: true }); return lost(); }, kept);
  await draw();
  await write("Ok.");
  await press("Send");
  expect(reply()!.value, "it is on the screen already").toBe("");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  answers = true;
  await write("Ok.");
  await press("Send");
  expect(ids()[1]).not.toBe(ids()[0]);
});

it("does not take what was said before for what was just sent", async () => {
  taken(lost, [{ id: "old", at: 1, role: "user", kind: "text", text: "Ok.", operator: true }]);
  await draw();
  await write("Ok.");
  await press("Send");
  await press("Send");
  expect(reply()!.value).toBe("Ok.");
  expect(ids()[1]).toBe(ids()[0]);
});

it("forgets the ids once the field is emptied", async () => {
  taken(lost);
  await draw();
  await write("Ok.");
  await press("Send");
  await write("");
  await write("Ok.");
  await press("Send");
  expect(ids()[1]).not.toBe(ids()[0]);
});

it("keeps the id of each of the words that were not answered, also after others were sent", async () => {
  taken(lost);
  await draw();
  for (const words of ["A", "B", "A"]) { await write(words); await press("Send"); }
  expect(ids()[2]).toBe(ids()[0]);
  expect(ids()[1]).not.toBe(ids()[0]);
});

it("says that they operate the bot no more when the reply route does not know them and the line is still theirs to read", async () => {
  taken(() => { throw new ApiError("That bot is gone.", 404); });
  await draw();
  await write("It left today.");
  await press("Send");
  expect(container.querySelector('[role="alert"]')!.textContent).toBe("You no longer operate this bot, so you can't answer here.");
  expect(reply()!.value).toBe("It left today.");
});

it("sends with Enter, not with Shift and Enter, nor while an input method is composing", async () => {
  taken(sentBack);
  await draw();
  await write("It left today.");
  const enter = async (more: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...more });
    flushSync(() => reply()!.dispatchEvent(event));
    await settle();
    return event.defaultPrevented;
  };
  expect([await enter({ shiftKey: true }), await enter({ isComposing: true }), posted().length]).toEqual([false, false, 0]);
  expect([await enter({}), posted().length]).toEqual([true, 1]);
});

it("says of work handed on that it is a bot's, not what who the line is with said", async () => {
  api.mockImplementation(async (path: string) => path.includes("lines?page=") ? { lines: listed, total: 1 }
    : { line: listed[0], sessions: [], notes: "", session: "t", messages: [{ id: "r", at: 1, role: "user", kind: "text", text: "40 kg.", work: true }], earlier: null, can });
  await draw();
  expect(container.textContent).toContain("Result of a bot's work");
  expect(container.textContent).not.toContain("Who the line is with");
});
