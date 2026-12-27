import { expect, it } from "vitest";

import { createLineUndo, type LineUndoDeps } from "./line-undo.ts";

const SOURCE = "learn:automatic review of this conversation";
const receipt = (skill: object = {}, card: object = {}) => ({ autoApplied: true, answered: "allow", skillRequest: { botId: "b1", name: "crates", source: SOURCE, ...skill }, ...card });
const session = (over: object = {}) => ({ kind: "session", session: { id: "s", personKey: "p1", ...over } }) as never;

function made(over: Partial<LineUndoDeps> = {}) {
  const log: string[] = [];
  const undo = createLineUndo({
    isLine: () => true, botOf: () => ({ id: "b1", name: "Sorter" }), edits: () => false, isOperator: (botId) => botId === "b1", personId: () => "person-1",
    card: () => receipt() as never, readBody: async () => ({ requestId: "r1" }),
    record: (entry) => { log.push(`${entry.event} ${entry.actor} ${entry.target} ${entry.details?.resource}`); },
    undo: (_auth, _res, threadId, requestId) => { log.push(`undo ${threadId} ${requestId}`); }, json: (_res, status) => { log.push(String(status)); }, ...over,
  });
  return { undo, log };
}
/** From someone who cannot see the conversation, and from someone who can. */
async function hidden(over: Partial<LineUndoDeps> = {}, { auth = session(), path = "/api/threads/t1/undo", method = "POST" } = {}) {
  const { undo, log } = made(over);
  return [await undo.hidden({ req: {} as never, res: {} as never, auth, method, path }), ...log];
}
async function visible(over: Partial<LineUndoDeps> = {}, auth = session()) {
  const { undo, log } = made(over);
  return [await undo.visible(auth, {} as never, "t1", "r1"), ...log];
}
const DONE = [true, "agents.line-skill-undone person-1 b1 crates", "undo t1 r1"], MISSING = [true, "404"], NOT_OURS = [false];
const others = { none: undefined, conversation: receipt({ source: "learn:conversation" }), otherBot: receipt({ botId: "b2" }), waiting: receipt({}, { autoApplied: undefined }), shared: receipt({ shared: {} }), everyBot: receipt({ allBots: true }), profile: { autoApplied: true, profileRequest: {} } };

it("lets an operator take back what the review changed in a line, with the record first", async () => {
  expect(await hidden()).toEqual(DONE);
  expect(await visible()).toEqual(DONE);
});

it("tells any other card of a hidden conversation as one that is not there", async () => {
  for (const [name, card] of Object.entries(others)) expect([name, await hidden({ card: () => card as never })]).toEqual([name, MISSING]);
  expect(await hidden({ readBody: async () => ({}) })).toEqual(MISSING);
});

it("leaves every other card of a conversation they read to the rules it always had", async () => {
  for (const [name, card] of Object.entries(others)) expect([name, await visible({ card: () => card as never })]).toEqual([name, NOT_OURS]);
  expect(await visible({ edits: () => true })).toEqual(NOT_OURS);
  expect(await visible({ isLine: () => false })).toEqual(NOT_OURS);
});

it("is for nobody else", async () => {
  expect([await hidden({ isOperator: () => false }), await visible({ isOperator: () => false })]).toEqual([NOT_OURS, MISSING]);
  expect(await visible({}, session({ token: true }))).toEqual(MISSING);
  for (const request of [{ auth: { kind: "turn" } as never }, { auth: session({ token: true }) }, { path: "/api/threads/t1/messages" }, { method: "GET" }]) expect(await hidden({}, request)).toEqual(NOT_OURS);
  expect(await hidden({ isLine: () => false })).toEqual(NOT_OURS);
});

it("has a refusal told to an operator as a conversation that is not there, and to nobody else", () => {
  const masks = (over: Partial<LineUndoDeps> = {}) => made(over).undo.masks(session(), "t1");
  expect([masks(), masks({ isOperator: () => false }), masks({ isLine: () => false })]).toEqual([true, false, false]);
});

it("undoes nothing it could not record, nor for a grant that ended while the request arrived", async () => {
  await expect(hidden({ record: () => { throw new Error("full"); } })).rejects.toThrow("full");
  let asked = 0;
  expect(await hidden({ isOperator: () => ++asked === 1 })).toEqual(MISSING);
});
