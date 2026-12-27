import { expect, it, vi } from "vitest";

import type { RuntimeEvent } from "../contracts.ts";
import type { Message } from "../store.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createLineStates, openAsk, turnRecords } from "./line-states-host.ts";

let ids = 0;
const row = (more: object): Message => ({ id: `m${++ids}`, at: 1, role: "bot", kind: "text", ...more }) as Message;
const asked = (text: string) => row({ role: "user", text });
const said = (text: string, turnId: string) => row({ text, turnId });
const tool = (name: string, turnId: string, more: object = {}) => row({ kind: "activity", turnId, tool: { name, itemId: "i1", ...more } });
const card = (more: object) => row({ kind: "options", card: { requestId: "r1", ...more } });

it("reads one turn: what was asked since the one before, the tools by name, and the reply", () => {
  const path = [asked("first"), said("one", "t1"), asked("second"), tool("Read", "t2", { output: "secret-output" }), row({ kind: "activity", turnId: "t2", tool: { name: "notice: x" } }), tool("Bash", "t2", { ok: false }), said("two", "t2"), asked("later")];
  expect(turnRecords(path, "t2")).toEqual([
    { role: "request", text: "second" }, { role: "tool", text: "Read: ok" }, { role: "tool", text: "Bash: failed" }, { role: "reply", text: "two" },
  ]);
  expect(turnRecords([...path, said("three", "t3")], "t3")).toEqual([{ role: "request", text: "later" }, { role: "reply", text: "three" }]);
  expect(turnRecords(path, "gone")).toBeNull();
});

it("waits for the last card nobody answered yet", () => {
  expect(openAsk([card({ requestType: "permission" })])).toBe("approval");
  expect(openAsk([card({ requestType: "question" })])).toBe("question");
  expect([card({ answered: "allow" }), card({ dismissed: true }), card({ expired: true }), row({ inbox: { person: "p" }, card: { requestId: "r" } })].map((one) => openAsk([one]))).toEqual([null, null, null, null]);
});

function world() {
  const lines = testLines(), messages: Message[] = [], generateText = vi.fn(async () => '{"goal":"g","done":[],"pending":[]}');
  lines.registry()!.startSession({ bot: "a", origin: "item", source: "ch", ref: null }, "t");
  const now = { limit: false, stopped: false };
  const states = createLineStates({
    lines, store: { activePath: () => messages, messagesFor: () => messages, botByThread: () => ({ id: "a" }) } as never, sideJobs: { text: () => ({ via: "engine", generateText }) },
    stops: { read: () => (now.limit ? { flags: { limit: true } } : undefined) } as never, stopped: () => now.stopped,
  });
  const hear = async (event: object) => { states.onEvent({ threadId: "t", turnId: "t1", ...event } as RuntimeEvent); await new Promise((next) => { setTimeout(next, 0); }); };
  return { messages, now, generateText, hear, state: () => lines.registry()!.stateOf("t") };
}

it("follows a turn: at work, waiting for a person, at work again, and what came of it", async () => {
  const { messages, hear, state, generateText } = world();
  await hear({ type: "turn.started" });
  expect(state()).toMatchObject({ status: "working" });
  const open = card({ requestType: "permission" });
  messages.push(asked("go"), open);
  await hear({ type: "request.opened" });
  expect(state()).toMatchObject({ status: "waiting", blocked: "approval" });
  open.card!.answered = "allow";
  await hear({ type: "request.resolved" });
  expect(state()).toMatchObject({ status: "working", blocked: null });
  messages.push(said("done", "t1"));
  await hear({ type: "turn.completed", ok: true });
  expect(state()).toMatchObject({ status: "waiting", blocked: null, goal: "g", stale: false });
  expect(generateText).toHaveBeenCalledTimes(1);
});

it("tells a limit, a failure and a stop by a person apart", async () => {
  const { now, hear, state } = world();
  await hear({ type: "turn.completed", ok: false });
  expect(state()).toMatchObject({ status: "failed", blocked: "failure" });
  now.limit = true;
  await hear({ type: "turn.completed", ok: false });
  expect(state()).toMatchObject({ status: "waiting", blocked: "limit" });
  now.stopped = true;
  await hear({ type: "turn.completed", ok: false });
  expect(state()).toMatchObject({ status: "waiting", blocked: null });
});
