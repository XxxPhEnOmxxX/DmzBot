// The reading that keeps memories also lists what was promised, in the same call (2026-12-27-81, P12).
import { describe, expect, it } from "vitest";

import { capturePrompt, parseCandidates, parseCommitments, type CaptureTurn } from "./memory-capture.ts";

const TODAY = "2026-12-28";
const turn: CaptureTurn = { person: "Até sexta eu mando a planilha", bot: "Combinado." }, room: CaptureTurn = { person: "", bot: "Ok.", room: [{ by: "person", name: "Person", text: "Até sexta eu mando" }] };
const prompt = (turns: CaptureTurn[][], commitments?: boolean[]) => capturePrompt({ botName: "Scout", conversations: turns, notebook: "", today: TODAY, ...(commitments ? { commitments } : {}) });

describe("asking for what was promised", () => {
  it("adds at most 400 bytes to the call, and nothing when it is not asked for", () => {
    const plain = prompt([[turn]]), asked = prompt([[turn]], [true]);
    expect(asked).toContain('"commitment"');
    expect(Buffer.byteLength(asked) - Buffer.byteLength(plain)).toBeLessThanOrEqual(400);
    expect(prompt([[turn]], [false])).toBe(plain);
  });
  it("is never asked of a group chat, and says which conversations it is of", () => {
    expect(prompt([[room]], [false])).not.toContain('"commitment"');
    const both = prompt([[turn], [room]], [true, false]);
    expect(both).toContain("conversation 1");
    expect(Buffer.byteLength(both) - Buffer.byteLength(prompt([[turn], [room]]))).toBeLessThanOrEqual(400);
  });
});

describe("reading what was promised", () => {
  const answer = JSON.stringify([
    { text: "The person lives in Pune", kind: "fact", evidence: "I live in Pune" },
    { commitment: "person", quote: " até sexta\n eu mando ", what: "Send it", due: "2027-01-01" },
    { commitment: "bot", quote: "Eu envio amanhã", what: "Send the summary", due: "2026-12-01", from: "2" },
    { commitment: "someone", quote: "x y", what: "z" }, { commitment: "person", quote: "", what: "z" }, { commitment: "person", quote: "x y" },
  ]);
  it("takes them apart from the memories of the same answer", () => {
    expect(parseCommitments(answer, TODAY)).toEqual([
      { by: "person", quote: "até sexta eu mando", what: "Send it", due: "2027-01-01" },
      { by: "bot", quote: "Eu envio amanhã", what: "Send the summary", from: 2 },
    ]);
    expect(parseCandidates(answer, TODAY).map(({ text }) => text)).toEqual(["The person lives in Pune"]);
  });
  it("reads nothing from an answer that is not a list", () => {
    expect(parseCommitments("Nothing.", TODAY)).toEqual([]);
    expect(parseCommitments("[null, 1]", TODAY)).toEqual([]);
  });
  it("keeps at most as many as the memories of a call", () => {
    expect(parseCommitments(JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ commitment: "person", quote: `vou ${i}`, what: "x" }))), TODAY)).toHaveLength(8);
  });
});
