import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";

import { StudioToolRefusal, type StudioTurn } from "../studio/requests.ts";
import { createInternalStudioRoutes, type InternalStudioDeps } from "./internal-studio.ts";
import { PASS, type RouteContext } from "./pass.ts";

const done = { applied: true as const, requestId: "r1", undoable: true, detail: "Paused." };
function fixture(more: Partial<InternalStudioDeps> = {}, turn: Partial<StudioTurn> = {}) {
  const requests = { look: vi.fn(async () => ({ groups: [], outside: 0 })), submit: vi.fn(async () => done) }, deny = vi.fn(), decided = vi.fn();
  const now: StudioTurn = { botId: "b1", threadId: "t1", person: "ana", owner: "ana", origin: "own", readOutside: false, ...turn };
  const ask = async (method: string, path: string, body?: unknown) => {
    const url = new URL(`http://localhost${path}`), said: { status: number; body: any }[] = [];
    const out = await createInternalStudioRoutes({ requests, turn: () => now, closed: () => null, deny, decided, readBody: async () => body, ...more })({
      req: {} as IncomingMessage, res: {} as ServerResponse, url, path: url.pathname, method, auth: { kind: "turn" } as never,
      json: ((_res: ServerResponse, status: number, one: unknown) => { said.push({ status, body: one }); }) as RouteContext["json"], readBody: (async () => { throw new Error("read once, by the internal block"); }) as RouteContext["readBody"],
    });
    return out === PASS ? PASS : said[0]!;
  };
  return { ask, requests, deny, decided, now };
}
const change = { fromBotId: "b1", fromThreadId: "t1", callId: "7", reason: "Asked", operations: [{ op: "pause", node: "bot:a", paused: true }] };

it("reads what is looked for, and hands a change on with the turn's own bot and conversation", async () => {
  const { ask, requests, now, decided } = fixture();
  expect(await ask("GET", "/api/internal/studio?look=caixa")).toEqual({ status: 200, body: { groups: [], outside: 0 } });
  expect(requests.look).toHaveBeenCalledWith(now, "caixa");
  await ask("GET", "/api/internal/studio");
  expect(requests.look).toHaveBeenLastCalledWith(now, undefined);
  expect(await ask("POST", "/api/internal/studio", change)).toEqual({ status: 201, body: done });
  expect(requests.submit).toHaveBeenCalledWith({ ...now, callId: "7" }, { reason: change.reason, operations: change.operations });
  expect(decided).toHaveBeenCalledWith({ ...now, callId: "7" }, done);
  expect(await ask("GET", "/api/internal/other")).toBe(PASS);
  expect(await ask("DELETE", "/api/internal/studio")).toBe(PASS);
});

it("says a refusal with its code and candidates, and tells the responsible only of a turn nobody began", async () => {
  const which = [{ id: "bot:a", kind: "bot", name: "Caixa", in: [] }];
  const refusing = (error: Error) => fixture({ requests: { look: async () => { throw error; }, submit: async () => { throw error; } } });
  const named = refusing(new StudioToolRefusal(409, "which", "Which one?", which));
  expect(await named.ask("POST", "/api/internal/studio", change)).toEqual({ status: 409, body: { error: "Which one?", code: "which", candidates: which } });
  expect(named.deny).not.toHaveBeenCalled();
  const alone = refusing(new StudioToolRefusal(403, "nobody", "Nobody."));
  for (const [method, path] of [["POST", "/api/internal/studio"], ["GET", "/api/internal/studio?look=x"]]) expect(await alone.ask(method!, path!, change)).toEqual({ status: 403, body: { error: "Nobody.", code: "nobody" } });
  expect(alone.deny).toHaveBeenCalledTimes(2);
  expect(alone.decided).not.toHaveBeenCalled();
  await expect(refusing(new Error("broken")).ask("POST", "/api/internal/studio", change)).rejects.toThrow("broken");
});

it("changes nothing where the conversation is closed to it, and reads nothing there either", async () => {
  const refusal = { error: "Not from here.", errorKey: "serverError.line.botChange" as const }, { ask, requests } = fixture({ closed: () => refusal });
  for (const [method, path] of [["POST", "/api/internal/studio"], ["GET", "/api/internal/studio"]]) expect(await ask(method!, path!, change)).toEqual({ status: 403, body: refusal });
  expect(requests.look).not.toHaveBeenCalled();
  expect(requests.submit).not.toHaveBeenCalled();
});
