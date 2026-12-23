// Which layers the upkeep reaches, and which saved captures still go back (2026-12-16-15).
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { BOT_MANAGERS_KEY, layerId, memberAudience, roomAudience, type Audience } from "./audience.ts";
import { createMemoryLayers, type LayerPerson } from "./memory-layers.ts";
import { WORKSPACES_DIR } from "./workspace.ts";

const BOT = "shared-bot";
const ANA = layerId(BOT, memberAudience("p_ana"));
const DIEGO = layerId(BOT, memberAudience("p_diego"));
const HALL = layerId(BOT, roomAudience("hall"));
const people = new Map<string, LayerPerson>();
let audience: Audience;
let seen: boolean;
let reads: boolean;
let rooms: Set<string>;

const layers = (server = true) => createMemoryLayers({
  people: server ? { byKey: (key) => people.get(key) ?? null } : null,
  audienceOf: () => audience,
  sees: () => seen,
  reads: (person) => person.key !== "p_diego" || reads,
  roomExists: (id) => rooms.has(id),
});

describe("a bot's memory layers", () => {
  beforeEach(() => {
    rmSync(WORKSPACES_DIR, { recursive: true, force: true });
    for (const key of ["p_ana", "p_diego"]) people.set(key, { key, email: `${key}@example.test`, state: "active" });
    audience = memberAudience("p_ana");
    seen = true;
    reads = true;
    rooms = new Set(["hall"]);
    for (const id of [BOT, ANA, DIEGO, HALL, `${BOT}-two--member-p_ana`, layerId(BOT, memberAudience(BOT_MANAGERS_KEY))]) mkdirSync(join(WORKSPACES_DIR, id), { recursive: true });
  });

  it("lists this bot's layers of active people and existing rooms", () => {
    expect(layers().of(BOT)).toEqual([ANA, DIEGO, HALL]);
    people.get("p_diego")!.state = "disabled";
    rooms.clear();
    expect(layers().of(BOT)).toEqual([ANA]);
    expect(layers(false).of(BOT)).toEqual([]);
  });

  it("keeps no long-term memory of a subject's conversation: not tidied, not captured, not put back", () => {
    const subject = layerId(BOT, "subject:t-1");
    mkdirSync(join(WORKSPACES_DIR, subject), { recursive: true });
    audience = "subject:t-1";
    expect(layers().of(BOT)).toEqual([ANA, DIEGO, HALL]);
    expect(layers().takes(subject, "t-1")).toBe(false);
    expect(layers().restored(subject, "t-1")).toBeNull();
  });

  it("leaves out the layer of an active person who no longer has the bot", () => {
    reads = false;
    expect(layers().of(BOT)).toEqual([ANA, HALL]);
  });

  it("takes a conversation's words only while its person is active and sees it, and leaves other layers alone", () => {
    expect(layers().takes(ANA, "t")).toBe(true);
    seen = false;
    expect(layers().takes(ANA, "t")).toBe(false);
    seen = true;
    people.get("p_ana")!.state = "disabled";
    expect(layers().takes(ANA, "t")).toBe(false);
    seen = false;
    for (const other of [BOT, HALL, layerId(BOT, memberAudience(BOT_MANAGERS_KEY))]) expect(layers().takes(other, "t")).toBe(true);
  });

  it("gives a saved capture back to its bot only while the conversation still feeds that layer", () => {
    expect(layers().restored(ANA, "t")).toBe(BOT);
    expect(layers().restored(DIEGO, "t")).toBeNull();
    seen = false;
    expect(layers().restored(ANA, "t")).toBeNull();
    seen = true;
    people.get("p_ana")!.state = "disabled";
    expect(layers().restored(ANA, "t")).toBeNull();
    audience = roomAudience("hall");
    expect(layers().restored(HALL, "t")).toBe(BOT);
    expect(layers().restored(ANA, "t")).toBeNull();
    expect(layers(false).restored(BOT, "t")).toBe(BOT);
  });
});
