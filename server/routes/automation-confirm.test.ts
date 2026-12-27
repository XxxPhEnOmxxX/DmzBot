import { expect, it, vi } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { createAutomationConfirmRoutes } from "./automation-confirm.ts";
import { PASS, type RouteContext } from "./table.ts";

const auth = (person: string) => ({ person }) as unknown as RequestAuth;
const who = (one: RequestAuth) => (one as unknown as { person: string }).person || undefined;

function world() {
  const confirm = vi.fn((_id: string, seen: number) => { if (seen !== 7) throw Object.assign(new Error("changed"), { status: 409 }); });
  const route = createAutomationConfirmRoutes({ item: (id) => (id === "a1" ? { id, name: "A", botId: "bot", createdBy: "ana", enabled: true } : undefined), sees: (one) => who(one) === "bia", personOf: who, confirm });
  const call = async (person: string, id: string, body: unknown, method = "POST") => {
    let status = 0;
    const answer = await route({ method, path: `/api/automations/${id}/confirm`, auth: auth(person), json: (_res: unknown, code: number) => { status = code; }, readBody: async () => body } as unknown as RouteContext);
    return answer === PASS ? "pass" : status;
  };
  return { call, confirm };
}

it("takes the yes only of its author, for the version they read", async () => {
  const { call, confirm } = world();
  expect(await call("ana", "a1", { seen: 7 })).toBe(200);
  expect(confirm.mock.calls).toEqual([["a1", 7, "ana"]]);
  expect(await call("ana", "a1", { seen: 6 })).toBe(409);
  for (const body of [{}, null, { seen: "7" }, { seen: 1.5 }]) expect(await call("ana", "a1", body)).toBe(400);
  expect(await call("bia", "a1", { seen: 7 }), "sees it, and it is not theirs").toBe(403);
  for (const person of ["caio", ""]) expect(await call(person, "a1", { seen: 7 }), "never told it exists").toBe(404);
  expect(await call("ana", "none", { seen: 7 })).toBe(404);
  expect(await call("ana", "a1", {}, "GET")).toBe("pass");
  expect(confirm).toHaveBeenCalledTimes(2);
});
