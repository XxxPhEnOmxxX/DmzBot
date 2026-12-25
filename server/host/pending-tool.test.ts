// Answering by conversation what waits for the responsible (2026-12-14-28): a no applies at once; a yes is the person's
// own, on a card, for that run and that action.
import { describe, expect, it, vi } from "vitest";

import type { OptionCardData } from "../../shared/wire.ts";
import type { RequestAuth } from "../request-auth.ts";
import { ownerTestSession } from "../testing/session.ts";
import type { PendingAction } from "./mandate-store.ts";
import { createPendingTool, type PendingToolDeps, type PendingTurn } from "./pending-tool.ts";

const ANA = `p_${"a".repeat(22)}`, MARCOS = `p_${"m".repeat(22)}`;
const session = (person: string): RequestAuth => ({ kind: "session", session: { ...ownerTestSession(), identityPerson: person } } as never);
const WAIT: PendingAction = {
  id: "p1", botId: "bot", threadId: "run-thread", generation: "g", cls: "send-pay", tool: "send_mail", target: "boss@example.com",
  subject: { kind: "routine", id: "r1" }, responsible: MARCOS, reason: "outside-mandate", state: "waiting", at: 1_000, expiresAt: 61_000,
};

function setup(over: Partial<PendingToolDeps> = {}) {
  const messages: Array<{ id: string; card?: OptionCardData }> = [];
  const answer = vi.fn((_id: string, _allow: boolean, _person: string) => true);
  const pendings = [{ ...WAIT }];
  const tool = createPendingTool({
    mandates: { pendings: () => pendings, answer },
    item: (id) => (id === "r1" ? { id: "r1", name: "Digest", botId: "bot", createdBy: MARCOS, enabled: true } : undefined),
    sees: () => true, unattended: () => false, ownLineOf: () => MARCOS, askersOf: () => [MARCOS], privateTo: () => MARCOS, inRoom: () => false,
    readOutside: () => false, language: () => "en", personOf: (auth) => (auth.kind === "session" ? (auth.session as { identityPerson?: string }).identityPerson : undefined),
    store: {
      messagesFor: () => messages as never,
      appendMessage: (_thread, message) => { const row = { ...message, id: `m${messages.length + 1}` }; messages.push(row as never); return row as never; },
      patchMessage: (_thread, id, patch) => { Object.assign(messages.find((row) => row.id === id)!, patch); return undefined as never; },
    },
    ...over,
  });
  const card = () => messages.at(-1)!.card!;
  const press = (behavior: string, who = session(MARCOS)) => tool.answer({ threadId: "t1", requestId: card().requestId!, behavior, auth: who });
  return { tool, answer, pendings, messages, card, press };
}
const turn = (more: Partial<PendingTurn> = {}): PendingTurn => ({ botId: "bot", threadId: "t1", generation: "g", actor: MARCOS, ...more });
const asks = (action: "allow" | "deny", id = "p1") => ({ kind: "webhook" as const, operation: { action, webhookId: id } });

describe("a yes asked by conversation", () => {
  it("answers nothing until the responsible presses the card, which names the automation, the action and its target", () => {
    const { tool, answer, card, press } = setup();
    expect(tool.fromTool(asks("allow"), turn())).toEqual({ status: 201, body: { state: "asks" } });
    expect(answer).not.toHaveBeenCalled();
    expect(card()).toMatchObject({ pendingRequest: { automation: "r1" }, options: ["Confirm", "Cancel"] });
    for (const named of ["Digest", "send_mail", "boss@example.com"]) expect(`${card().title} ${card().subtitle}`).toContain(named);
    expect(press("allow")).toMatchObject({ status: 200, body: { outcome: "allowed-once" } });
    expect(answer.mock.calls).toEqual([["p1", true, MARCOS]]);
    expect(press("allow")).toMatchObject({ body: { alreadySettled: true } });
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("answers nothing on a cancel, from another person, or once the automation changed hands", () => {
    const cancelled = setup();
    cancelled.tool.fromTool(asks("allow"), turn());
    cancelled.press("deny");
    expect(cancelled.answer).not.toHaveBeenCalled();

    const other = setup();
    other.tool.fromTool(asks("allow"), turn());
    expect(other.press("allow", session(ANA))).toMatchObject({ status: 403 });
    expect(other.answer).not.toHaveBeenCalled();

    let owner = MARCOS;
    const moved = setup({ item: () => ({ id: "r1", name: "Digest", botId: "bot", createdBy: owner, enabled: true }) });
    moved.tool.fromTool(asks("allow"), turn());
    owner = ANA;
    expect(moved.press("allow")).toMatchObject({ body: { outcome: "rejected" } });
    expect(moved.answer).not.toHaveBeenCalled();
  });

  it("says so when the wait was already answered or ran out", () => {
    const late = setup();
    late.tool.fromTool(asks("allow"), turn());
    late.answer.mockReturnValue(false);
    expect(late.press("allow")).toMatchObject({ body: { outcome: "rejected" } });
    late.pendings[0]!.state = "refused";
    expect(late.tool.fromTool(asks("allow"), turn())).toMatchObject({ status: 409 });
  });

  it.each([
    ["a turn nobody watches", {}, { unattended: () => true }],
    ["handed-on work", {}, { ownLineOf: () => null }],
    ["a turn that joined two people's lines", {}, { askersOf: () => [MARCOS, ANA] }],
    ["another person's turn", { actor: ANA }, { ownLineOf: () => ANA, askersOf: () => [ANA], privateTo: () => ANA }],
    ["a conversation that is not private to them", {}, { privateTo: () => null }],
    ["a room", {}, { inRoom: () => true }],
    ["another bot's conversation", { botId: "elsewhere" }, {}],
    ["a turn that read outside content", {}, { readOutside: () => true }],
    ["a server that cannot tell what the turn read", {}, { readOutside: undefined }],
  ] as Array<[string, Partial<PendingTurn>, Partial<PendingToolDeps>]>)("is refused from %s, with no card", (_name, more, over) => {
    const { tool, answer, messages } = setup(over);
    expect(tool.fromTool(asks("allow"), turn(more))).toMatchObject({ status: 403 });
    expect(messages).toEqual([]);
    expect(answer).not.toHaveBeenCalled();
  });
});

describe("a no asked by conversation", () => {
  it("applies at once, also after outside content, and only for the responsible's own turn", () => {
    const read = setup({ readOutside: () => true });
    expect(read.tool.fromTool(asks("deny"), turn())).toEqual({ status: 200, body: { state: "refused" } });
    expect(read.answer.mock.calls).toEqual([["p1", false, MARCOS]]);
    const unattended = setup({ unattended: () => true });
    expect(unattended.tool.fromTool(asks("deny"), turn())).toMatchObject({ status: 403 });
    expect(unattended.answer).not.toHaveBeenCalled();
  });

  it("leaves every other request alone, and knows no wait it wasn't told", () => {
    const { tool } = setup();
    expect(tool.fromTool({ kind: "webhook", operation: { action: "pause", webhookId: "w1" } }, turn())).toBeNull();
    expect(tool.fromTool(asks("deny", "nope"), turn())).toMatchObject({ status: 404 });
  });
});
