// Default group markers, the department key and new-bot defaults.
// Pure data types & helpers shared across server, desktop/web frontend, and phone protocol.

export interface DepartmentBotDefaults {
  /** Default model selection for new bots created in this department. */
  modelSelection?: {
    instanceId: string;
    model: string;
    effort?: "low" | "medium" | "high" | "max" | "xhigh";
  };
  /** Default approval mode for new bots created in this department. */
  approvalMode?: "ask" | "auto";
  /** Default MCP servers mounted for new bots created in this department. */
  mcpServers?: string[];
  /** Default starting instructions (soul) for new bots created in this department. */
  soul?: string;
}

export type DefaultGroupKind = "team" | "unit";

export function departmentSectionKey(section?: string | null): string {
  return section?.trim() || "";
}

const EFFORTS = new Set(["low", "medium", "high", "max", "xhigh"]);

/** Normalizes per-department new-bot defaults, returning undefined when no defaults are set. */
export function normalizeDepartmentBotDefaults(raw?: Partial<DepartmentBotDefaults> | null): DepartmentBotDefaults | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: DepartmentBotDefaults = {};
  if (raw.modelSelection && typeof raw.modelSelection === "object") {
    const instanceId = typeof raw.modelSelection.instanceId === "string" ? raw.modelSelection.instanceId.trim() : "";
    const model = typeof raw.modelSelection.model === "string" ? raw.modelSelection.model.trim() : "";
    const effort = typeof raw.modelSelection.effort === "string" && EFFORTS.has(raw.modelSelection.effort)
      ? raw.modelSelection.effort as NonNullable<DepartmentBotDefaults["modelSelection"]>["effort"]
      : undefined;
    if (instanceId && model) out.modelSelection = effort ? { instanceId, model, effort } : { instanceId, model };
  }
  if (raw.approvalMode === "ask" || raw.approvalMode === "auto") out.approvalMode = raw.approvalMode;
  if (Array.isArray(raw.mcpServers)) {
    const servers = [...new Set(raw.mcpServers.map((s) => (typeof s === "string" ? s.trim() : "")).filter(Boolean))].slice(0, 50);
    if (servers.length > 0) out.mcpServers = servers;
  }
  if (typeof raw.soul === "string" && raw.soul.trim()) out.soul = raw.soul.trim().slice(0, 12_000);
  return Object.keys(out).length > 0 ? out : undefined;
}
