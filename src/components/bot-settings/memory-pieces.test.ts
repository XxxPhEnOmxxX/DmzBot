// Pieces of the memory screen that stay when its old section goes (2026-12-27-87): the Studio's Memory node draws them.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { MemoryJournalRow } from "@/lib/memory";

const { LendingReviewNotice } = await import("./LendingReviewNotice");
const { ConflictNotice } = await import("./MemoryEditor");
const { MemoryJournalList } = await import("./MemoryJournalList");

// renderToStaticMarkup HTML-escapes quotes and apostrophes; decode before comparing against plain-text fixtures.
function render(element: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(element).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
}

describe("ConflictNotice", () => {
  it("names the bot, promises nothing was saved, and offers both ways out", () => {
    const markup = render(createElement(ConflictNotice, { botName: "Scout", busy: false, onReload: vi.fn(), onOverwrite: vi.fn() }));
    expect(markup).toContain("Scout changed this file while you were editing.");
    expect(markup).toContain("Nothing has been saved.");
    expect(markup).toContain(">Reload<");
    expect(markup).toContain(">Overwrite with mine<");
  });
});

describe("MemoryJournalList", () => {
  const now = Date.UTC(2026, 8, 10, 12, 0, 0);
  const rows: MemoryJournalRow[] = [
    {
      id: "r1",
      at: now - 3 * 60_000,
      botId: "b1",
      path: "MEMORY.md",
      actor: "bot",
      via: "turn",
      threadId: "t1",
      threadTitle: "Follow-up",
      kind: "edited",
      beforeHash: "a",
      afterHash: "b",
      diff: "--- a/MEMORY.md\n+++ b/MEMORY.md\n@@ -1,0 +1,2 @@\n+one\n+two",
      added: 2,
      removed: 0,
      canRevert: true,
    },
    {
      id: "r2",
      at: now - 26 * 3_600_000,
      botId: "b1",
      path: "memory/keys.md",
      actor: "bot",
      via: "turn",
      kind: "edited",
      beforeHash: "c",
      afterHash: "d",
      diff: "",
      added: 1,
      removed: 1,
      canRevert: false,
      revertUnavailableReason: "The earlier version contained sensitive text that was hidden, so it cannot be restored exactly.",
    },
  ];

  it("shows Loading… and the empty state", () => {
    expect(render(createElement(MemoryJournalList, { rows: null, botName: "Scout", reverting: null, onRevert: vi.fn() }))).toContain("Loading…");
    expect(render(createElement(MemoryJournalList, { rows: [], botName: "Scout", reverting: null, onRevert: vi.fn() }))).toContain("No changes recorded yet.");
  });

  it("reads each row as a sentence with the chat it came from, and offers Undo", () => {
    const markup = render(createElement(MemoryJournalList, { rows, botName: "Scout", reverting: null, onRevert: vi.fn(), now }));
    expect(markup).toContain("Scout added 2 lines to MEMORY.md");
    expect(markup).toContain("3 minutes ago");
    expect(markup).toContain("from chat “Follow-up”");
    expect(markup).toContain("+2 −0 · show what changed");
    expect(markup).toContain("+one");
    expect(markup.match(/>Undo</g)).toHaveLength(1);
    expect(markup).toContain("Can't undo");
    expect(markup).toContain("sensitive text that was hidden");
    expect(markup).toContain("Scout rewrote 1 line in the keys topic");
    expect(markup).toContain("yesterday");
  });

  it("credits no reader with an outside edit, and counts no lines where the text before it was never kept", () => {
    const outside: MemoryJournalRow = { ...rows[0]!, actor: "person", via: "disk", threadId: undefined, threadTitle: undefined };
    const markup = render(createElement(MemoryJournalList, { rows: [outside, { ...outside, id: "r3", diff: "", added: 0, removed: 0, canRevert: false }], botName: "Scout", reverting: null, now }));
    expect(markup).toContain("An outside edit added 2 lines to MEMORY.md");
    expect(markup).toContain("An outside edit changed MEMORY.md");
    expect(markup).not.toContain("You ");
    expect(markup).not.toContain("0 lines");
  });

  it("marks the row being undone", () => {
    const markup = render(createElement(MemoryJournalList, { rows, botName: "Scout", reverting: "r1", onRevert: vi.fn(), now }));
    expect(markup).toContain("Undoing…");
  });
});

describe("LendingReviewNotice", () => {
  const changed = ["MEMORY.md", "/srv/projects/site/CLAUDE.md"];
  it("says plainly why the bot cannot use the Mac, names what changed, and marks it reviewed in one click", () => {
    const onReviewed = vi.fn();
    const markup = render(createElement(LendingReviewNotice, { changed, stale: false, busy: false, onReviewed }));
    expect(markup).toContain("This bot's memory was changed in a conversation you didn't write, so it can't use your computer.");
    expect(markup).toContain("Changed:");
    for (const file of changed) expect(markup).toContain(`>${file}<`);
    expect(markup).toContain(">Mark reviewed<");
    const tree = LendingReviewNotice({ changed, stale: false, busy: false, onReviewed }) as { props: { children: Array<{ type: string; props: { onClick?: () => void } }> } };
    tree.props.children.find((child) => child.type === "button")!.props.onClick!();
    expect(onReviewed).toHaveBeenCalledOnce();
  });
  it("says so when the memory changed again after the owner looked", () => {
    const markup = render(createElement(LendingReviewNotice, { changed, stale: true, busy: false, onReviewed: vi.fn() }));
    expect(markup).toContain("The memory changed again after you looked");
  });
});
