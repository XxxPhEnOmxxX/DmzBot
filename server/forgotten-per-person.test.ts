// What one person had forgotten blocks only their own memory and is never kept in clear.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DATA_DIR } from "./config.ts";
import { botMemoryUpdate } from "./memory-forget.ts";
import { createPersonPreference } from "./host/person-preference.ts";
import { isForgotten, planLearned, rememberForgotten } from "./profile-learned.ts";
import { passageMatcher } from "./memory-entries.ts";
import { ensureWorkspace } from "./workspace.ts";

const ANA = `forgetter--member-p_${"a".repeat(22)}`;
const BIA = `forgetter--member-p_${"b".repeat(22)}`;
const PHRASE = "quartzo lilás";
const forget = () => botMemoryUpdate(ANA, { action: "forget", oldText: PHRASE }, { source: "test", aboutMe: { forget: () => [] } });
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]);

describe("a forget in server mode", () => {
  it("blocks the fact for the person who asked, and for no one else", () => {
    ensureWorkspace(ANA);
    forget();
    expect(isForgotten(`Gosta de ${PHRASE}`, ANA)).toBe(true);
    expect(isForgotten(`Gosta de ${PHRASE}`, BIA)).toBe(false);
  });

  it("keeps the forgotten words in clear nowhere", () => {
    forget();
    expect(files(DATA_DIR).filter((file) => readFileSync(file, "utf8").toLowerCase().includes(PHRASE))).toEqual([]);
  });
});

describe("what a forget reaches", () => {
  afterEach(() => vi.unstubAllEnvs());
  const ROOM = "forgetter--room-g1";

  it("keeps the fact from being learned about that person again, and not about another", () => {
    forget();
    const plan = (person: string) => planLearned({ botId: "forgetter", botName: "F" }, [`Gosta de ${PHRASE}`], "", "2026-12-17", 1, person);
    expect(plan(`p_${"a".repeat(22)}`)).toEqual([]);
    expect(plan(`p_${"b".repeat(22)}`)).toHaveLength(1);
  });

  it("matches whole words only, however they are written, and short of the words it matches nothing", () => {
    forget();
    expect(isForgotten("O QUARTZO   Lilás, sempre", ANA)).toBe(true);
    expect(isForgotten("quartzo lilásico e sóquartzo lilás", ANA)).toBe(false);
    expect(isForgotten("quartzo", ANA)).toBe(false);
  });

  it("agrees with the plain matcher around punctuation, and knows a long passage by its beginning", () => {
    const room = "forgetter--room-boundaries";
    for (const passage of ["abc++", "(ana)", "café - leite", "d'água."]) {
      rememberForgotten(passage, passageMatcher(passage)!, room);
      for (const text of [passage, `x ${passage} y`, `x${passage}`, `${passage}x`, `"${passage}",`]) {
        expect([passage, text, isForgotten(text, room)]).toEqual([passage, text, passageMatcher(passage)!(text)]);
      }
    }
    const long = "um dois três quatro cinco seis sete oito nove dez";
    rememberForgotten(long, passageMatcher(long)!, room);
    expect(isForgotten(`antes ${long} depois`, room)).toBe(true);
    expect(isForgotten("um dois três quatro cinco seis sete oito e mais", room)).toBe(true);
    expect(isForgotten("um dois três quatro cinco seis sete", room)).toBe(false);
  });

  it("is the room's when the forget came from a room", () => {
    rememberForgotten("topázio azul", passageMatcher("topázio azul")!, ROOM);
    expect(isForgotten("o topázio azul", ROOM)).toBe(true);
    expect(isForgotten("o topázio azul", ANA)).toBe(false);
    expect(isForgotten("o topázio azul", "forgetter--room-g2")).toBe(false);
  });

  it("of the bot's own folder neither reads nor writes the single list in server mode", () => {
    rememberForgotten("ônix verde", passageMatcher("ônix verde")!, "forgetter");
    expect(isForgotten("ônix verde", "forgetter")).toBe(true);
    vi.stubEnv("DMZ_MODE", "server");
    expect(isForgotten("ônix verde", "forgetter")).toBe(false);
    rememberForgotten("jade rosa", passageMatcher("jade rosa")!, "forgetter");
    expect(isForgotten("jade rosa", "forgetter")).toBe(true);
    vi.unstubAllEnvs();
    expect(isForgotten("jade rosa", "forgetter")).toBe(false);
  });

  it("lifts for the person who says it again as a preference", () => {
    ensureWorkspace(ANA);
    forget();
    const preference = createPersonPreference({ team: true, aboutMe: { learn: () => 1 }, requester: () => `p_${"a".repeat(22)}`, userStarted: () => false, personName: () => "Ana" });
    preference.target({ threadId: "t", generation: "g" }, { id: "forgetter", name: "F" })!.save(`Gosto de ${PHRASE}`);
    expect(isForgotten(PHRASE, ANA)).toBe(false);
  });
});
