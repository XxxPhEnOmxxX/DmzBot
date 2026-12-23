import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";

import type { FlowDocument } from "../../../shared/event-channel.ts";
import type { SafeFetch } from "../../safe-fetch.ts";
import type { PollFailure } from "../poll-failed.ts";
import { createPollRunner } from "../poll-run.ts";
import { createPoller } from "../poll.ts";
import { openEventChannels } from "../store.ts";

export interface Asked { url: URL; method: string; headers: Record<string, string>; body: string | null }

/** One channel, on, whose system is `reply`: no network. */
export function pollWorld(call: Record<string, unknown>, reply: (asked: Asked, count: number) => Response | Promise<Response>, { poll: more = {}, timeoutMs }: { poll?: Record<string, unknown>; timeoutMs?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-asks-")), clock = { now: Date.UTC(2026, 11, 23, 12) };
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const flow = JSON.parse(readFileSync(new URL("../../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;
  Object.assign(flow.nodes[0]!.poll as object, { call: { kind: "http", url: "https://api.example.com/orders", ...call } }, more);
  const store = openEventChannels(dir, { now: () => clock.now });
  onTestFinished(() => store.close());
  const { id } = store.create({ flow, slots: { planner: { bots: ["a"] }, reader: { bots: ["a"] } }, log: true, by: "p_author" });
  store.setState(id, "on");
  const asked: Asked[] = [], told: { why: PollFailure; paused: boolean; tell: boolean }[] = [];
  const fetch: SafeFetch = async (url, init = {}) => {
    const one: Asked = { url: new URL(url instanceof Request ? url.url : url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: (init.body as string | undefined) ?? null };
    asked.push(one);
    return reply(one, asked.length);
  };
  const runner = createPollRunner({ fetch, now: () => clock.now, ...(timeoutMs ? { timeoutMs } : {}) });
  const poller = createPoller(store, runner, { failed: (_id, { why, paused, tell }) => { told.push({ why, paused, tell }); } });
  return {
    store, id, flow, clock, asked, told,
    /** Runs the round that is due and says how long until the next; null when none is. */
    async round(): Promise<number | null> {
      clock.now = Math.max(clock.now, store.nextPoll() ?? 0);
      await poller.run();
      const next = store.nextPoll();
      return next === null ? null : next - clock.now;
    },
    woken: () => store.due().ready.map(({ id: batch }) => { store.queued(batch, batch); return store.start(batch)!.events; }),
    whys: () => store.trail(id).filter(({ effect }) => effect === "poll-failed").map(({ why }) => why),
    kept: () => readdirSync(dir).map((file) => readFileSync(join(dir, file)).toString("latin1")).join("") + JSON.stringify([store.trail(id), told]),
  };
}
