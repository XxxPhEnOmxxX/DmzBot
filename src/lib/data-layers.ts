import type { DataScope, DataSheet, DataTable } from "../../shared/data-surface";

/** The Data sheets the client holds, one per layer of a bot, and which layer each conversation is: only the server knows
 * it, so a conversation has none until the server has answered for it. */
export interface DataLayers {
  dataSheets: Record<string, DataSheet>;
  dataTables: Record<string, DataTable[]>;
  dataScopes: Record<string, DataScope>;
}

export const dataLayerKey = (botId: string, scope: DataScope): string => `${botId} ${scope}`;

function keyOf(state: Pick<DataLayers, "dataScopes">, botId: string, threadId: string): string | null {
  const scope = state.dataScopes[threadId];
  return scope === undefined ? null : dataLayerKey(botId, scope);
}

export function dataSheetIn(state: Pick<DataLayers, "dataSheets" | "dataScopes">, botId: string, threadId: string): DataSheet | undefined {
  const key = keyOf(state, botId, threadId);
  return key === null ? undefined : state.dataSheets[key];
}

export function dataTablesIn(state: Pick<DataLayers, "dataTables" | "dataScopes">, botId: string, threadId: string): DataTable[] | undefined {
  const key = keyOf(state, botId, threadId);
  return key === null ? undefined : state.dataTables[key];
}

/** The sheet the server sent, whole, in its layer; `threadId` when it answers for a conversation. */
export function withDataSheet(state: DataLayers, sheet: DataSheet, tables: DataTable[] | undefined, threadId: string | undefined): DataLayers {
  const key = dataLayerKey(sheet.botId, sheet.scope);
  return {
    dataSheets: { ...state.dataSheets, [key]: sheet },
    dataTables: tables ? { ...state.dataTables, [key]: tables } : state.dataTables,
    dataScopes: threadId === undefined || state.dataScopes[threadId] === sheet.scope ? state.dataScopes : { ...state.dataScopes, [threadId]: sheet.scope },
  };
}
