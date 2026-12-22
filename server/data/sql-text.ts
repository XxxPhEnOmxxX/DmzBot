import type { DataExportFormat } from "../../shared/data-surface.ts";

export function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function quoteLiteral(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

export type TableFileFormat = Exclude<DataExportFormat, "png" | "svg">;
const COPY_OPTIONS: Record<TableFileFormat, string> = { csv: "FORMAT csv, HEADER true", xlsx: "FORMAT xlsx, HEADER true", parquet: "FORMAT parquet" };

export function copyToFile(relation: string, path: string, format: TableFileFormat): string {
  return `COPY (SELECT * FROM ${relation}) TO ${quoteLiteral(path)} (${COPY_OPTIONS[format]})`;
}

export function createTableAs(name: string, relation: string, replace: boolean): string {
  return `CREATE ${replace ? "OR REPLACE " : ""}TABLE ${quoteIdentifier(name)} AS SELECT * FROM ${relation}`;
}
