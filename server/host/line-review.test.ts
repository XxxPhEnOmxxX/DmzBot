import { expect, it } from "vitest";

import type { ReviewMessage } from "../skill-review.ts";
import { channelNotice } from "./event-channel-prompt.ts";
import { createLineReview, type LineReviewDeps } from "./line-review.ts";

const notice = channelNotice({ name: "Orders", instructions: "Look at it.", heard: { rules: false, before: false }, omitted: 0, missed: null,
  events: [{ type: "OrderChanged", at: null, fields: [{ name: "order", value: "mango-1" }, { name: "batch", value: "crate-9", kept: true }, { name: "status", value: "new" }, { name: "lines", value: 7 }] }] as never });
const messages: ReviewMessage[] = [
  { role: "user", kind: "text", text: notice },
  { role: "bot", kind: "activity", turnId: "t1", tool: { name: "Read", ok: true, itemId: "i1", input: '{"file_path":"mango-1"}', output: "Ring 11 99999-1234" } },
  { role: "bot", kind: "text", text: "From now on send it to Tangerina.", turnId: "t1" },
];
const flow = { nodes: [{ id: "s", type: "subject", key: ["order", "batch"] }] } as never;
const lineOf = (over: Partial<LineReviewDeps> = {}) => createLineReview({ isSubject: () => true, unread: () => false, path: () => messages, messages: () => messages, instructions: () => "Sort crates.", skills: () => [], flow: () => flow, ...over }).of("bot", "t");

it("tells the steps and the bot's instructions, and nothing said, brought or answered", () => {
  const line = lineOf();
  expect(line).toMatchObject({ steps: "1. Read: ok", instructions: "Sort crates." });
  expect(JSON.stringify(line)).not.toMatch(/mango|Tangerina|99999|Orders/);
});

it("knows the key by the channel's own fields, and by every value where those are not known", () => {
  const known = lineOf(), unknown = lineOf({ flow: () => null });
  if (!known || known === "none" || !unknown || unknown === "none") throw new Error("a line");
  for (const text of ["As in mango-1.", "As in crate-9.", "Ring 11 99999-1234."]) expect([text, known.repeats(text, "")]).toEqual([text, true]);
  expect([known.repeats("A new one.", ""), unknown.repeats("A new one.", ""), unknown.repeats("Open it.", "")]).toEqual([false, true, false]);
  expect(known.repeats("As in mango-1.", "As in mango-1.")).toBe(false);
});

it("says apart what is no line and a line that cannot be read, which is never taken for the first", () => {
  expect(lineOf({ isSubject: () => false })).toBe("none");
  expect([lineOf({ unread: () => true }), lineOf({ unread: () => true, isSubject: () => false })]).toEqual([null, null]);
});
