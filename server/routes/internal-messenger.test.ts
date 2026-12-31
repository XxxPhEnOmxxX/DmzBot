import { expect, it, vi } from "vitest";

import type { Transferred } from "../host/messenger-transfer.ts";
import type { TriggerSaid } from "../host/messenger-trigger-speech.ts";
import { callRoute } from "./call-route.ts";
import { createInternalMessengerRoutes } from "./internal-messenger.ts";

function world(result: Transferred = { ok: true, to: "Stock" }) {
  const transfer = vi.fn((_ask: unknown) => result), stop = vi.fn((_thread: string, _bot: string) => true);
  const matter = vi.fn((_thread: string, _bot: string, ask: { action: string }) => (ask.action === "report" ? { ok: true, text: "Told." } : { ok: false, text: "Nothing is open." }));
  let active = true;
  const post = (body: unknown, method = "POST", path = "/api/internal/messenger") => callRoute(createInternalMessengerRoutes({ transfer, stop, matter })({ botId: "sales", threadId: "t", active: () => active, readBody: async () => body }), { method, path, auth: { kind: "turn" } as never });
  return { transfer, stop, matter, post, over: () => { active = false; } };
}

it("passes the conversation of the turn on, as its bot, whatever else the call says", async () => {
  const { post, transfer } = world();
  expect(await post({ action: "transfer", to: "Stock" })).toMatchObject({ status: 200, body: { text: expect.stringContaining("Stock") } });
  expect(transfer).toHaveBeenCalledWith({ thread: "t", bot: "sales", to: "Stock", by: { bot: "sales" } });
  for (const body of [{ action: "transfer", to: "Stock", summary: true }, { action: "transfer" }, { action: "x" }, null]) expect((await post(body)).status, JSON.stringify(body)).toBe(400);
  expect(transfer).toHaveBeenCalledTimes(1);
});

it("tells the bot why not, and to whom it could", async () => {
  const said = async (result: Transferred) => { const { status, body } = await world(result).post({ action: "transfer", to: "x" }); return [status, (body as { error?: string; text?: string }).error ?? (body as { text: string }).text]; };
  expect(await said({ ok: false, why: "no-bot", others: ["Stock", "Billing"] })).toEqual([409, expect.stringContaining("Stock, Billing")]);
  expect(await said({ ok: false, why: "no-bot", others: [] })).toEqual([409, expect.stringContaining("no other bot")]);
  for (const why of ["not-here", "not-owner", "back-and-forth"] as const) expect((await said({ ok: false, why }))[0], why).toBe(409);
  expect((await said({ ok: false, why: "taken", by: "p_lia" }))[1], "no name of whoever has it").not.toContain("p_lia");
  expect(await said({ ok: true, asked: true })).toEqual([200, expect.stringContaining("asked")]);
});

it("stops the messages of this conversation alone", async () => {
  const { post, stop } = world();
  expect((await post({ action: "stop_messages" })).status).toBe(200);
  expect(stop).toHaveBeenCalledWith("t", "sales");
  stop.mockReturnValue(false);
  expect((await post({ action: "stop_messages" })).status).toBe(409);
  expect((await post({ action: "stop_messages", to: "Rui" })).status).toBe(400);
});

it("does nothing for a turn that is over, and is no other route", async () => {
  const { post, transfer, over } = world();
  expect((await post({}, "GET")).status).toBe(405);
  over();
  expect((await post({ action: "transfer", to: "Stock" })).status).toBe(401);
  expect(transfer).not.toHaveBeenCalled();
});

it("speaks in the group of the turn's trigger, never one the call names, and says why not", async () => {
  const say = vi.fn((_turn: unknown, _text: string): TriggerSaid => ({ ok: true }));
  const post = (body: unknown, deps: { say?: typeof say } = { say }) => callRoute(createInternalMessengerRoutes({ transfer: vi.fn(), stop: vi.fn(), matter: vi.fn(), ...deps })({ botId: "sales", threadId: "t", generation: "g", active: () => true, readBody: async () => body }), { method: "POST", path: "/api/internal/messenger", auth: { kind: "turn" } as never });
  expect((await post({ action: "speak", text: " On it. " })).status).toBe(200);
  expect(say).toHaveBeenCalledWith({ botId: "sales", threadId: "t", generation: "g" }, "On it.");
  for (const body of [{ action: "speak" }, { action: "speak", text: "" }, { action: "speak", text: "x", to: "conversation-2" }, { action: "speak", text: "x", group: "g2" }]) expect((await post(body)).status, JSON.stringify(body)).toBe(400);
  for (const why of ["mode", "quiet", "mandate", "limit", "saw-more", "unknown"] as const) {
    say.mockReturnValue({ ok: false, why });
    expect(await post({ action: "speak", text: "x" }), why).toMatchObject({ status: 409, body: { error: expect.stringContaining("Not sent") } });
  }
  expect((await post({ action: "speak", text: "x" }, {})).status).toBe(409);
});

it("hands a report, or that the message is of something else, to what holds the matter", async () => {
  const { post, matter } = world();
  expect(await post({ action: "report", text: "It arrived.", quote: "arrived" })).toMatchObject({ status: 200, body: { text: "Told." } });
  expect(await post({ action: "off_matter" })).toMatchObject({ status: 409, body: { error: "Nothing is open." } });
  expect(matter.mock.calls).toEqual([["t", "sales", { action: "report", text: "It arrived.", quote: "arrived" }], ["t", "sales", { action: "off_matter" }]]);
  expect((await post({ action: "report" })).status).toBe(400);
  await post({ action: "report", text: "Done.", quote: "ok", done: true, owes: false });
  expect(matter.mock.calls.at(-1)).toEqual(["t", "sales", { action: "report", text: "Done.", quote: "ok", done: true, owes: false }]);
  expect((await post({ action: "report", text: "Done.", done: "yes" })).status).toBe(400);
});

it("asks for what strangers left as the turn's own, and says when the turn may not", async () => {
  const left = vi.fn(async (_turn: unknown, ask: { action: string }) => (ask.action === "left_read" ? { ok: true, text: "Left." } : null));
  const post = (body: unknown, deps: { left?: typeof left } = { left }) => callRoute(createInternalMessengerRoutes({ transfer: vi.fn(), stop: vi.fn(), matter: vi.fn(), ...deps })({ botId: "own", threadId: "t", generation: "g", active: () => true, readBody: async () => body }), { method: "POST", path: "/api/internal/messenger", auth: { kind: "turn" } as never });
  expect(await post({ action: "left_read" })).toMatchObject({ status: 200, body: { text: "Left." } });
  expect(left).toHaveBeenCalledWith({ botId: "own", threadId: "t", generation: "g" }, { action: "left_read" });
  expect((await post({ action: "left_block", number: 2 })).status).toBe(409);
  expect((await post({ action: "left_read" }, {})).status).toBe(409);
  for (const body of [{ action: "left_read", owner: "p" }, { action: "left_block" }, { action: "left_ignore", number: 1.5 }, { action: "left_settings", every_hours: 0 }]) expect((await post(body)).status, JSON.stringify(body)).toBe(400);
});
