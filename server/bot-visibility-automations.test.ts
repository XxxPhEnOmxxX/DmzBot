// How much of one automation a person sees (ADR 0027, 2026-12-13-10): the facts VisibleSet gathers for automationView,
// and which of them already reach the lists.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { automationForViewer, routineForViewer, VisibleSet, type RoutineRef, type ThreadAudiences, type Viewer } from "./bot-visibility.ts";
import { readBotResponsibilityWith } from "./bot-responsibility.ts";

const bots = [
  { id: "helper", threadId: "t-common", tasks: [{ threadId: "t-anas" }], visibility: "everyone", unitId: "u1" },
  { id: "anas-own", threadId: "t-own", defaultBot: { person: "p_ana" } },
];
const groups = [
  { id: "open", threadId: "r-open", memberIds: ["helper"] },
  { id: "closed", threadId: "r-closed", memberIds: ["helper"], audienceFloor: ["someone@example.test"] },
];
const MARTA: Viewer = { kind: "member", email: "marta@example.test", person: "p_marta", manages: true };
const GINA: Viewer = { kind: "member", email: "gina@example.test", person: "p_gina" };

const set = (viewer: Viewer, more: Partial<ThreadAudiences> = {}) => new VisibleSet(bots as never, groups as never, viewer, undefined, {
  person: viewer.kind === "member" ? viewer.person! : null,
  of: (thread) => (thread === "t-anas" ? "m.p_ana" as never : undefined),
  routineHome: (routine) => (routine.resultsThreadId === "t-anas" ? "p_ana" : null),
  ...more,
});
const byAna = (more: Partial<RoutineRef> = {}): RoutineRef => ({ id: "a1", botId: "helper", createdBy: "p_ana", ...more });

beforeEach(() => readBotResponsibilityWith((id) => bots.find((bot) => bot.id === id), (person, unit) => person === "p_gina" && unit === "u1"));
afterEach(() => readBotResponsibilityWith(() => undefined, () => false));

describe("someone else's automation", () => {
  it("is a summary to who manages the bot, by permission or through its group", () => {
    for (const viewer of [MARTA, GINA]) {
      expect(set(viewer).automationLevel(byAna())).toBe("summary");
      expect(set(viewer).automationLevel(byAna({ resultsThreadId: "t-anas" }))).toBe("summary");
      expect(set(viewer).automationLevel(byAna({ sourceThreadId: "t-common" }))).toBe("summary");
    }
  });

  it("is nothing to them when born in another's private conversation or in a room they don't read", () => {
    expect(set(MARTA).automationLevel(byAna({ sourceThreadId: "t-anas" }))).toBe("none");
    expect(set(MARTA).automationLevel(byAna({ sourceThreadId: "r-closed" }))).toBe("none");
    expect(set(MARTA).automationShown(byAna({ sourceThreadId: "r-closed" }))).toBe(false);
    expect(set(MARTA).routineShown(byAna({ sourceThreadId: "r-closed" }))).toBe(false);
    expect(set(MARTA).automationLevel(byAna({ sourceThreadId: "r-open" }))).toBe("summary");
  });

  it("born in a conversation that is gone, with no audience kept, is its author's alone", () => {
    expect(set(MARTA).automationLevel(byAna({ sourceThreadId: "r-deleted" }))).toBe("none");
    expect(set({ ...MARTA, person: "p_ana" }).automationLevel(byAna({ sourceThreadId: "r-deleted" }))).toBe("full");
  });

  it("on another person's own DmzBot is nothing", () => {
    expect(set(MARTA).automationLevel(byAna({ botId: "anas-own" }))).toBe("none");
  });

  it("of a room is whole for who reads the room, and nothing for who doesn't", () => {
    expect(set(MARTA).automationLevel(byAna({ groupId: "open" }))).toBe("full");
    expect(set(MARTA).automationLevel(byAna({ groupId: "closed" }))).toBe("none");
    expect(set(MARTA, { roomGone: (id) => id === "gone" }).automationLevel(byAna({ groupId: "gone" }))).toBe("full");
  });
});

describe("what a list carries", () => {
  it("shows who only answers for the bot's group that it is there", () => {
    expect(set(GINA).automationShown(byAna())).toBe(true);
    expect(set(GINA).routineShown(byAna())).toBe(true);
  });

  // The follow-up still carries content, so it stays as it was until it answers each level (F6).
  it("keeps the follow-up from who only answers for the group", () => {
    expect(set(GINA).followedUp(byAna())).toBe(false);
    expect(set(MARTA).followedUp(byAna())).toBe(true);
  });

  it("a run stays its author's", () => {
    expect(set(MARTA).routineShown(byAna({ routineId: "a1" }))).toBe(false);
    expect(set({ ...MARTA, person: "p_ana" }).routineShown(byAna({ routineId: "a1" }))).toBe(true);
  });
});

describe("a summary names its author", () => {
  const names: Record<string, string> = { p_ana: "Ana Souza" };
  const nameOf = (person: string) => names[person] ?? null;
  const routine = { id: "a1", botId: "helper", createdBy: "p_ana", prompt: "PROMPT" };

  it("by the name they chose, on a routine and on an app event alike", () => {
    expect(routineForViewer(routine, set(MARTA, { nameOf }))).toMatchObject({ contentHidden: true, authorName: "Ana Souza" });
    expect(automationForViewer(routine, set(MARTA, { nameOf }))).toMatchObject({ authorName: "Ana Souza" });
  });

  it("with none, for one who chose none or is no longer in the directory", () => {
    expect(routineForViewer({ ...routine, createdBy: "p_gone" }, set(MARTA, { nameOf }))).not.toHaveProperty("authorName");
  });

  it("nothing on what is shown whole", () => {
    expect(routineForViewer(routine, set({ ...MARTA, person: "p_ana" }, { nameOf }))).not.toHaveProperty("authorName");
  });
});
