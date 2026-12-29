import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createTake, type TakeDeps, type TakeTurn } from "./take.ts";

const MARTA = "marta", ANA = "ana";
const session = (email: string) => ({ kind: "session", session: { email } }) as unknown as RequestAuth;
const turn: TakeTurn = { botId: "bot", threadId: "t1", generation: "g", actor: MARTA };
const asks = { kind: "webhook", operation: { action: "take", webhookId: "w1" } } as const;

function fixture(more: Partial<TakeDeps> = {}) {
  const item = { id: "w1", name: "Leads", botId: "bot", createdBy: ANA, enabled: true, pausedReason: undefined as "author-inactive" | "awaiting-author" | undefined };
  const messages: any[] = [], changes: unknown[] = [];
  const deps: TakeDeps = {
    authority: { item: () => item, subjectOf: () => ({ kind: "webhook", id: "w1" }), mustTake: () => {} },
    seen: () => true,
    change: (_kind, _id, patch, by) => { changes.push([patch, by]); item.createdBy = by.person; },
    unattended: () => false, ownLineOf: () => MARTA, askersOf: () => [MARTA], privateTo: () => MARTA, inRoom: () => false,
    nameOf: () => "Ana", language: () => "en", personOf: (auth) => (auth as any).session.email,
    store: {
      messagesFor: () => messages,
      appendMessage: (_thread, message) => { messages.push({ id: `m${messages.length}`, ...message }); return messages.at(-1); },
      patchMessage: (_thread, id, patch) => Object.assign(messages.find((one) => one.id === id), patch),
    },
    ...more,
  };
  const take = createTake(deps);
  const answer = (who: string, behavior = "allow") => take.answer({ threadId: "t1", requestId: messages.at(-1).card.requestId, behavior, auth: session(who) });
  return { take, deps, item, messages, changes, answer };
}

describe("taking an automation over by talking", () => {
  it.each<[string, Partial<TakeDeps>]>([
    ["a turn nobody watches", { unattended: () => true }],
    ["someone else's line", { ownLineOf: () => ANA }],
    ["a turn two people asked", { askersOf: () => [MARTA, ANA] }],
    ["a room", { inRoom: () => true }],
    ["a conversation that is not theirs alone", { privateTo: () => null }],
  ])("posts nothing for %s", (_what, more) => {
    const made = fixture(more);
    expect(made.take.fromTool(asks, turn)?.status).toBe(403);
    expect(made.messages).toEqual([]);
  });

  it("is not for what wakes a bot from a channel, which is changed on the screen alone", () => {
    const made = fixture();
    expect(createTake({ ...made.deps, authority: { ...made.deps.authority, subjectOf: () => ({ kind: "messenger-trigger", id: "w1" }) } }).fromTool(asks, turn)?.status).toBe(404);
    expect(made.messages).toEqual([]);
  });

  it("is not its business unless it was asked to take", () => {
    expect(fixture().take.fromTool({ kind: "webhook", operation: { action: "pause", webhookId: "w1" } }, turn)).toBeNull();
  });

  it("changes nothing until the person who asked confirms, once", async () => {
    const made = fixture();
    expect(made.take.fromTool(asks, turn)).toMatchObject({ status: 201, body: { state: "asks" } });
    expect(made.changes).toEqual([]);
    expect((await made.answer(ANA))?.status).toBe(403);
    expect(await made.answer(MARTA)).toMatchObject({ status: 200, body: { outcome: "allowed-once" } });
    expect(await made.answer(MARTA)).toMatchObject({ body: { alreadySettled: true } });
    expect(made.changes).toEqual([[{}, { person: MARTA, take: true }]]);
  });

  it("turns on again only what was paused for want of authority", async () => {
    const made = fixture();
    made.item.pausedReason = "author-inactive";
    made.take.fromTool(asks, turn);
    await made.answer(MARTA);
    expect(made.changes).toEqual([[{ enabled: true }, { person: MARTA, take: true }]]);
  });

  it("leaves off one that waits for its author", async () => {
    const made = fixture();
    made.item.pausedReason = "awaiting-author";
    made.take.fromTool(asks, turn);
    await made.answer(MARTA);
    expect(made.changes).toEqual([[{}, { person: MARTA, take: true }]]);
  });

  it("closes the card, changing nothing, when the right is gone by the answer", async () => {
    let may = true;
    const made = fixture({ authority: { item: () => ({ id: "w1", name: "Leads", botId: "bot", createdBy: ANA, enabled: true }), subjectOf: () => ({ kind: "webhook", id: "w1" }),
      mustTake: () => { if (!may) throw Object.assign(new Error("no"), { status: 403 }); } } });
    made.take.fromTool(asks, turn);
    may = false;
    expect(await made.answer(MARTA)).toMatchObject({ body: { outcome: "rejected" } });
    expect(made.changes).toEqual([]);
    expect(made.messages[0].card.expired).toBe(true);
  });
});
