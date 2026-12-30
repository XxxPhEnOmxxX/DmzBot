import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "./system-prompt.ts";
import { bundledSkillParts, type BundledSkill } from "./skill-library.ts";
import { createTurnMeasures } from "./turn-measure.ts";

const timing = (turnId: string, start?: Record<string, unknown>) => ({ turnId, ...(start ? { start } : {}) }) as never;
const skill = { manifest: { id: "dashboards", version: "1", defaultEnabled: true, requiredCapabilities: [], triggerTerms: ["dashboard"], description: "d" }, instructions: "PRIVATE SKILL BODY", directory: "/skills/dashboards" } as unknown as BundledSkill;
const prompt = () => buildSystemPrompt("You are Ana. PRIVATE PERSONA", "PRIVATE SOUL ção", [
  { id: "memory", label: "Memory", text: "\nPRIVATE MEMORY" },
  { id: "empty", label: "Empty", text: "" },
  ...bundledSkillParts({ agents: false, toolScope: undefined, skills: [skill], capabilities: [], notConnected: undefined, texts: ["a dashboard"], botNames: [], includeRoot: false }),
], undefined, {});

describe("turn measures", () => {
  it("gives each section's bytes and digest, summing to the prompt bytes, and no text", () => {
    const measures = createTurnMeasures(() => []);
    const built = prompt();
    measures.note("t", built, "low");
    const row = measures.take("t", "turn-1");
    expect(row.promptBytes).toEqual({ stable: Buffer.byteLength(built.stable), volatile: Buffer.byteLength(built.volatile) });
    const sections = Object.entries(row.sections!);
    expect(sections.map(([id]) => id)).toEqual(built.sections.map((section) => section.id));
    expect(sections.reduce((n, [, [bytes]]) => n + bytes, 0)).toBe(row.promptBytes!.stable + row.promptBytes!.volatile);
    for (const [, [, digest]] of sections) expect(digest).toMatch(/^[0-9a-f]{8}$/);
    expect(row.effort).toBe("low");
    expect(row.skills).toEqual(["dashboards"]);
    expect(JSON.stringify(row)).not.toContain("PRIVATE");
  });

  it("copies how the engine started and the first token times from that turn's timing", () => {
    const measures = createTurnMeasures((threadId) => threadId === "t"
      ? [timing("turn-0", { how: "cold", firstToken: 9 }), timing("turn-1", { how: "warm", driver: 3, firstToken: 40, sendToFirstToken: 90 })]
      : []);
    measures.note("t", prompt());
    expect(measures.take("t", "turn-1").start).toEqual({ how: "warm", firstTokenMs: 40, sendToFirstTokenMs: 90 });
    expect(measures.take("t", "turn-2")).not.toHaveProperty("start");
  });

  it("is given once, and a turn with no prompt still gets its start", () => {
    const measures = createTurnMeasures(() => [timing("turn-1", { how: "cold" })]);
    measures.note("t", prompt());
    measures.take("t", "turn-9");
    expect(measures.take("t", "turn-1")).toEqual({ start: { how: "cold" } });
  });
});
