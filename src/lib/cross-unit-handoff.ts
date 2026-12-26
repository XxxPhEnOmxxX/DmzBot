import type { TeamMapEdge } from "@/lib/team-map";
import type { Bot } from "@/state/store";

export interface CrossDeptHandoffSummary {
  from: string;
  to: string;
  state: "running" | "queued";
}

const nameOf = (bot: Pick<Bot, "section"> | undefined | null): string => bot?.section?.trim() ?? "";

/** When a live (`running` or `queued`) handoff edge crosses two different named units, return their names. */
export function crossUnitEdge(
  edge: Pick<TeamMapEdge, "sourceBotId" | "targetBotId" | "state">,
  botsById: ReadonlyMap<string, Pick<Bot, "id" | "section">>,
): CrossDeptHandoffSummary | null {
  if (edge.state === "connected") return null;
  const from = nameOf(botsById.get(edge.sourceBotId));
  const to = nameOf(botsById.get(edge.targetBotId));
  if (!from || !to || from === to) return null;
  return { from, to, state: edge.state };
}
