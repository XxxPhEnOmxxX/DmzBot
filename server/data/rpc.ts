// The turn's capability must still be live before and after anything touches the database.
import { markOutside } from "../records-block.ts";
import { DATA_INSTRUCTIONS } from "./instructions.ts";
import type { DataCard } from "../../shared/data-surface.ts";
import { DATA_TOOLS, dataErrorResult, dataToolCallProblem, runDataTool, type DataContext, type DataToolResult } from "./tools.ts";

export const DATA_INTERNAL_MCP_PATH = "/api/internal/data/mcp";

export interface DataRpcDeps extends Omit<DataContext, "connection" | "by"> {
  assertActive(): void;
  onShow?(card: DataCard): void;
  /** Loaded files, sheets and databases are outside content: told of a call that may bring some back (turn-taint.ts). */
  onRead?(): void;
}

export type DataToolsList = { tools: typeof DATA_TOOLS; instructions: string };

/** What tools/list answers: it needs no database, so listing the tools never loads the binding. */
export const dataToolsList = (): DataToolsList => ({ tools: DATA_TOOLS, instructions: DATA_INSTRUCTIONS });
export const isDataToolsList = (request: unknown): boolean => (request as { method?: unknown } | null)?.method === "tools/list";

export async function dataRpc(
  request: { method?: unknown; params?: unknown } | null | undefined,
  deps: DataRpcDeps,
): Promise<DataToolsList | DataToolResult> {
  if (isDataToolsList(request)) {
    deps.assertActive();
    return dataToolsList();
  }
  if (request?.method !== "tools/call") throw Object.assign(new Error("unsupported data method"), { status: 400 });
  const params = (request.params && typeof request.params === "object" ? request.params : {}) as { name?: unknown; arguments?: unknown };
  const args = params.arguments ?? {};
  const problem = dataToolCallProblem(params.name, args);
  if (problem) return dataErrorResult({ code: "invalid_input", message: problem });
  deps.assertActive();
  const { assertActive, ...context } = deps;
  let shown: DataCard | undefined;
  // Whether the address guard turned a load away, and whether anything was opened before it did (a redirect's first hop).
  let refused = false, opened = false;
  const guard = context.network;
  const network = guard && { ...guard,
    refused: () => { refused = true; guard.refused?.(); },
    opening: (source: string) => { opened = true; guard.opening?.(source); },
    ...(guard.admit ? { admit: (...asked: Parameters<NonNullable<typeof guard.admit>>) => {
      const admitted = guard.admit!(...asked);
      if (!admitted) refused = true;
      return admitted;
    } } : {}),
  };
  const result = await runDataTool({ ...context, ...(network ? { network } : {}), connection: "bot", by: "bot" }, params.name as string, args as Record<string, unknown>, (card) => { shown = card; });
  assertActive();
  const outside = params.name !== "data_export";
  // A load refused before opening anything read nothing from outside.
  if (outside && !(result.isError && refused && !opened)) deps.onRead?.();
  if (!result.isError && shown) {
    const current = deps.sheet.card(shown.id);
    // Cleanup may yield while another edit replaces this result: never receipt that edit as ours.
    if (current?.status === "ready" && current.result === shown.result) deps.onShow?.(shown);
  }
  return outside ? markOutside(result, "loaded data") : result;
}
