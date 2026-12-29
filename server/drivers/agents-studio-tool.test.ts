import { expect, it, vi } from "vitest";

import { callStudio, STUDIO_OPERATIONS_SCHEMA, STUDIO_TOOL } from "./agents-studio-tool.ts";

const calling = (answer: { ok: boolean; status: number; body: object }) => {
  const apiResponse = vi.fn(async (_path: string, _init?: { method?: string; body?: string }) => answer);
  return { apiResponse, call: (args: object, callId?: string) => callStudio(args as never, { botId: "b", threadId: "t", client: { apiResponse } as never, ...(callId ? { callId } : {}) }) };
};
const answered = (body: object, status = 200) => calling({ ok: status < 300, status, body });

it("costs at most 400 bytes in a list of tools, with no operation spelled there", () => {
  expect(Buffer.byteLength(JSON.stringify(STUDIO_TOOL)) + 1).toBeLessThanOrEqual(400);
  expect(JSON.stringify(STUDIO_TOOL)).not.toMatch(/set_bot_/);
});

it("hands over how to use it, the operations and the shape of the structure when called with nothing", async () => {
  const { call, apiResponse } = answered({ groups: [{ id: "unit:a", name: "Sales", bots: 2 }], outside: 1 });
  const { text, isError } = await call({});
  expect(isError).toBeUndefined();
  expect(JSON.parse(text)).toMatchObject({ how: expect.stringContaining("by id"), operations: STUDIO_OPERATIONS_SCHEMA, groups: [{ id: "unit:a" }], outside: 1 });
  expect(apiResponse).toHaveBeenCalledWith("/api/internal/studio");
});

it("looks for what it is given, and changes only with a reason and operations", async () => {
  const looking = answered({ nodes: [], more: 0, unread: [] });
  expect(JSON.parse((await looking.call({ look: "caixa, bot:a" })).text)).toEqual({ nodes: [], more: 0, unread: [] });
  expect(looking.apiResponse).toHaveBeenCalledWith("/api/internal/studio?look=caixa%2C%20bot%3Aa");
  const operations = [{ op: "pause", node: "bot:a", paused: true }], changing = answered({ applied: true, requestId: "r", undoable: true, detail: "Paused." }, 201);
  const { text } = await changing.call({ reason: "Asked", operations }, "7");
  expect(text).toContain("Paused.");
  expect(text).toMatch(/undo/i);
  const [path, init] = changing.apiResponse.mock.calls[0]!;
  expect([path, init!.method, JSON.parse(init!.body!)]).toEqual(["/api/internal/studio", "POST", { fromBotId: "b", fromThreadId: "t", reason: "Asked", operations, callId: "7" }]);
  expect((await answered({ applied: true, already: true, undoable: false, detail: "Paused." }, 201).call({ reason: "Asked", operations })).text).toMatch(/already/i);
});

it("says a refusal as an error, with whom the name may be", async () => {
  const which = await answered({ error: "Say which.", code: "which", candidates: [{ id: "bot:a", name: "Ana" }] }, 409).call({ reason: "Asked", operations: [{ op: "pause", node: "Ana", paused: true }] });
  expect(which).toMatchObject({ isError: true, text: expect.stringMatching(/Say which\.[\s\S]*bot:a/) });
  expect(await answered({ error: "Nobody." }, 403).call({ look: "x" })).toEqual({ isError: true, text: "Nobody." });
});
