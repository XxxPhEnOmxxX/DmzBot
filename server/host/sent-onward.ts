// The work a conversation's bot sent to another with reply none. It never comes back, so nothing but a new start would go
// on with the request, and that start would send it again: it counts as something done outward (turn-outcome.ts).
import type { Coordinator } from "../coordinator.ts";
import { peerName } from "../peer-roster.ts";

export const sentOnward = (coordinator: Pick<Coordinator, "inThread" | "children">, nameOf: (botId: string) => string | undefined) =>
  /** What the runs of this conversation sent since then, as short labels, one for each bot. */
  (threadId: string, since: number): string[] => [...new Set(coordinator.inThread(threadId, { since })
    .flatMap((run) => coordinator.children(run.id))
    .filter((work) => work.reply === "none" && work.createdAt >= since)
    .map((work) => `coordinate_bots: ${peerName(nameOf(work.botId) ?? "a teammate")}`))];
