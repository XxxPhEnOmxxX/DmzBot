import { describe, expect, it } from "vitest";

import { createPrestartPerson, type PrestartPersonDeps } from "./prestart-person.ts";

const ANA = "p_ana", BIA = "p_bia", BOT = "bot";

function setup(overrides: Partial<PrestartPersonDeps> = {}) {
  const state = { active: new Set([ANA, BIA]), serves: new Set([ANA]), reads: true };
  const shape = createPrestartPerson({
    perPerson: true, audienceOf: (threadId) => `member:${threadId.split(":")[0]}`, privateTo: (threadId) => threadId.split(":")[0]!,
    active: (person) => state.active.has(person), view: () => ({ thread: () => state.reads, level: () => "chat" }),
    ownApps: (person) => state.serves.has(person), ...overrides,
  });
  return { state, shape };
}

describe("what a launch's shape says about a person's own apps", () => {
  it("differs for the same person between having their own apps served and not, and between two people", () => {
    const { state, shape } = setup();
    const served = shape(BOT, `${ANA}:1`);
    state.serves.delete(ANA);
    const lost = shape(BOT, `${ANA}:1`);
    expect(served).not.toBeNull();
    expect(lost).not.toBeNull();
    expect(lost).not.toEqual(served);
    expect(shape(BOT, `${BIA}:1`)).not.toEqual(lost);
  });

  it("is nothing for a person who is deactivated or who may no longer read the conversation", () => {
    const { state, shape } = setup();
    state.active.delete(ANA);
    expect(shape(BOT, `${ANA}:1`)).toBeNull();
    state.active.add(ANA);
    state.reads = false;
    expect(shape(BOT, `${ANA}:1`)).toBeNull();
  });

  it("asks the host's own answer about the person and the bot, each time", () => {
    const asked: string[] = [];
    const { shape } = setup({ ownApps: (person, botId) => { asked.push(`${person}/${botId}`); return true; } });
    shape(BOT, `${ANA}:1`);
    expect(asked).toEqual([`${ANA}/${BOT}`]);
  });

  it("adds nothing to a conversation nobody owns, and nothing in local mode", () => {
    const { shape } = setup({ privateTo: () => null });
    expect(shape(BOT, "team:1")).toEqual(["member:team"]);
    const local = createPrestartPerson({ perPerson: false, audienceOf: () => "team", privateTo: () => null, active: () => true, view: () => ({ thread: () => true, level: () => "chat" }) });
    expect(local(BOT, "x")).toEqual([]);
  });
});
