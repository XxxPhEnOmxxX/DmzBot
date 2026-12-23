import { expect, it } from "vitest";

import type { ChannelQueried } from "../../shared/event-channel-view.ts";
import { createPollQueries, QUERY_EVERY_MS } from "./poll-queries.ts";

const read = { is: "read", seen: { of: "items", count: 0, fields: [], hiddenNames: 0, leftOut: 0 }, tested: [], more: 0 } satisfies ChannelQueried;
const held = () => { let free!: () => void; const wait = new Promise<void>((done) => { free = done; }); return { free, wait }; };

it("asks one at a time in each channel, and not again before its interval", async () => {
  const clock = { now: 1_000 }, first = held(), query = createPollQueries({ now: () => clock.now });
  const one = query("ch_1", async () => { await first.wait; return read; });
  expect(await query("ch_1", async () => read)).toEqual({ is: "wait", why: "busy" });
  expect(await query("ch_2", async () => read), "another channel").toBe(read);
  clock.now += QUERY_EVERY_MS;
  first.free();
  expect(await one).toBe(read);
  clock.now += QUERY_EVERY_MS - 1;
  expect(await query("ch_1", async () => read), "counted from its end").toEqual({ is: "wait", why: "too-soon" });
  clock.now += 1;
  expect(await query("ch_1", async () => read)).toBe(read);
});

it("what was never asked does not make the next one wait", async () => {
  const query = createPollQueries({ now: () => 1_000 });
  for (const not of [{ is: "refused", why: "only-reads" }, { is: "wait", why: "busy" }] as const) {
    expect(await query("ch_1", async () => not)).toBe(not);
  }
  expect(await query("ch_1", async () => read)).toBe(read);
});

it("lets the channel ask again after one that broke", async () => {
  const clock = { now: 1_000 }, query = createPollQueries({ now: () => clock.now });
  await expect(query("ch_1", async () => { throw new Error("broke"); })).rejects.toThrow("broke");
  clock.now += QUERY_EVERY_MS;
  expect(await query("ch_1", async () => read)).toBe(read);
});
