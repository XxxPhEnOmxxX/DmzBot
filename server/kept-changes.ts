// The former content and author of an automation changed by who doesn't see it whole (ADR 0027), so that Undo works
// without the receipt carrying any of it. Security invariant: a file of the server's alone (0600); no route, export or
// backup reads it, and a bot takes its own with it.
import { readFileSync } from "node:fs";

import { writeFileAtomic } from "./atomic.ts";

export const KEPT_MS = 7 * 86_400_000;
export const KEPT_MAX = 200;

export const NOT_ASKER = "Only who asked for this change can undo it.";
/** The editor an Undo writes as: the automation goes back to its former author. */
export const givingBack = (author: string) => ({ person: author, givesBack: true as const });

/** Whose automation a change takes over, when it is another person's: what Undo has to give back. */
export const takenFrom = (item: { createdBy?: string } | undefined, by: { person: string } | undefined) =>
  by?.person && item?.createdBy !== by.person ? item?.createdBy : undefined;

export interface KeptChange {
  botId: string;
  /** Who asked for the change: only they put it back. */
  asker: string;
  /** Whose the automation was: it goes back in their name. */
  author: string;
  before?: unknown;
}

export function createKeptChanges(file: string, now: () => number = Date.now) {
  let entries: Array<KeptChange & { requestId: string; at: number }> = [];
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(saved)) entries = saved;
  } catch {}
  const live = () => entries.filter((entry) => entry.at >= now() - KEPT_MS);
  const save = (next: typeof entries) => {
    entries = next.slice(-KEPT_MAX);
    writeFileAtomic(file, JSON.stringify(entries), { mode: 0o600 });
  };
  return {
    keep(requestId: string, change: KeptChange): void {
      save([...live(), { ...change, requestId, at: now() }]);
    },
    get(requestId: string): KeptChange | undefined {
      return live().find((entry) => entry.requestId === requestId);
    },
    forgetBot(botId: string): void {
      if (entries.some((entry) => entry.botId === botId)) save(live().filter((entry) => entry.botId !== botId));
    },
  };
}

export type KeptChanges = ReturnType<typeof createKeptChanges>;
