// After a forget, undoing a memory change never brings the words back (2026-12-17-13, step 1).
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { botMemoryUpdate } from "./memory-forget.ts";
import { flushMemoryJournal, journalMemoryWrite, readMemoryJournal, recordMemoryChange, revertMemoryChange } from "./memory-journal.ts";
import { ensureWorkspace, readMemoryText, workspaceDir } from "./workspace.ts";

const ANA = `undoer--member-p_${"a".repeat(22)}`;
const PHRASE = "quartzo lilás";
const forget = () => botMemoryUpdate(ANA, { action: "forget", oldText: PHRASE }, { source: "test", aboutMe: { forget: () => [] } });

describe("undo after a forget", () => {
  it("is not undone by reverting an earlier memory change", async () => {
    ensureWorkspace(ANA);
    journalMemoryWrite(ANA, "MEMORY.md", `- Pedra favorita: ${PHRASE}\n`, { actor: "bot", via: "test" });
    journalMemoryWrite(ANA, "MEMORY.md", `- Pedra favorita: ${PHRASE}\n- Outra nota\n`, { actor: "bot", via: "test" });
    await flushMemoryJournal(ANA);
    forget();
    await flushMemoryJournal(ANA);
    expect(readMemoryJournal(ANA).every((entry) => !entry.canRevert && !entry.diff.includes(PHRASE))).toBe(true);
    revertMemoryChange(ANA, readMemoryJournal(ANA)[0]!.id);
    expect(readMemoryText(join(workspaceDir(ANA), "MEMORY.md"))).not.toContain(PHRASE);
  });

  it("leaves the bot's common history as it was when it came from a person's conversation", async () => {
    ensureWorkspace("undoer");
    journalMemoryWrite("undoer", "MEMORY.md", `- ${PHRASE}\n`, { actor: "bot", via: "test" });
    journalMemoryWrite("undoer", "MEMORY.md", `- ${PHRASE}\n- Outra\n`, { actor: "bot", via: "test" });
    await flushMemoryJournal("undoer");
    const before = readMemoryJournal("undoer");
    forget();
    await flushMemoryJournal("undoer");
    expect(readMemoryJournal("undoer")).toEqual(before);
    expect(revertMemoryChange("undoer", before[0]!.id).ok).toBe(true);
  });

  it("strips a row recorded after it, as the turn's own diff is", async () => {
    ensureWorkspace(ANA);
    forget();
    const row = recordMemoryChange(ANA, { path: "MEMORY.md", actor: "bot", via: "turn", before: `- ${PHRASE}\n`, after: "- Outra\n" })!;
    await flushMemoryJournal(ANA);
    expect(row).toMatchObject({ before: null, diff: "", canRevert: false });
  });
});
