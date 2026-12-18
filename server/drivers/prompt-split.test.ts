import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  deletePromptSplitReceipt,
  promptHalves,
  promptSplitFingerprints,
  readPromptSplitReceipt,
  splitSessionNote,
  splitSessionPrompt,
  volatileContextNote,
  withContextNote,
  writePromptSplitReceipt,
  volatileSectionChanges,
  volatileSectionPrints,
  volatileSectionsNote,
  volatileSectionsOf,
} from "./prompt-split.ts";
import type { PromptSplitReceipt } from "./prompt-split.ts";

describe("promptHalves", () => {
  it("reads the split only when a turn carries both halves", () => {
    expect(promptHalves({ system: "all", systemStable: "keep", systemVolatile: "swap" })).toEqual({
      stable: "keep",
      volatile: "swap",
      sections: null,
    });
    const swap = { id: "memory", label: "Memory", text: "swap" };
    expect(promptHalves({ system: "all", systemStable: "keep", systemVolatile: "swap", systemVolatileSections: [swap] }).sections).toEqual([swap]);
    expect(promptHalves({ system: "all" })).toEqual({ stable: null, volatile: "", sections: null });
    expect(promptHalves({ system: "all", systemStable: "keep" })).toEqual({ stable: null, volatile: "", sections: null });
    expect(promptHalves({ system: "all", systemVolatile: "swap" })).toEqual({ stable: null, volatile: "", sections: null });
  });
});

describe("volatileContextNote", () => {
  it("labels the current copy, announces a clearing, and stays quiet for never-set halves", () => {
    expect(volatileContextNote("Memory: likes quiet hours.", false))
      .toBe("Context from DmzBot updated since this conversation started; it replaces any earlier copy:\n\nMemory: likes quiet hours.");
    expect(volatileContextNote("  ", true)).toContain("have been cleared");
    expect(volatileContextNote("", false)).toBe("");
  });
});

describe("withContextNote", () => {
  it("prepends the note, keeps bare text bare, and passes through empty notes", () => {
    expect(withContextNote("note", "text")).toBe("note\n\ntext");
    expect(withContextNote("note", "")).toBe("note");
    expect(withContextNote("", "text")).toBe("text");
  });
});

describe("prompt-split receipts", () => {
  it("round-trips the halves a native session last carried", () => {
    const scope = "test-driver";
    const key = randomUUID();
    expect(readPromptSplitReceipt(scope, key)).toBeNull();
    const receipt = promptSplitFingerprints("stable rules", "memory");
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    expect(readPromptSplitReceipt(scope, randomUUID())).toBeNull();
  });

  it("round-trips the re-anchor turn counter and drops receipts on demand", () => {
    const scope = "test-driver";
    const key = randomUUID();
    const receipt = { ...promptSplitFingerprints("stable rules", "memory"), turnsSinceFull: 4 };
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    deletePromptSplitReceipt(scope, key);
    expect(readPromptSplitReceipt(scope, key)).toBeNull();
    deletePromptSplitReceipt(scope, key);
    deletePromptSplitReceipt(scope, randomUUID());
  });

  it("round-trips the last reported context size and drops invalid values", () => {
    const scope = "test-driver";
    const key = randomUUID();
    const receipt = { ...promptSplitFingerprints("stable rules", "memory"), lastUsed: 167218 };
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    for (const invalid of [0, -4096, "167218", null, undefined]) {
      writePromptSplitReceipt(scope, key, { ...receipt, lastUsed: invalid } as unknown as PromptSplitReceipt);
      expect(readPromptSplitReceipt(scope, key)?.lastUsed).toBeUndefined();
    }
    deletePromptSplitReceipt(scope, key);
  });

  it("retains the context high-water mark separately from the final report", () => {
    const scope = "test-driver";
    const key = randomUUID();
    const receipt = { ...promptSplitFingerprints("stable rules", "memory"), lastUsed: 75000, peakUsed: 100000 };
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    for (const invalid of [0, -4096, "100000", null, undefined]) {
      writePromptSplitReceipt(scope, key, { ...receipt, peakUsed: invalid } as unknown as PromptSplitReceipt);
      expect(readPromptSplitReceipt(scope, key)?.peakUsed).toBeUndefined();
    }
    deletePromptSplitReceipt(scope, key);
  });
});

describe("splitSessionPrompt", () => {
  const fullSystem = "stable rules.\n\nmemory";

  it("delivers the full prompt to an untracked session, then sends later turns bare", () => {
    const first = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    expect(first.text).toBe(fullSystem + "\n\nfirst");
    const second = splitSessionPrompt("stable rules.", "memory", first.receipt, fullSystem, "second");
    expect(second.text).toBe("second");
  });

  it("rides a changed volatile half as a labelled note", () => {
    const first = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    const second = splitSessionPrompt("stable rules.", "moved to Toronto", first.receipt, fullSystem, "second");
    expect(second.text).toBe(
      "Context from DmzBot updated since this conversation started; it replaces any earlier copy:\n\nmoved to Toronto\n\nsecond",
    );
  });

  it("announces a cleared volatile half once", () => {
    const first = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    const cleared = splitSessionPrompt("stable rules.", "", first.receipt, fullSystem, "cleared");
    expect(cleared.text).toContain("have been cleared");
    const still = splitSessionPrompt("stable rules.", "", cleared.receipt, fullSystem, "still");
    expect(still.text).toBe("still");
  });

  it("redelivers an unchanged volatile half on a turn that carries its own mention context", () => {
    const first = splitSessionPrompt("stable rules.", "Tagged: @Testy", null, fullSystem, "first");
    const untagged = splitSessionPrompt("stable rules.", "Tagged: @Testy", first.receipt, fullSystem, "untagged");
    expect(untagged.text).toBe("untagged");
    const tagged = splitSessionPrompt("stable rules.", "Tagged: @Testy", first.receipt, fullSystem, "tagged", true);
    expect(tagged.text).toContain("replaces any earlier copy");
    expect(tagged.text).toContain("Tagged: @Testy");
    expect(tagged.text.endsWith("tagged")).toBe(true);
  });

  it("re-delivers the full prompt when the stable half changes", () => {
    const first = splitSessionPrompt("old rules.", "memory", null, fullSystem, "first");
    const second = splitSessionPrompt("new rules.", "memory", first.receipt, "new rules.\n\nmemory", "second");
    expect(second.text).toBe("new rules.\n\nmemory\n\nsecond");
  });

  it("re-anchors the full prompt after the requested run of bare turns", () => {
    let state = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first", false, 3);
    expect(state.text).toBe(fullSystem + "\n\nfirst");
    expect(state.receipt.turnsSinceFull).toBe(0);
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "second", false, 3);
    expect(state.text).toBe("second");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "third", false, 3);
    expect(state.text).toBe("third");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "fourth", false, 3);
    expect(state.text).toBe("fourth");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "fifth", false, 3);
    expect(state.text).toBe(fullSystem + "\n\nfifth");
    expect(state.receipt.turnsSinceFull).toBe(0);
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "sixth", false, 3);
    expect(state.text).toBe("sixth");
  });

  it("never re-anchors unless the caller opts in", () => {
    let state = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    for (let turn = 2; turn <= 20; turn++) {
      state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "turn " + turn);
      expect(state.text).toBe("turn " + turn);
    }
  });

  it("counts a legacy receipt without a turn counter from zero", () => {
    const legacy = promptSplitFingerprints("stable rules.", "memory");
    let state = splitSessionPrompt("stable rules.", "memory", legacy, fullSystem, "first", false, 1);
    expect(state.text).toBe("first");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "second", false, 1);
    expect(state.text).toBe(fullSystem + "\n\nsecond");
  });
});

describe("splitSessionNote", () => {
  it("sends the whole volatile half where the full prompt would go, then only its changes", () => {
    const first = splitSessionNote("stable rules.", "memory", null);
    expect(first.note).toBe(volatileContextNote("memory", false));
    const same = splitSessionNote("stable rules.", "memory", first.receipt);
    expect(same.note).toBe("");
    const moved = splitSessionNote("stable rules.", "moved to Toronto", same.receipt);
    expect(moved.note).toBe(volatileContextNote("moved to Toronto", true));
    const revised = splitSessionNote("revised rules.", "moved to Toronto", moved.receipt);
    expect(revised.note).toBe(volatileContextNote("moved to Toronto", false));
    expect(revised.receipt.turnsSinceFull).toBe(0);
  });

  it("keeps the receipt splitSessionPrompt would keep, so a session can move between the two", () => {
    const previous = splitSessionPrompt("stable rules.", "memory", null, "stable rules.\n\nmemory", "first").receipt;
    expect(splitSessionNote("stable rules.", "memory", previous, true, 8))
      .toEqual({ note: volatileContextNote("memory", true), receipt: splitSessionPrompt("stable rules.", "memory", previous, "", "", true, 8).receipt });
  });

  it("has no note for a session with no volatile half", () => {
    expect(splitSessionNote("stable rules.", "", null).note).toBe("");
  });
});

it("tells a session that holds the stable half that the volatile half was cleared when a changed stable half resends it empty", () => {
  const previous = promptSplitFingerprints("stable one", "the open task");
  expect(splitSessionNote("stable two", "", previous).note).toContain("have been cleared");
  expect(splitSessionNote("stable two", "", promptSplitFingerprints("stable one", "")).note).toBe("");
});

describe("volatile sections", () => {
  const availability = { id: "availability", label: "Team availability", text: "\n\nAda is free." };
  const mentions = { id: "mentions", label: "Mentions", text: "\n\nTagged: @Testy" };
  const memory = { id: "memory", label: "Memory", text: "\n\nLikes tea." };

  it("names only the sections that changed, each as the new copy of its part", () => {
    const held = volatileSectionPrints([availability, mentions, memory]);
    const changes = volatileSectionChanges([{ ...availability, text: "\n\nAda is busy." }, mentions, memory], held);
    expect(changes.changed.map((section) => section.id)).toEqual(["availability"]);
    expect(changes.withdrawn).toEqual([]);
    const note = volatileSectionsNote(changes);
    expect(note).toContain("Team availability");
    expect(note).toContain("Ada is busy.");
    expect(note).toContain("replaces");
    expect(note).not.toContain("Tagged: @Testy");
    expect(note).not.toContain("Likes tea.");
  });

  it("says nothing when no section changed, and resends the mentions of a tagged turn alone", () => {
    const held = volatileSectionPrints([availability, mentions, memory]);
    expect(volatileSectionsNote(volatileSectionChanges([availability, mentions, memory], held))).toBe("");
    const tagged = volatileSectionChanges([availability, mentions, memory], held, ["mentions"]);
    expect(tagged.changed.map((section) => section.id)).toEqual(["mentions"]);
  });

  it("announces a section taken out by its label, and sends a new one whole", () => {
    const held = volatileSectionPrints([availability, mentions, memory]);
    const plan = { id: "plan", label: "Plan", text: "\n\nStep 1." };
    const changes = volatileSectionChanges([availability, memory, plan], held);
    expect(changes.changed.map((section) => section.id)).toEqual(["plan"]);
    expect(changes.withdrawn).toEqual(["Mentions"]);
    const note = volatileSectionsNote(changes);
    expect(note).toContain("Step 1.");
    expect(note).toMatch(/no longer[^\n]*Mentions/i);
  });

  it("uses the sections only when they make up the volatile half the turn carries", () => {
    expect(volatileSectionsOf({ systemVolatile: availability.text + mentions.text, systemVolatileSections: [availability, mentions] })).toEqual([availability, mentions]);
    expect(volatileSectionsOf({ systemVolatile: availability.text, systemVolatileSections: [availability, mentions] })).toBeNull();
    expect(volatileSectionsOf({ systemVolatile: availability.text })).toBeNull();
  });
});

describe("split prompts by volatile section", () => {
  const availability = (who: string) => ({ id: "availability", label: "Team availability", text: `\n\n${who}` });
  const mentions = { id: "mentions", label: "Mentions", text: "\n\nTagged: @Testy" };
  const memory = { id: "memory", label: "Memory", text: "\n\nlikes tea" };
  const volatile = (sections: ReadonlyArray<{ text: string }>) => sections.map((section) => section.text).join("");
  const note = (sections: Parameters<typeof volatileSectionPrints>[0], previous: PromptSplitReceipt | null, tagged = false) =>
    splitSessionNote("stable rules.", volatile(sections), previous, tagged, 0, sections);

  it("sends the whole half first, then only the changed sections, the mentions of a tagged turn and a withdrawn notice", () => {
    const first = note([availability("Ada is free"), mentions, memory], null);
    for (const part of ["Ada is free", "Tagged: @Testy", "likes tea"]) expect(first.note).toContain(part);
    expect(first.receipt.sections).toEqual(volatileSectionPrints([availability("Ada is free"), mentions, memory]));
    const changed = note([availability("Ada is busy"), mentions, memory], first.receipt);
    expect(changed.note).toContain("Ada is busy");
    expect(changed.note).not.toContain("Tagged: @Testy");
    expect(changed.note).not.toContain("likes tea");
    expect(note([availability("Ada is busy"), mentions, memory], changed.receipt).note).toBe("");
    const tagged = note([availability("Ada is busy"), mentions, memory], changed.receipt, true);
    expect(tagged.note).toContain("Tagged: @Testy");
    expect(tagged.note).not.toContain("Ada is busy");
    const withdrawn = note([availability("Ada is busy"), mentions], changed.receipt);
    expect(withdrawn.note).toMatch(/no longer[^\n]*Memory/i);
    expect(withdrawn.note).not.toContain("Ada is busy");
  });

  it("takes a receipt without sections as absent: the whole prompt once, then by section", () => {
    const sections = [availability("Ada is free"), mentions];
    const old = promptSplitFingerprints("stable rules.", volatile(sections));
    const full = splitSessionPrompt("stable rules.", volatile(sections), old, "stable rules." + volatile(sections), "hi", false, 0, sections);
    expect(full.text).toBe("stable rules." + volatile(sections) + "\n\nhi");
    expect(full.receipt.sections).toBeDefined();
    expect(splitSessionPrompt("stable rules.", volatile(sections), full.receipt, "unused", "again", false, 0, sections).text).toBe("again");
  });

  it("keeps the whole-half comparison for a turn without the section list", () => {
    const first = note([availability("Ada is free"), mentions], null);
    const whole = splitSessionNote("stable rules.", volatile([availability("Ada is busy"), mentions]), first.receipt);
    expect(whole.note).toContain("replaces any earlier copy");
    for (const part of ["Ada is busy", "Tagged: @Testy"]) expect(whole.note).toContain(part);
    expect(whole.receipt.sections).toBeUndefined();
  });

  it("round-trips the section prints in a receipt", () => {
    const scope = `test-${randomUUID()}`;
    const receipt = { ...promptSplitFingerprints("s", "v"), sections: volatileSectionPrints([mentions]) };
    writePromptSplitReceipt(scope, "k", receipt);
    expect(readPromptSplitReceipt(scope, "k")).toEqual(receipt);
    deletePromptSplitReceipt(scope, "k");
  });
});
