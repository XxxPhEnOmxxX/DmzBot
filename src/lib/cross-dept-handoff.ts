import type { TeamMapEdge } from "@/lib/team-map";
import type { Bot } from "@/state/store";

export interface CrossDeptHandoffSummary {
  from: string;
  to: string;
  state: "running" | "queued";
}

const deptOf = (bot: Pick<Bot, "section"> | undefined | null): string => bot?.section?.trim() ?? "";

/** When a live (`running` or `queued`) handoff edge crosses two different named departments, return those departments. */
export function crossDepartmentEdge(
  edge: Pick<TeamMapEdge, "sourceBotId" | "targetBotId" | "state">,
  botsById: ReadonlyMap<string, Pick<Bot, "id" | "section">>,
): CrossDeptHandoffSummary | null {
  if (edge.state === "connected") return null;
  const from = deptOf(botsById.get(edge.sourceBotId));
  const to = deptOf(botsById.get(edge.targetBotId));
  if (!from || !to || from === to) return null;
  return { from, to, state: edge.state };
}
