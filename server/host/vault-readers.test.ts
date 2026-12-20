// Which saved secrets a conversation reads when each person's are their own (2026-12-17-34).
import { describe, expect, it } from "vitest";

import { memberAudience, roomAudience, type Audience } from "../audience.ts";
import { createVaultReaders } from "./vault-readers.ts";

const ANA = `p_${"a".repeat(22)}`;
const BIA = `p_${"b".repeat(22)}`;
const AUDIENCES: Record<string, Audience> = { "ana-chat": memberAudience(ANA), room: roomAudience("g1"), shared: "team" };
const readers = (actors: Record<string, string | null> = {}) =>
  createVaultReaders({ audienceOf: (threadId) => AUDIENCES[threadId]!, personOf: () => ANA, actorOf: (threadId) => actors[threadId] });

describe("vault readers", () => {
  it("reads a person's own in their private chat, between turns and in a turn they asked for", () => {
    expect(readers().turn("ana-chat")).toEqual({ person: ANA, team: true });
    expect(readers({ "ana-chat": ANA }).turn("ana-chat")).toEqual({ person: ANA, team: true });
  });

  it("reads only the company's in a room, a shared conversation, and a turn nobody or another person asked for", () => {
    expect(readers().turn("room").person).toBeNull();
    expect(readers().turn("shared").person).toBeNull();
    // A routine with no author, and one another person wrote, though it reports in her chat.
    expect(readers({ "ana-chat": null }).turn("ana-chat").person).toBeNull();
    expect(readers({ "ana-chat": BIA }).turn("ana-chat").person).toBeNull();
  });

  it("keeps a card saved in a private chat as that person's, whoever the running turn is for", () => {
    expect(readers({ "ana-chat": BIA }).keeper("ana-chat")).toBe(ANA);
    expect(readers().keeper("room")).toBeNull();
  });
});
