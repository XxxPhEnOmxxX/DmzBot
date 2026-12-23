import type { ChannelQueried } from "../../shared/event-channel-view.ts";

/** From the end of one test query of a channel to the next: each is a real request to somebody's system. */
export const QUERY_EVERY_MS = 10_000;

/** One test query at a time in each channel, whoever asks. */
export function createPollQueries({ now = Date.now }: { now?(): number } = {}) {
  const asking = new Set<string>(), ended = new Map<string, number>();
  return async (channel: string, ask: () => Promise<ChannelQueried>): Promise<ChannelQueried> => {
    for (const [one, at] of ended) if (now() - at >= QUERY_EVERY_MS) ended.delete(one);
    if (asking.has(channel)) return { is: "wait", why: "busy" };
    if (ended.has(channel)) return { is: "wait", why: "too-soon" };
    asking.add(channel);
    let asked = true;
    try {
      const queried = await ask();
      asked = queried.is === "read" || queried.is === "failed";
      return queried;
    } finally {
      asking.delete(channel);
      if (asked) ended.set(channel, now());
    }
  };
}
