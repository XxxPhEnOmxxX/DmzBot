// The labels of the map's selection come only with some copies of a message (2026-12-27-91): the live frame has none.
import { describe, expect, it } from "vitest";
import { initialState, reducer, type Bot, type Message } from "./store";

const nodes = [{ id: "bot:till", kind: "bot", name: "Caixa" }];
const sent = (more: Partial<Message> = {}): Message => ({ id: "m1", role: "user", kind: "text", at: 1, text: "isso", parentId: null, ...more });
const bot = { id: "mine", threadId: "t", name: "Assistente", messages: [], activeLeafId: null, tasks: [] } as unknown as Bot;
const after = (...steps: ["messageAdded" | "messagePatched", Message][]) =>
  steps.reduce((state, [type, message]) => reducer(state, { type, threadId: "t", message }), { ...initialState, bots: [bot] }).bots[0]!.messages;

describe("a message with a selection of the map", () => {
  it("keeps its labels, whichever of the answer and the live frame comes first", () => {
    for (const order of [[sent({ studioNodes: nodes }), sent()], [sent(), sent({ studioNodes: nodes })]]) {
      expect(after(...order.map((message) => ["messageAdded", message] as ["messageAdded", Message]))).toMatchObject([{ studioNodes: nodes }]);
    }
  });

  it("keeps its labels through a patch that carries none", () => {
    expect(after(["messageAdded", sent({ studioNodes: nodes })], ["messagePatched", sent({ text: "isso mesmo" })])).toMatchObject([{ studioNodes: nodes, text: "isso mesmo" }]);
  });
});
