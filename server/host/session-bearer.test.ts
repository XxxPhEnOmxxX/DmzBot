import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { SessionCredentials } from "../engine-prestart.ts";
import { sessionBearer, turnRecordOf } from "./session-bearer.ts";
import { createTurnActors } from "./turn-actor.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa";
const BETO = "p_bbbbbbbbbbbbbbbbbbbbbb";

/** One room, whose turns each answer one person's line; null: a turn nobody asked for. */
function room(enabled: boolean) {
  const lines: { id: string; role: string; sender: { id: string } }[] = [];
  const actors = createTurnActors({ enabled, lines: () => lines, root: () => undefined, handedFor: () => undefined });
  const credentials: SessionCredentials = new Map();
  let turns = 0;
  return {
    credentials,
    turn(person: string | null, { approval = "full", kind = "agents" } = {}): string {
      const id = `turn-${++turns}`;
      if (person) lines.push({ id: `line-${turns}`, role: "user", sender: { id: person } });
      actors.roomTurn("room", id, person ? { openingMessageId: `line-${turns}` } : undefined);
      const actor = actors.turnActorOf("room", id);
      return sessionBearer(credentials, { threadId: "room", botId: "bot", kind, generation: id, depth: turns, skillAuthoring: turns % 2 === 0, ...(actor ? { actor } : {}) }, approval);
    },
  };
}

describe("a conversation's bearer from turn to turn", () => {
  it("differs between turns of different people in server mode", () => {
    const { turn } = room(true);
    expect(turn(BETO)).not.toBe(turn(ANA));
  });

  it("is the same whoever asked in local mode", () => {
    const { turn } = room(false);
    const first = turn(ANA);
    expect([turn(BETO), turn(null), turn(ANA)]).toEqual([first, first, first]);
  });

  it("stays while the same person asks, whatever else changes from turn to turn", () => {
    const { turn } = room(true);
    const first = turn(ANA);
    expect([turn(ANA), turn(ANA)]).toEqual([first, first]);
    expect(turn(ANA, { approval: "ask" })).not.toBe(first);
  });

  it("is nobody's own when nobody asked, and stays while nobody does", () => {
    const { turn } = room(true);
    const hers = turn(ANA), nobodys = turn(null);
    expect(nobodys).not.toBe(hers);
    expect(turn(null)).toBe(nobodys);
  });

  it("is a new one when a person asks again after someone else, so what their earlier turn left running stays refused", () => {
    const { turn, credentials } = room(true);
    const first = turn(ANA);
    turn(BETO);
    expect(turn(ANA)).not.toBe(first);
    expect([...credentials.get("room")!.keys()]).toEqual(["bot agents"]);
  });
});

describe("what the server keeps behind a bearer", () => {
  it("names whoever asked, except behind the bearer of the engine's hooks", () => {
    const capability = { botId: "bot", threadId: "room", kind: "agents", actor: ANA };
    expect(turnRecordOf(capability)).toEqual(capability);
    expect(turnRecordOf({ ...capability, kind: "hooks" })).toEqual({ botId: "bot", threadId: "room", kind: "hooks" });
  });

  it("is what the server writes down for every bearer it mints", () => {
    // The hooks bearer opens one route, whose kind check answers first, so no request shows this from outside.
    const index = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    expect([...index.matchAll(/internalCapabilities\.set\(token, \{\s*([^\n]+?),\r?\n/g)].map((hit) => hit[1])).toEqual(["...turnRecordOf(capability)"]);
    expect(index.split("internalCapabilities.set(").length - 1).toBe(1);
  });

  it("keeps the hooks bearers of two people apart all the same", () => {
    const { turn } = room(true);
    expect(turn(BETO, { kind: "hooks" })).not.toBe(turn(ANA, { kind: "hooks" }));
  });
});
