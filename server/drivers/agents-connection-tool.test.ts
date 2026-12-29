import { expect, it } from "vitest";

import type { ToolCallContext } from "./agents-call.ts";
import { callRequestConnectionTool } from "./agents-connection-tool.ts";

const context = (answer: { ok: boolean; body: object }, sent: unknown[]) => ({
  client: { api: async () => ({}), apiResponse: async (path: string, init: RequestInit) => { sent.push([path, JSON.parse(String(init.body))]); return { status: 200, ...answer }; } },
}) as unknown as ToolCallContext;

it("sends the item and the reason, and gives back what the server says", async () => {
  const sent: unknown[] = [];
  expect(await callRequestConnectionTool({ item: "images", reason: "a cover", more: 1 }, context({ ok: true, body: { text: "Asked." } }, sent))).toEqual({ text: "Asked." });
  expect(sent).toEqual([["/api/internal/connection-requests", { item: "images", reason: "a cover" }]]);
  expect(await callRequestConnectionTool({ item: "laser" }, context({ ok: false, body: { error: "Nothing here is called laser." } }, []))).toEqual({ text: "Nothing here is called laser.", isError: true });
});
