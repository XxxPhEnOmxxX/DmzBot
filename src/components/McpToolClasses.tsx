import { useState } from "react";
import { Loader2 } from "lucide-react";

import { t } from "@/lib/i18n";
import { api } from "@/state/store";

import { Select } from "./Select";
import { TOOL_CLASSES, type ToolClass } from "../../shared/action-class";

const LABEL_KEY = {
  read: "mcp.toolClass.read",
  write: "mcp.toolClass.write",
  "send-pay": "mcp.toolClass.sendPay",
  "grant-access": "mcp.toolClass.grantAccess",
  delete: "mcp.toolClass.delete",
} as const;

interface Row { tool: string; counts: ToolClass; decided?: boolean }

/** What each tool of a saved server counts as, for "Send on your behalf", conversations that read outside content and
 * automations. Listing starts the server, so it waits for the person to ask. */
export function McpToolClasses({ name }: { name: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/mcp/servers/${encodeURIComponent(name)}`;

  const run = async (change?: { tool: string; class: string | null }) => {
    setBusy(true);
    setError(null);
    try {
      if (change) await api(`${base}/tool-classes`, { method: "PUT", body: JSON.stringify(change) });
      const listed = await api(`${base}/tools`, { method: "POST", body: "{}" });
      setRows(listed.tools as Row[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-mcp-tool-classes className="mt-4">
      <div className="text-[12px] font-medium text-ink">{t("mcp.tools.title")}</div>
      <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{t("mcp.tools.hint")}</p>
      {!rows && (
        <button type="button" disabled={busy} onClick={() => void run()} className="ui-button ui-button-sm mt-2 inline-flex items-center gap-1.5">
          {busy && <Loader2 size={13} className="animate-spin" />} {t("mcp.tools.show")}
        </button>
      )}
      {error && <p role="alert" className="mt-2 text-[12px] leading-relaxed text-danger">{error}</p>}
      {rows?.length === 0 && <p className="mt-2 text-[12px] text-ink-secondary">{t("mcp.tools.none")}</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-2 divide-y divide-hairline/40">
          {rows.map((row) => (
            <li key={row.tool} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5">
              <span className="min-w-0 break-all font-mono text-[12px] text-ink">{row.tool}</span>
              <Select size="sm" aria-label={t("mcp.tools.counts", { tool: row.tool })} aria-disabled={busy} value={row.decided ? row.counts : ""}
                onChange={(event) => void run({ tool: row.tool, class: event.target.value || null })}>
                <option value="">{row.decided ? t("mcp.tools.automatic") : t("mcp.tools.automaticIs", { counts: t(LABEL_KEY[row.counts]) })}</option>
                {TOOL_CLASSES.map((each) => <option key={each} value={each}>{t(LABEL_KEY[each])}</option>)}
              </Select>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
