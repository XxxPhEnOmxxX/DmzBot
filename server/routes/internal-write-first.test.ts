import { expect, it } from "vitest";

import type { OrderAsk, OrderEnd, OrderTurn, Told } from "../host/messenger-order.ts";
import { createInternalWriteFirstRoutes } from "./internal-write-first.ts";
import { PASS } from "./pass.ts";

const TURN = { botId: "orders", threadId: "t", generation: "g" }, GOOD = { to: "Rui", text: "Hi", matter: "Part" };

async function post(body: unknown, { active = true, method = "POST", path = "/api/internal/write-first", told = { ok: true, text: "Asked." } as Told } = {}) {
  const asked: [OrderTurn, OrderAsk | OrderEnd][] = [], answers: [number, unknown][] = [];
  const route = createInternalWriteFirstRoutes(async (turn, ask) => { asked.push([turn, ask]); return told; })({ ...TURN, active: () => active, readBody: async () => body });
  const done = await route({ res: {}, path, method, json: (_res: unknown, status: number, answer: unknown) => { answers.push([status, answer]); } } as never);
  return { asked, answer: answers[0], done };
}

it("asks for the turn the server knows, and never for one the call names", async () => {
  const { asked, answer } = await post(GOOD);
  expect(asked).toEqual([[TURN, GOOD]]);
  expect(answer).toEqual([200, { text: "Asked." }]);
  expect((await post(GOOD, { told: { ok: false, text: "Not done." } })).answer).toEqual([409, { error: "Not done." }]);
});

it("takes the closing of a matter, and nothing of a message with it", async () => {
  const CLOSE = { close: true, matter: "Part" };
  expect((await post(CLOSE)).asked).toEqual([[TURN, CLOSE]]);
  for (const body of [{ ...CLOSE, text: "Hi" }, { close: false, matter: "Part" }, { close: true }]) expect((await post(body)).answer![0]).toBe(400);
});

it.each([[{ ...GOOD, to: ["Rui", "Lia"] }], [{ ...GOOD, to: undefined }], [{ ...GOOD, threadId: "other" }], [{ ...GOOD, text: "" }], [null]])("takes one person and nothing else: %j", async (body) => {
  const { asked, answer } = await post(body);
  expect([asked, answer![0]]).toEqual([[], 400]);
});

it("takes a template with its fields in place of the text", async () => {
  const given = { to: "Rui", matter: "Part", template: { name: "visit", language: "en", fields: { when: "Monday" } } };
  expect((await post(given)).asked).toEqual([[TURN, given]]);
  for (const template of [{}, { name: "" }, { name: "visit", more: 1 }, { name: "visit", fields: { when: 1 } }]) expect((await post({ ...given, template })).answer![0]).toBe(400);
  expect((await post({ to: "Rui", matter: "Part" })).answer![0]).toBe(400);
});

it("does not answer a turn that ended while it was asked", async () => {
  let active = true;
  const answers: number[] = [];
  const route = createInternalWriteFirstRoutes(async () => { active = false; return { ok: true, text: "Asked." }; })({ ...TURN, active: () => active, readBody: async () => GOOD });
  await route({ res: {}, path: "/api/internal/write-first", method: "POST", json: (_res: unknown, status: number) => { answers.push(status); } } as never);
  expect(answers).toEqual([401]);
});

it("does nothing once the turn is over, nor by another method, and leaves other paths", async () => {
  expect((await post(GOOD, { active: false })).answer![0]).toBe(401);
  expect((await post(GOOD, { method: "GET" })).answer![0]).toBe(405);
  expect((await post(GOOD, { path: "/api/internal/messenger" })).done).toBe(PASS);
});
