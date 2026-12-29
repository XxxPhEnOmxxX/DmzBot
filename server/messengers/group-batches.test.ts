// When what was said in a group, with nobody calling the bot, is read (spec 2026-12-27-96, section 7 and G8).
import { describe, expect, it } from "vitest";

import { batchOf, type Unread } from "./group-batches.ts";

const MINUTE = 60_000, BATCH = { size: 3, minutes: 30 };
const said = (receivedAt: number, worth = true): Unread => ({ receivedAt, worth });

describe("the batch of a group", () => {
  it("waits until there are as many as its size", () => {
    expect(batchOf([said(0), said(1)], BATCH, 2)).toEqual({ is: "wait", ms: 30 * MINUTE - 2 });
    expect(batchOf([said(0), said(1), said(2)], BATCH, 2)).toEqual({ is: "read", take: 3 });
  });

  it("is read when the first one not read has waited its minutes, however few", () => {
    expect(batchOf([said(0), said(29 * MINUTE)], BATCH, 30 * MINUTE - 1)).toEqual({ is: "wait", ms: 1 });
    expect(batchOf([said(0), said(29 * MINUTE)], BATCH, 30 * MINUTE)).toEqual({ is: "read", take: 2 });
  });

  it("takes no more than its size at a time", () => {
    expect(batchOf([said(0), said(1), said(2), said(3), said(4)], BATCH, 5)).toEqual({ is: "read", take: 3 });
  });

  it("has nothing for the model in what is only stickers and notices", () => {
    expect(batchOf([said(0, false), said(1, false), said(2, false)], BATCH, 3)).toEqual({ is: "drop", take: 3 });
    expect(batchOf([said(0, false), said(1), said(2, false)], BATCH, 3)).toEqual({ is: "read", take: 3 });
    expect(batchOf([], BATCH, 0)).toEqual({ is: "none" });
  });
});
