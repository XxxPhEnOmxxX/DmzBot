// A person does not create or open a computer for a bot nobody connected one to (2026-12-27-89): the machine would give
// the bot nothing. Putting one to sleep or deleting it stays open, so a machine left behind can still be taken away.
import { describe, expect, it } from "vitest";

import { api, useIndexServer } from "./testing/index-fixture.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

useIndexServer();

const KEY = "serverError.computer.connectFirst";
const botWith = async (body: object) => (await api("POST", "/api/bots", { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, requireAvailableModel: true, ...body })).body.bot as { id: string };

describe("a bot with no computer connected", () => {
  it("has none created, joined, run or pictured for it, and can still have one put away", async () => {
    const bot = await botWith({});
    for (const action of ["provision", "join", "exec", "screenshot", "recovery"]) {
      const answer = await api("POST", `/api/bots/${bot.id}/computer/${action}`, { action: "restart" });
      expect([action, answer.status, answer.body.errorKey]).toEqual([action, 409, KEY]);
    }
    for (const action of ["sleep", "remove"]) {
      expect((await api("POST", `/api/bots/${bot.id}/computer/${action}`, {})).body.errorKey).not.toBe(KEY);
    }
  });

  it("goes on to the computer's own answer once one is connected", async () => {
    const bot = await botWith(withOnly({}, "computer"));
    expect((await api("POST", `/api/bots/${bot.id}/computer/provision`, {})).body.errorKey).not.toBe(KEY);
  });
});
