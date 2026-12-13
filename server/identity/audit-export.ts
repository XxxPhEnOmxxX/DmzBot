// The audit as a CSV file for whoever investigates: the lines a filter matches, newest first, up to 10,000, without the
// chain's hashes. A cell that starts like a formula is made safe by csvCell.
import type { DatabaseSync } from "node:sqlite";

import type { AuditFilter } from "../../shared/identity/types.ts";
import { csvCell } from "../usage-ledger.ts";
import { readAuditLines } from "./audit.ts";

export const AUDIT_EXPORT_MAX = 10_000;

export function exportAudit(db: DatabaseSync, filter: AuditFilter): string {
  const names = new Map<string, string>();
  const nameOf = (id: string | null): string => {
    if (id === null) return "";
    if (!names.has(id)) names.set(id, (db.prepare("SELECT name FROM people WHERE id = ?").get(id)?.name as string | undefined) ?? "");
    return names.get(id)!;
  };
  const lines = ["time,actor,actor_name,event,target,target_name,network,details"];
  for (const line of readAuditLines(db, filter, AUDIT_EXPORT_MAX)) {
    lines.push([
      new Date(line.at).toISOString(), line.actor, nameOf(line.actor), line.event, line.target ?? "", nameOf(line.target), line.ipPrefix ?? "",
      JSON.stringify(line.details),
    ].map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}
