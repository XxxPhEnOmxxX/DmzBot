import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import type { Message } from "../store.ts";
import { createChanges, type Changes } from "./changes.ts";
import { createUndoneCards } from "./undone-cards.ts";

let identity: ReturnType<typeof temporaryIdentity>, by: string;
beforeEach(() => { identity = temporaryIdentity(); by = activePerson(identity.db, "cards@x.test", "admin").id; });
afterEach(() => { identity.close(); vi.restoreAllMocks(); });

function setup() {
  const threads = new Map<string, Message[]>();
  const messagesFor = vi.fn((threadId: string) => threads.get(threadId) ?? []);
  const patchMessage = vi.fn((threadId: string, id: string, patch: Partial<Message>) => Object.assign(threads.get(threadId)!.find((one) => one.id === id)!, patch));
  /** What a start of the server makes: nothing but the database is carried over. */
  const start = () => {
    const changes = createChanges(identity.db), also = vi.fn();
    return { changes, also, carded: createUndoneCards({ changes, store: { messagesFor, patchMessage }, also }) };
  };
  const made = (changes: Changes) => changes.recordChange({ by, via: "bot", operations: [{ op: "pause" }], undo: [{ op: "pause" }], orgVersion: 1 });
  const post = (threadId: string, requestId: string) => threads.set(threadId, [{ id: `m-${requestId}`, role: "bot", kind: "options", at: 1, card: { title: "t", subtitle: "s", options: [], answered: "allow", requestId } } as unknown as Message]);
  const shown = (threadId: string) => threads.get(threadId)![0]!.card!;
  /** A change and the card of the conversation that made it. */
  const applied = ({ changes, carded }: ReturnType<typeof start>, threadId: string, requestId: string) => {
    const change = made(changes);
    post(threadId, requestId);
    carded({ change, threadId, requestId });
    return change;
  };
  return { start, made, shown, applied, messagesFor, patchMessage };
}

it("shows as undone the card of the change and no other, saying neither who nor what, reading only its conversation", async () => {
  const { start, applied, shown, messagesFor } = setup(), first = start();
  const change = applied(first, "t1", "r1");
  applied(first, "t2", "r2");
  expect(first.also).toHaveBeenCalledWith({ change, threadId: "t1", requestId: "r1" });
  // Kept with the change: a server started again still knows where the card is.
  const again = start();
  again.changes.undone(change, by);
  await Promise.resolve();
  expect(messagesFor.mock.calls).toEqual([["t1"]]);
  expect(shown("t1")).toEqual({ title: "t", subtitle: "s", options: [], answered: "allow", requestId: "r1", undone: true });
  expect(shown("t2").undone).toBeUndefined();
});

it("never lets the origin of a change into what is read of it", () => {
  const { start, applied } = setup(), server = start();
  const change = applied(server, "secret-thread", "secret-request");
  expect(JSON.stringify([server.changes.find(change), server.changes.page(undefined, 10)])).not.toContain("secret-");
});

it("reads no conversation for a change that has no card", async () => {
  const { start, made, messagesFor } = setup(), { changes } = start();
  changes.undone(made(changes), by);
  await Promise.resolve();
  expect(messagesFor).not.toHaveBeenCalled();
});

it("marks nothing when the undo was taken back before it was done", async () => {
  const { start, applied, patchMessage } = setup(), server = start();
  const change = applied(server, "t1", "r1");
  identity.db.exec("BEGIN");
  server.changes.undone(change, by);
  identity.db.exec("ROLLBACK");
  await Promise.resolve();
  expect(patchMessage).not.toHaveBeenCalled();
});

it("leaves the change undone when the card cannot be marked", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { start, applied, patchMessage } = setup(), server = start();
  const change = applied(server, "t1", "r1");
  patchMessage.mockImplementationOnce(() => { throw new Error("disk"); });
  expect(server.changes.undone(change, by)).toBe(true);
  await Promise.resolve();
  expect(patchMessage).toHaveBeenCalledTimes(1);
  expect(server.changes.find(change)!.undoneAt).not.toBeNull();
});
