// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { channelCatalog } from "../../../server/event-channels/catalog";
import { validateFlow } from "../../../server/event-channels/format";
import { simulate, simulateItems } from "../../../server/event-channels/simulate";
import type { FlowDocument } from "../../../shared/event-channel";
import type { ChannelContent } from "../../../shared/event-channel-edits";
import type { ChannelTestedEvent } from "../../../shared/event-channel-view";
import type { QueryOutcome, TestOutcome, TestRequest } from "@/state/flow-draft";
import { DraftNotice } from "./DraftNotice";
import { FlowTest } from "./FlowTest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const read = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, `../../../server/testing/fixtures/event-flows/format-1/${name}.json`), "utf8")) as FlowDocument;
const order = (more: object = {}, id = "e1") => JSON.stringify({ event: "OrderChanged", eventId: id, sentAt: "2026-12-23T12:00:00Z", order: { id: "pineapple", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:00:00Z", ...more } });
let container: HTMLDivElement, root: Root, content: ChannelContent;
const onTested = vi.fn<(event: ChannelTestedEvent | null) => void>(), onOpen = vi.fn<(step: string) => void>();
const test = vi.fn<(requests: readonly TestRequest[]) => Promise<TestOutcome>>();
let query: (() => Promise<QueryOutcome>) | undefined;
const find = (selector: string) => container.querySelector<HTMLElement>(selector)!;
const button = (name: RegExp) => [...container.querySelectorAll("button")].find((one) => name.test(one.textContent!) || name.test(one.getAttribute("aria-label") ?? ""))!;
const click = (name: RegExp) => act(async () => button(name).click());
const type = (selector: string, text: string) => act(async () => {
  const field = find(selector) as HTMLTextAreaElement;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const show = () => act(async () => root.render(createElement(FlowTest, { catalog: channelCatalog(), draft: { content, test, ...(query ? { query } : {}) }, onTested, onOpen })));
const use = async (name: string) => { content = { flow: read(name), slots: {}, log: true }; await show(); };
const run = async (body: string) => { await type("[data-test-body='0']", body); await click(/^Test$/); };
const result = () => find("[data-test-result]").textContent!;

beforeEach(async () => {
  localStorage.clear(); query = undefined;
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  onTested.mockReset(); onOpen.mockReset();
  test.mockReset().mockImplementation(async (requests) => {
    const checked = validateFlow(content.flow);
    return checked.ok ? { is: "tested", tested: simulate(checked.flow, requests, { now: Date.parse("2026-12-23T12:00:00Z") }) as never } : { is: "problems", problems: checked.problems };
  });
  await use("work-orders");
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe("testing an event", () => {
  it("shows what was read, what would happen and what the bot would get, and lights the way", async () => {
    await run(order());
    expect(result()).toMatch(/would wake a bot/i);
    expect(find("[data-test-field=status]").textContent).toContain("new");
    expect(find("[data-test-field=assignee]").textContent).toMatch(/empty/i);
    expect(find("[data-test-notice]").textContent).toContain("pineapple");
    expect(result()).toContain("Subject pineapple: open");
    expect([...container.querySelectorAll("[data-test-step=rules] li")].map((one) => one.textContent)).toEqual(["status is one of closed, canceled: no", "assignee is filled in: no", "status is new: yes"]);
    expect(onTested.mock.lastCall![0]!.steps.map(({ node }) => node)).toEqual(["in", "order", "rules", "gather", "call"]);
  });
  it("says where and why an event stopped, and opens that step", async () => {
    await run(order({ status: "elsewhere" }));
    const { effect } = onTested.mock.lastCall![0]!;
    expect(effect).toMatchObject({ is: expect.stringMatching(/ignored|unexpected/), node: "rules" });
    expect(result()).toMatch(/nothing to do: no rule matched|not in the expected format: status/i);
    await act(async () => find("[data-test-stopped]").click());
    expect(onOpen).toHaveBeenCalledWith("rules");
  });
  it("runs events in order, each after what the ones before did", async () => {
    await type("[data-test-body='0']", order({ status: "closed" }));
    await click(/^Add another event/);
    await type("[data-test-body='1']", order({ status: "doing", updatedAt: "2026-12-23T12:05:00Z" }, "e2"));
    await click(/^Test$/);
    expect(test.mock.lastCall![0]).toHaveLength(2);
    expect(container.querySelectorAll("[data-test-outcome]")).toHaveLength(2);
    await act(async () => container.querySelectorAll<HTMLElement>("[data-test-outcome]")[1]!.click());
    expect(find("[data-test-field=status]").textContent).toContain("doing");
    expect(onTested.mock.lastCall![0]!.subject!.before).toBe("closed");
  });
  it("asks for headers only where the flow reads one", async () => {
    expect(find("[data-test-headers]")).toBeNull();
    await use("repository");
    await type("[data-test-body='0']", "{}");
    await type("[data-test-headers='0']", "X-GitHub-Event: pull_request\nX-GitHub-Delivery: a:b");
    await click(/^Test$/);
    expect(test.mock.lastCall![0]).toEqual([{ body: "{}", headers: { "X-GitHub-Event": "pull_request", "X-GitHub-Delivery": "a:b" } }]);
  });
  it("says so when it cannot be read", async () => {
    await run("not json");
    expect(find("[role=alert]").textContent).toMatch(/couldn't read/i);
    expect(onTested).toHaveBeenLastCalledWith(null);
  });
  it("tells what to fix first in a flow with a problem, and opens the step", async () => {
    content = { ...content, flow: { ...content.flow, links: content.flow.links.filter(([from]) => from !== "gather") } };
    await show();
    await run(order());
    expect(find("[role=alert]").textContent).toMatch(/leads nowhere/i);
    await click(/^Open step Wait/);
    expect(onOpen).toHaveBeenCalledWith("gather");
  });
  it("says when the channel changed and when the server failed", async () => {
    test.mockResolvedValueOnce({ is: "moved" });
    await run(order());
    expect(find("[role=alert]").textContent).toMatch(/changed/i);
    test.mockResolvedValueOnce({ is: "failed", error: "Out of reach" });
    await click(/^Test$/);
    expect(find("[role=alert]").textContent).toContain("Out of reach");
  });
  it("drops the result once the flow changes, and the way with it on leaving", async () => {
    await run(order());
    content = { ...content, flow: { ...content.flow, name: "Other" } };
    await show();
    expect(find("[data-test-result]")).toBeNull();
    expect(onTested).toHaveBeenLastCalledWith(null);
    await click(/^Test$/);
    expect(onTested.mock.lastCall![0]).not.toBeNull();
    await act(async () => root.render(null));
    expect(onTested).toHaveBeenLastCalledWith(null);
  });
  it("keeps the event out of the browser's storage, its log and its suggestions", async () => {
    const said = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));
    await run(order());
    await run("pineapple, broken");
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain("pineapple");
    expect(JSON.stringify(said.flatMap((one) => one.mock.calls))).not.toContain("pineapple");
    expect(find("[data-test-body='0']").getAttribute("autocomplete")).toBe("off");
  });
});

describe("the notice of a draft that is not kept", () => {
  const notice = (kept: boolean, changes: number, secret = false) => act(async () => root.render(createElement(DraftNotice, { draft: { kept, changes, problems: secret ? [{ code: "secret", node: "in", message: "" }] : [] } })));
  it("says what leaving would lose, and nothing otherwise", async () => {
    await notice(false, 3);
    expect(container.textContent).toMatch(/if you leave.*3 changes/i);
    await notice(false, 1);
    expect(container.textContent).toMatch(/if you leave.*the change/i);
    await notice(true, 3);
    expect(container.textContent).toBe("");
    await notice(false, 0);
    expect(container.textContent).toBe("");
  });
  it("says why: a password in the draft, or the browser", async () => {
    await notice(false, 1);
    expect(container.textContent).toMatch(/^This browser can't keep your draft/);
    await notice(false, 1, true);
    expect(container.textContent).toMatch(/^The draft has a password or key.*the change you made/);
    await notice(false, 3, true);
    expect(container.textContent).toMatch(/^The draft has a password or key.*3 changes/);
  });
});

describe("asking the system", () => {
  const seen = { of: "items" as const, count: 2, fields: [{ path: "id", types: ["number" as const], present: 2, of: 2 }, { path: "sku", in: ["lines"], types: ["text" as const, "null" as const], present: 1, of: 3 }], hiddenNames: 1, leftOut: 0 };
  const items = [{ id: 7, status: "new", assigneeId: null, updatedAt: "2026-12-23T12:00:00Z" }, { id: 8, status: "new", assigneeId: null, updatedAt: "2026-12-23T12:00:00Z" }];
  const answers = (queried: Extract<QueryOutcome, { is: "queried" }>["queried"]) => { query = vi.fn(async () => ({ is: "queried" as const, queried })); };
  const readAll = () => answers({ is: "read", seen, tested: simulateItems(content.flow, items, { now: Date.parse("2026-12-23T12:00:00Z") }) as never, more: 3 });

  it("is only for a channel that asks its system, once it was created", async () => {
    expect(container.querySelector("[data-flow-query]")).toBeNull();
    await use("poll-orders");
    expect(find("[data-flow-query]").textContent).toContain("Save the channel first.");
    expect(button(/^Ask now$/)).toBeUndefined();
  });

  it("shows what came by name and kind, and each item through the flow, lighting its way", async () => {
    await use("poll-orders"); readAll(); await show();
    await click(/^Ask now$/);
    expect(find("[data-query-seen]").textContent).toContain("2 items came");
    expect(find("[data-seen-field=sku]").textContent).toBe("lines[].skutext, empty · in 1 of 3");
    expect(find("[data-query-seen]").textContent).toContain("1 field name looks like someone's data");
    expect(container.textContent).toContain("3 more items came.");
    expect(container.querySelectorAll("[data-test-outcome]")).toHaveLength(2);
    expect(find("form").closest("details")!.open, "pasting stands aside").toBe(false);
    expect(onTested.mock.lastCall![0]!.steps.map(({ node }) => node)).toEqual(["in", "order", "call"]);
  });

  it("says why it failed, and what the answer has instead of the list", async () => {
    await use("poll-orders"); answers({ is: "failed", why: "no-items", seen: { ...seen, of: "answer" } }); await show();
    await click(/^Ask now$/);
    expect(find("[role=alert]").textContent).toMatch(/^It didn't work: /);
    expect(find("[role=alert]").textContent).not.toContain("no-items");
    expect(find("[data-query-seen=answer] details").hasAttribute("open")).toBe(true);
  });

  it.each([["refused", "only-reads", "Only watch"], ["wait", "busy", "already running"], ["wait", "too-soon", "10 seconds"]] as const)("tells %s: %s", async (is, why, words) => {
    await use("poll-orders"); answers({ is, why } as never); await show();
    await click(/^Ask now$/);
    expect(find("[role=alert]").textContent).toContain(words);
    expect(container.querySelector("[data-test-result]")).toBeNull();
  });

  it("keeps what came on screen when it is asked again too soon", async () => {
    await use("poll-orders"); readAll(); await show();
    await click(/^Ask now$/);
    answers({ is: "wait", why: "too-soon" }); await show();
    await click(/^Ask now$/);
    expect(find("[role=alert]").textContent).toContain("10 seconds");
    expect(container.querySelector("[data-query-seen]")).not.toBeNull();
    readAll(); await show();
    await click(/^Ask now$/);
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("asks once at a time, and what came goes when the flow changes", async () => {
    let free!: () => void;
    await use("poll-orders"); readAll();
    const answer = query!, held = vi.fn(async () => { await new Promise<void>((done) => { free = done; }); return answer(); });
    query = held; await show();
    await click(/^Ask now$/); await click(/^Asking…$/);
    expect(held).toHaveBeenCalledOnce();
    await act(async () => free());
    expect(container.querySelector("[data-query-seen]")).not.toBeNull();
    await use("poll-orders");
    expect([container.querySelector("[data-query-seen]"), container.querySelector("[data-test-result]")]).toEqual([null, null]);
    expect(onTested.mock.lastCall).toEqual([null]);
    expect(localStorage).toHaveLength(0);
  });
});

describe("an event from inside", () => {
  const withInside = async () => {
    content = { flow: read("work-orders"), slots: {}, log: true };
    const source = content.flow.nodes[0]!, fields = source.fields as Record<string, { path: Record<string, string> }>;
    source.internal = { hand_over: { kind: "bot" }, failed: { kind: "failed" } };
    fields.region!.path.hand_over = "team"; fields.status!.path.hand_over = "status"; fields.note!.path.hand_over = "note";
    (fields as Record<string, unknown>).urgent = { kind: "boolean", path: { hand_over: "urgent" }, optional: true };
    test.mockResolvedValue({ is: "tested", tested: [] });
    await show();
  };
  const pick = (selector: string, value: string) => act(async () => {
    const select = find(selector) as HTMLSelectElement;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const write = (selector: string, value: string) => act(async () => {
    const input = find(selector) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  it("is offered only where the source takes one", async () => {
    expect(button(/^Add an event from inside$/)).toBeUndefined();
    await withInside();
    expect(button(/^Add an event from inside$/)).toBeTruthy();
  });

  it("goes after the event it is about, with the fields as the bot names them and none left empty", async () => {
    await withInside();
    await type("[data-test-body='0']", order());
    await click(/^Add an event from inside$/);
    expect(find("[data-test-inside='1']").textContent).toContain("about the same subject");
    await write("[data-inside-field='team']", "south");
    await pick("[data-inside-field='status']", "doing");
    await pick("[data-inside-field='urgent']", "false");
    await click(/^Test$/);
    expect(test.mock.lastCall![0]).toEqual([{ body: order() }, { inside: "hand_over", fields: { team: "south", status: "doing", urgent: false } }]);
    for (const field of container.querySelectorAll("[data-inside-field]")) expect(field.getAttribute("aria-label") || field.closest("label")?.textContent).toBeTruthy();
    expect(find("[data-inside-field='note']").getAttribute("maxlength"), "too long is for the server to say").toBeNull();
  });

  it("asks for no field of one the server makes, and drops those of another type", async () => {
    await withInside();
    await type("[data-test-body='0']", order());
    await click(/^Add an event from inside$/);
    await write("[data-inside-field='team']", "south");
    await pick("[data-test-inside='1'] select", "failed");
    expect(container.querySelector("[data-inside-field]")).toBeNull();
    await click(/^Test$/);
    expect(test.mock.lastCall![0][1]).toEqual({ inside: "failed" });
  });

  it("is not tried with nothing from outside before it", async () => {
    await withInside();
    await click(/^Add an event from inside$/);
    await click(/^Remove event 1$/);
    expect(find("[role=alert]").textContent).toBe("Put an event from outside before it, so there is a subject.");
    await act(async () => void find("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(test).not.toHaveBeenCalled();
  });

  it.each([["ignored", { why: "no-subject" }, "there is no subject before it"], ["unexpected", { what: "team" }, "Not in the expected format: team"]] as const)("says why it was refused: %s", async (is, more, words) => {
    await withInside();
    test.mockResolvedValue({ is: "tested", tested: [{ read: true, omitted: 0, events: [{ type: "hand_over", fields: [], steps: [], effect: { is, ...more } as never, subject: null, notice: null }] }] });
    await run(order());
    expect(result()).toContain(words);
  });

  describe("through the real flow", () => {
    const outcomes = () => [...container.querySelectorAll("[data-test-outcome]")].map((one) => one.textContent);
    const real = async (body: string, fill: () => Promise<void>) => {
      await withInside();
      const { flow } = content;
      test.mockImplementation(async (requests) => {
        const checked = validateFlow(flow);
        return checked.ok ? { is: "tested", tested: simulate(checked.flow, requests, { now: Date.parse("2026-12-23T12:00:00Z") }) as never } : { is: "problems", problems: checked.problems };
      });
      await type("[data-test-body='0']", body);
      await click(/^Add an event from inside$/);
      await fill();
      await click(/^Test$/);
      if (container.querySelector("[data-test-outcome='1']")) await act(async () => find("[data-test-outcome='1']").click());
    };

    it("takes it to the subject of the one before, by what the bot gave", async () => {
      await real(order(), async () => { await write("[data-inside-field='team']", "south"); await write("[data-inside-field='note']", "All done."); await pick("[data-inside-field='status']", "closed"); });
      expect(container.querySelector("[role=alert]")?.textContent ?? "").toBe("");
      expect(outcomes()).toHaveLength(2);
      expect(find("[data-test-field=status]").textContent).toContain("closed");
      expect(find("[data-test-field=region]").textContent).toContain("south");
      expect(result()).toContain("Subject pineapple: it was open, now closed");
      expect(onTested.mock.lastCall![0]!.type).toBe("hand_over");
    });

    it("names the field that was not right, and says when the subject is closed", async () => {
      await real(order(), async () => { await write("[data-inside-field='team']", "not a code"); await pick("[data-inside-field='status']", "doing"); await pick("[data-inside-field='urgent']", "true"); });
      expect(result()).toContain("Not in the expected format: team");
      await real(order({ status: "closed" }), async () => { await write("[data-inside-field='team']", "south"); await pick("[data-inside-field='status']", "doing"); });
      expect(result()).toContain("nothing to do: subject closed");
    });
  });
});
