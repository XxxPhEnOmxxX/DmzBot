import { describe, expect, it } from "vitest";

import { requestsOf, type RequestLine } from "./requests.ts";

const request = (at: number, delivered = false): RequestLine => ({
  at, role: "bot", kind: "text", roomRequest: { id: `r${at}`, phase: "request" }, ...(delivered ? { deliveredBack: true as const } : {}),
  text: "@Keeper SECRET-ASK",
});
const notice = (at: number, nameCode: string): RequestLine => ({ at, role: "bot", kind: "activity", tool: { nameCode, name: "SECRET-NOTICE" } });
const of = (lines: RequestLine[], busy = false) => requestsOf(lines, { from: "Ana", busy });

describe("each request over a link, without what was said", () => {
  it("says when, from whom and how it stands, one row per request", () => {
    expect(of([request(1, true), { at: 2, role: "bot", kind: "text", text: "SECRET-ANSWER" }, request(3)])).toEqual([
      { at: 1, from: "Ana", state: "answered" },
      { at: 3, from: "Ana", state: "unanswered" },
    ]);
  });

  // Only the last one can still be under way: the conversation takes one at a time.
  it("says the last one is under way while the conversation works", () => {
    expect(of([request(1), request(2)], true).map((one) => one.state)).toEqual(["unanswered", "running"]);
    expect(of([request(1, true)], true)[0]!.state).toBe("answered");
  });

  it("counts an event made on the calendar for a request", () => {
    expect(of([request(1, true), notice(2, "chat.notice.linkEventMade")])).toEqual([{ at: 1, from: "Ana", state: "answered", events: 1 }]);
  });

  it("counts what was refused and what was written for each, and carries none of its words", () => {
    const rows = of([
      notice(0, "chat.notice.linkRefused"), request(1, true), notice(2, "chat.notice.linkRefused"), notice(3, "chat.notice.linkRefused"), notice(4, "chat.notice.linkSent"),
      request(5), notice(6, "chat.notice.linkDrafted"), notice(7, "chat.notice.stalled"),
    ]);
    expect(rows).toEqual([
      { at: 1, from: "Ana", state: "answered", refused: 2, sent: 1 },
      { at: 5, from: "Ana", state: "unanswered", drafted: 1 },
    ]);
    expect(JSON.stringify(rows)).not.toContain("SECRET");
  });
});
