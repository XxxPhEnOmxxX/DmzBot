// The Data section of a bot's system prompt. The Data server is mounted on every turn its engine supports, so its tools
// are always there; its guide is sent where Data is in use and a one-line pointer elsewhere. The section is in the prompt's
// volatile half, so a conversation can go from the pointer to the guide without touching its cached prefix or warm engine.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { botFolder } from "./bot-folder.ts";
import { BUILT_IN_DATA_SYSTEM_PROMPT } from "./data/instructions.ts";
import { DATA_DB_FILE } from "./data/engine.ts";
import { foldAccents } from "./fold-accents.ts";
import { SHEET_FILE } from "./data/sheet.ts";

/** Where the guide is not sent: enough for the bot to know the tools are there. */
export const DATA_TOOLS_POINTER =
  " You have Data tools for tables, spreadsheets and charts (data_load, data_describe, data_sql, data_show, data_export); load them with tool search when needed.";

/** Words that ask for work the Data tools do: loading, querying or charting a file, a sheet or a database. */
export const DATA_WORK_TERMS = [
  "data", "csv", "tsv", "xlsx", "xls", "parquet", "ndjson", "json", "spreadsheet", "sheet", "excel", "sql", "duckdb",
  "database", "table", "query", "chart", "graph", "plot", "pivot", "analy", "dashboard",
] as const;

/** The same in Portuguese, as whole words on folded accents ("tabela" but not "tabelião", "analisar" but not "analista"). */
const DATA_WORK_PT = /\b(?:planilhas?|tabelas?|graficos?|dados|analis(?:e|es|a|ar|em|ando|ado))\b/i;

/** Whether the person's words, with any Data context they attached, ask for Data work. */
export function mentionsDataWork(text: string): boolean {
  const lower = text.toLowerCase();
  return DATA_WORK_TERMS.some((term) => lower.includes(term)) || DATA_WORK_PT.test(foldAccents(lower));
}

/** The words a turn is judged by: for handed-over work its request and the answer it was resumed with, never the envelope
 * around them, whose own rules speak of "data"; otherwise the turn's text. */
export function requestWords(work: { text: string; answer?: string } | undefined, text: string): string {
  return work ? [work.text, work.answer].filter(Boolean).join("\n") : text;
}

/** Whether a layer (data/layer.ts) has used Data: its database or its Data sheet exists. Nothing is opened or created. */
export function layerHasData(layerId: string, folder: (id: string) => string = botFolder): boolean {
  const dir = folder(layerId);
  return existsSync(join(dir, DATA_DB_FILE)) || existsSync(join(dir, SHEET_FILE));
}

/** Each conversation's latest choice, capped so the map cannot grow with every thread. */
export class ThreadChoices {
  private readonly chosen = new Map<string, boolean>();
  private readonly max: number;
  constructor(max = 5_000) {
    this.max = max;
  }
  get(threadId: string): boolean | undefined {
    return this.chosen.get(threadId);
  }
  set(threadId: string, guide: boolean): void {
    this.chosen.delete(threadId);
    this.chosen.set(threadId, guide);
    if (this.chosen.size > this.max) this.chosen.delete(this.chosen.keys().next().value!);
  }
}

/** The server's one decision for a turn whose Data server is mounted: the guide or the pointer. The server's own
 * instructions and tools are there either way; a conversation whose layer has Data gets the guide, and one that got the
 * guide keeps it, so it is never sent back and forth. Data in another person's or a room's layer says nothing here. */
export function dataPrompts(deps: { hasData: (botId: string, threadId: string) => boolean; threads?: ThreadChoices }) {
  const { hasData } = deps;
  const threads = deps.threads ?? new ThreadChoices();
  return (botId: string, threadId: string, text: string): string => {
    const guide = threads.get(threadId) === true || hasData(botId, threadId) || mentionsDataWork(text);
    threads.set(threadId, guide);
    return guide ? BUILT_IN_DATA_SYSTEM_PROMPT : DATA_TOOLS_POINTER;
  };
}
