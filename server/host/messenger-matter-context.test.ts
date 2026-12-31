import { describe, expect, it } from "vitest";

import { matterContext } from "./messenger-matter-context.ts";

const user = (id: string, sendId?: string) => ({ id, role: "user" as const, kind: "text" as const, ...(sendId ? { sendId } : {}) });
const bot = (id: string, kind: "text" | "compaction" | "digest" = "text") => ({ id, role: "bot" as const, kind });
const OF: Record<string, string> = { a1: "ana", a2: "ana", b1: "bia" };
const read = (lines: Array<ReturnType<typeof user> | ReturnType<typeof bot>>) => {
  const { lines: kept, changed } = matterContext(lines, (sendId) => OF[sendId] ?? null);
  return { ids: kept.map(({ id }) => id), changed };
};

describe("what a turn held to a matter reads", () => {
  it("is what they said of that matter and what was answered to it, and nothing of another", () => {
    expect(read([user("1", "a1"), bot("2"), user("3", "b1"), bot("4"), user("5", "a2")])).toEqual({ ids: ["1", "2", "5"], changed: true });
    expect(read([user("1", "a1"), bot("2"), user("3", "a2")])).toEqual({ ids: ["1", "2", "3"], changed: false });
  });

  it("leaves out what nobody can tell the matter of: before the first, of no matter, and a person's own words there", () => {
    expect(read([bot("0"), user("1"), bot("2"), user("3", "old"), bot("4"), user("5", "b1")])).toEqual({ ids: ["5"], changed: true });
    expect(read([user("1", "b1"), bot("2"), user("3"), bot("4"), user("5", "b1")])).toEqual({ ids: ["1", "2", "5"], changed: true });
  });

  it("is only the message itself when its matter cannot be told", () => {
    expect(read([user("1", "a1"), bot("2"), user("3", "old")])).toEqual({ ids: ["3"], changed: true });
    expect(read([bot("1")])).toEqual({ ids: [], changed: true });
  });

  it("takes no summary of the session, which may be of more than the matter", () => {
    expect(read([user("1", "a1"), bot("2", "compaction"), bot("3", "digest"), user("4", "a2")])).toEqual({ ids: ["1", "4"], changed: false });
  });

  it("starts its own session the first time", () => {
    expect(read([user("1", "a1")])).toEqual({ ids: ["1"], changed: false });
  });
});
