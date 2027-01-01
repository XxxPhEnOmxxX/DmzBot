import { describe, expect, it, vi } from "vitest";

import { BOT_API_PARTS } from "../bot-api-fence.ts";
import { createGroupFence, GROUP_PARTS, GROUP_TOOLS, MATTER_PARTS } from "./messenger-group-fence.ts";

type Line = { origin: string; source: string } | null;
function fixture(line: Line | "unreadable" | "closed" = { origin: "group", source: "messenger:c" }, kind = "contact", matterOnly: () => boolean = () => false) {
  const responded: unknown[] = [], decided: object[] = [], released: string[] = [];
  const fence = createGroupFence({
    matterOnly,
    store: { botByThread: () => ({ id: "sales" }) as never, taskByThread: () => ({ openedBy: { kind } }) as never },
    lines: { registry: () => { if (line === "unreadable") throw new Error("broken"); return line === "closed" ? null : { lineOfThread: () => line } as never; } },
    respond: async (...answer) => { responded.push(answer); }, release: (thread) => { released.push(thread); }, decide: (row) => { decided.push(row); },
  });
  return { fence, responded, decided, released };
}

describe("a conversation held as a group's", () => {
  it("is the one whose line is a messenger's group, and any of someone outside whose line cannot be told", () => {
    expect(fixture().fence.holds("t")).toBe(true);
    for (const line of [null, "unreadable", "closed"] as const) expect(fixture(line).fence.holds("t"), String(line)).toBe(true);
    expect(fixture({ origin: "contact", source: "c" }).fence.holds("t"), "a contact's").toBe(false);
  });

  it("is none of the bot's other conversations, nor a group that is not a messenger's", () => {
    for (const line of [null, "unreadable", { origin: "group", source: "messenger:c" }] as const) expect(fixture(line, "work").fence.holds("t")).toBe(false);
    expect(fixture({ origin: "group", source: "demands" }).fence.holds("t")).toBe(false);
  });

  it("is given its tools and the parts of the prompt by a closed list, with nothing of the person nor of other work", () => {
    expect([...GROUP_TOOLS].sort()).toEqual(["agents", "hooks"]);
    for (const part of ["user-profile", "recent", "files", "shell", "computer", "browser", "composio", "mcp", "email", "data", "active-routines", "lines-now", "outstanding", "routine", "team-roster", "team-computer", "teammate-questions", "bundled-skills", "turn-skills", "skill-instructions"]) expect(GROUP_PARTS.has(part), part).toBe(false);
    expect([...GROUP_PARTS].sort()).toEqual(["coordination", "memory", "memory-rules", "playbooks", "section-context", "skills", "team-memory"]);
    expect(BOT_API_PARTS.has("memory")).toBe(true);
  });

  it("refuses at once what its engine asks a person, whoever called the bot there", async () => {
    const { fence, responded, decided, released } = fixture(), asker = { id: "sales", name: "Sales", modelSelection: { instanceId: "i1" } };
    const event = { threadId: "t", requestId: "r", requestType: "permission", tool: "Bash", summary: "rm PLANTED" };
    expect(fence.answers(event as never, asker as never)).toBe(true);
    expect(fence.answers({ ...event, requestType: "question" } as never, asker as never)).toBe(true);
    await vi.waitFor(() => { expect(released).toEqual(["t", "t"]); });
    expect(responded).toEqual([["i1", "t", "r", { behavior: "deny", message: expect.any(String) }], ["i1", "t", "r", { behavior: "answer", message: expect.any(String) }]]);
    expect(decided).toHaveLength(2);
    const other = fixture({ origin: "contact", source: "c" });
    expect(other.fence.answers(event as never, asker as never)).toBe(false);
    expect(other.responded).toEqual([]);
  });
});

describe("a conversation with someone outside who is answered only about a matter", () => {
  const CONTACT = { origin: "contact", source: "c" };

  it("is held too, and set apart from a group's: nothing of the bot's memory or skills goes with it", () => {
    const { fence } = fixture(CONTACT, "contact", () => true);
    expect([fence.holds("t"), fence.apart("t")]).toEqual([true, true]);
    expect([...MATTER_PARTS]).toEqual([]);
  });

  it("is apart when that cannot be told, and never a group's line or a conversation of the company's", () => {
    expect(fixture(CONTACT, "contact", () => { throw new Error("unread"); }).fence.apart("t")).toBe(true);
    for (const line of [null, "unreadable", "closed"] as const) expect([fixture(line, "contact", () => true).fence.apart("t"), fixture(line, "contact", () => true).fence.holds("t")], String(line)).toEqual([true, true]);
    expect(fixture(undefined, "contact", () => true).fence.apart("t")).toBe(false);
    expect(fixture(CONTACT, "work", () => true).fence.holds("t")).toBe(false);
  });

  it("refuses at once what its engine asks a person", () => {
    const { fence } = fixture(CONTACT, "contact", () => true);
    expect(fence.answers({ threadId: "t", requestId: "r", requestType: "permission", tool: "Bash", summary: "x" } as never, { id: "s", name: "S", modelSelection: { instanceId: "i" } } as never)).toBe(true);
  });
});

describe("the work of a trigger of a group (spec 2026-12-27-99, section 5)", () => {
  const fenceOf = (confined: (threadId: string) => boolean) => createGroupFence({
    store: { botByThread: () => ({ id: "sales" }) as never, taskByThread: () => ({ openedBy: { kind: "channel" } }) as never },
    lines: { registry: () => null }, respond: async () => undefined, release: () => {}, decide: () => {}, confinedTrigger: confined,
  });

  it("is held as a group's, though it is of nobody outside, and is never one about a matter", () => {
    const fence = fenceOf((thread) => thread === "t");
    expect([fence.holds("t"), fence.apart("t"), fence.holds("other")]).toEqual([true, false, false]);
  });

  it("is held when that cannot be told", () => {
    expect(fenceOf(() => { throw new Error("unread"); }).holds("t")).toBe(true);
  });
});
