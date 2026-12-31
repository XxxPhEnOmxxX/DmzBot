// The room's memory in the turn gate (2026-12-17-28): whoever reads the room writes its layer, and every other layer still
// takes bots.manage of whoever asked and of the bot's owner.
import { describe, expect, it } from "vitest";

import { PERMISSIONS, type Permission } from "../../shared/identity/permissions.ts";
import { createInternalTurnGate } from "./internal-turn-gate.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", BIA = "p_bbbbbbbbbbbbbbbbbbbbbb", DIEGO = "p_dddddddddddddddddddddd", GONE = "p_gggggggggggggggggggggg";
const held: Record<string, readonly Permission[]> = { [ANA]: [], [BIA]: PERMISSIONS, [DIEGO]: [] };
const readers = new Set([ANA, BIA, GONE]);

const gate = createInternalTurnGate({ limits: () => ({ off: [], scope: undefined, computer: true }),
  people: { permissionsOf: (key) => (held[key] ? new Set(held[key]) : null) },
  bot: (id) => (id === "diegos" ? { reportsTo: DIEGO } : id === "gones" ? { reportsTo: GONE } : id === "nobodys" ? {} : undefined),
  body: { triggerKind: () => "webhook", settingNeeds: () => [], mcpServers: () => undefined, conversationOwner: () => null, ownBot: () => null, teamSkill: () => false, ownRoom: ({ threadId }) => (threadId === "office" ? "g-office" : null) },
  readsRoom: (person, groupId) => groupId === "g-office" && readers.has(person),
});
const write = (turn: { botId?: string; threadId?: string; actor?: string }, route = "memory", body: unknown = { action: "append", text: "A term" }) =>
  gate.refusal({ botId: "diegos", threadId: "office", ...turn }, "POST", `/api/internal/${route}`, async () => body);
const refused = expect.objectContaining({ code: "agent_permission" });

describe("a room's memory", () => {
  it("takes a note from a member who reads the room, without bots.manage of theirs or of the bot's owner", async () => {
    for (const botId of ["diegos", "nobodys"]) {
      expect(await write({ botId, actor: ANA })).toBeNull();
      expect(await write({ botId, actor: ANA }, "memory/log", { text: "A term" })).toBeNull();
    }
  });

  it("takes nothing from who does not read it, from nobody, or for a bot whose owner is gone", async () => {
    for (const turn of [{ actor: DIEGO }, { actor: GONE }, {}, { actor: ANA, botId: "gones" }]) {
      expect(await write(turn)).toEqual(refused);
      expect(await write(turn, "memory/log", { text: "A term" })).toEqual(refused);
    }
  });

  it("leaves every other layer and the team's memory with who manages bots", async () => {
    // The bot's common folder, another room's layer and anyone else's conversation.
    for (const threadId of ["hall", "other-room", "bias"]) {
      expect(await write({ threadId, actor: ANA })).toEqual(refused);
      expect(await write({ threadId, actor: ANA }, "memory/log", { text: "A term" })).toEqual(refused);
    }
    expect(await write({ actor: ANA }, "team-memory")).toEqual(refused);
  });
});
