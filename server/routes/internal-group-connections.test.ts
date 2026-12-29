import { expect, it, vi } from "vitest";

import { callRoute } from "./call-route.ts";
import { createInternalGroupConnectionRoutes } from "./internal-group-connections.ts";

function world() {
  const list = vi.fn(async (_turn: unknown) => "[]"), call = vi.fn(async (_turn: unknown, _what: unknown) => "Done.");
  let active = true;
  const post = (body: unknown, method = "POST", path = "/api/internal/group-connections") =>
    callRoute(createInternalGroupConnectionRoutes({ list, call })({ botId: "sales", threadId: "t", generation: "g", active: () => active, readBody: async () => body }), { method, path, auth: { kind: "local" } as never });
  return { list, call, post, over: () => { active = false; } };
}
const TURN = { botId: "sales", threadId: "t", generation: "g" };

it("calls for the turn it came from, whatever else the call says", async () => {
  const { post, list, call } = world();
  expect(await post({ action: "list" })).toMatchObject({ status: 200, body: { text: "[]" } });
  expect(list).toHaveBeenCalledWith(TURN);
  expect(await post({ action: "call", connection: "crm", tool: "save", arguments: { a: 1 } })).toMatchObject({ status: 200, body: { text: "Done." } });
  await post({ action: "call", connection: "crm", tool: "save" });
  expect(call.mock.calls).toEqual([[TURN, { connection: "crm", tool: "save", args: { a: 1 } }], [TURN, { connection: "crm", tool: "save", args: {} }]]);
  for (const body of [{ action: "call", connection: "crm" }, { action: "list", threadId: "other" }, { action: "call", connection: "crm", tool: "x", arguments: [] }, { action: "x" }, null]) expect((await post(body)).status, JSON.stringify(body)).toBe(400);
  expect(call).toHaveBeenCalledTimes(2);
});

it("does nothing for a turn that is over, and is no other route", async () => {
  const { post, call, over } = world();
  expect((await post({}, "GET")).status).toBe(405);
  over();
  expect((await post({ action: "call", connection: "crm", tool: "save" })).status).toBe(401);
  expect(call).not.toHaveBeenCalled();
});
