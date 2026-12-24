// The network's denials as Audit log lines (spec 2026-12-13-05, "Auditoria"): one line per bot, person, destination and
// reason in a window, with how many times it was denied. The host and the port only, never a path or a query.
import type { AgentNetworkDenial, DestinationEntry } from "../agent-network/policy.ts";

export const DENIAL_WINDOW_MS = 60_000;

export type DeniedEntry = DestinationEntry & { reason: AgentNetworkDenial };

export interface DenialLines {
  add(entry: DeniedEntry): void;
  /** Writes what is waiting now. */
  flush(): void;
}

export function createDenialLines(write: (entry: DeniedEntry, count: number) => void): DenialLines {
  const waiting = new Map<string, { entry: DeniedEntry; count: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const due = [...waiting.values()];
    waiting.clear();
    for (const { entry, count } of due) {
      // A line that fails to be written changes nothing for the connection, already refused.
      try { write(entry, count); } catch { console.warn("[agent-network] a denial could not be written to the Audit log"); }
    }
  };
  return {
    add(entry) {
      const key = JSON.stringify([entry.bot, entry.person, entry.host, entry.port, entry.reason]);
      const known = waiting.get(key);
      if (known) { known.count += 1; return; }
      waiting.set(key, { entry, count: 1 });
      timer ??= setTimeout(flush, DENIAL_WINDOW_MS);
      timer.unref?.();
    },
    flush,
  };
}
