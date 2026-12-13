// Settings → Audit, in server mode: what the identity audit recorded, as sentences, newest first, a page at a time,
// narrowed by person, type and period, and taken out as CSV with the same filters. Read only: it shows names and the
// address prefix, never the chain's hashes.
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { DataList } from "@/components/DataList";
import { Select } from "@/components/Select";
import { SETTINGS_INLINE_INPUT, SettingRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";
import type { LocaleKey } from "@/locales";
import { AUDIT_GROUPS, type AuditGroup } from "../../shared/identity/audit-events";
import { PERMISSIONS } from "../../shared/identity/permissions";
import { AUDIT_PAGE_DEFAULT, type AuditEvent, type AuditFilter, type AuditPage } from "../../shared/identity/types";
import { auditSentence } from "./audit-text";
import { identityGet } from "./identity-api";

const smallButton = "ui-button ui-button-md rounded-full";
const DAY_MS = 86_400_000;

// Lines older than 12 months are pruned, so "12 months" is everything and sends no limit.
type Period = "year" | "7" | "30" | "range";
interface Filters { person: string; type: "" | AuditGroup; period: Period; from: string; to: string }
const NO_FILTERS: Filters = { person: "", type: "", period: "year", from: "", to: "" };

/** A date field's day in the person's own time zone: its first millisecond, or its last. */
const dayEdge = (value: string, end: boolean): number => {
  const [year, month, day] = value.split("-").map(Number);
  return end ? new Date(year, month - 1, day + 1).getTime() - 1 : new Date(year, month - 1, day).getTime();
};

function filterOf({ person, type, period, from, to }: Filters): AuditFilter {
  return {
    ...(person ? { person } : {}),
    ...(type ? { type } : {}),
    ...(period === "7" || period === "30" ? { from: Date.now() - Number(period) * DAY_MS } : {}),
    ...(period === "range" && from ? { from: dayEdge(from, false) } : {}),
    ...(period === "range" && to ? { to: dayEdge(to, true) } : {}),
  };
}

const query = (filter: AuditFilter, before: number | null) => new URLSearchParams({
  limit: String(AUDIT_PAGE_DEFAULT),
  ...Object.fromEntries(Object.entries(filter).map(([key, value]) => [key, String(value)])),
  ...(before === null ? {} : { before: String(before) }),
}).toString();

/** The file of the filtered lines, saved by the browser. The sentence to show when it could not be had. */
async function downloadCsv(filter: AuditFilter): Promise<string | null> {
  try {
    const res = await fetch("/api/identity/audit/export", {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(filter),
    });
    if (!res.ok) return serverErrorText(await res.json().catch(() => ({})), t("identity.error.generic"));
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = "dmzbot-audit.csv";
    link.click();
    URL.revokeObjectURL(url);
    return null;
  } catch {
    return t("identity.error.unreachable");
  }
}

const isPermission = (value: string): value is (typeof PERMISSIONS)[number] => (PERMISSIONS as readonly string[]).includes(value);
const LABELS = ["added", "removed", "requiresCode", "profile", "state", "mfaException", "name", "permissions", "rows", "type", "filtered", "verified"];

function detailValue(key: string, value: string | number | boolean): string {
  if (typeof value === "boolean") return value ? t("audit.value.yes") : t("audit.value.no");
  if (key === "added" || key === "removed") {
    return String(value).split(",").map((id) => (isPermission(id) ? t(`permission.${id}.name` as LocaleKey) : id)).join(", ");
  }
  if (key === "profile" && (value === "owner" || value === "admin" || value === "member")) return t(`identity.role.${value}` as LocaleKey);
  if (key === "state" && (value === "active" || value === "invited" || value === "disabled")) return t(`identity.people.${value}` as LocaleKey);
  if (key === "type" && (AUDIT_GROUPS as readonly string[]).includes(String(value))) return t(`identity.audit.group.${value}` as LocaleKey);
  return String(value);
}

function AuditLine({ line }: { line: AuditEvent }) {
  const [open, setOpen] = useState(false);
  const sentence = useId();
  const details = Object.entries(line.details).filter((entry): entry is [string, string | number | boolean] => entry[1] !== null && entry[1] !== "");
  return (
    <li className="py-2.5">
      <p id={sentence} dir="auto" className="break-words text-[14px] text-ink">{auditSentence(line)}</p>
      <p className="break-words text-[12px] text-ink-secondary">
        <time dateTime={new Date(line.at).toISOString()} className="tabular-nums">{new Date(line.at).toLocaleString(intlLocale())}</time>
        {line.ipPrefix ? ` · ${line.ipPrefix}` : ""}
      </p>
      {details.length > 0 && (
        <button type="button" aria-expanded={open} aria-describedby={sentence} onClick={() => setOpen(!open)}
          className="flex min-h-11 cursor-pointer items-center gap-1 text-[12px] text-ink-secondary hover:text-ink sm:min-h-6">
          <ChevronRight size={12} aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", open && "rotate-90")} />
          {t("identity.audit.details")}
        </button>
      )}
      {open && (
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-lg bg-inset p-2 text-[12px]">
          {details.map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-ink-secondary">{LABELS.includes(key) ? t(`audit.detail.${key}` as LocaleKey) : key}</dt>
              <dd dir="auto" className="break-words text-ink">{detailValue(key, value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

export function IdentityAudit() {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  // Only the newest question's answer counts: a slow one for older filters must not land on top.
  const asked = useRef(0);
  const filter = useMemo(() => filterOf(filters), [filters]);
  const narrowed = Object.keys(filter).length > 0;

  const load = useCallback(async (before: number | null) => {
    const mine = before === null ? (asked.current += 1) : asked.current;
    setBusy(true); setError(null);
    if (before === null) { setEvents(null); setNext(null); }
    const result = await identityGet<AuditPage>(`/api/identity/audit?${query(filter, before)}`);
    if (mine !== asked.current) return;
    setBusy(false);
    if (!result.ok) { setError(result.refusal.message); return; }
    setEvents((current) => [...(before === null ? [] : current ?? []), ...result.data.events]);
    setNext(result.data.nextBefore);
  }, [filter]);
  useEffect(() => { void load(null); }, [load]);
  useEffect(() => {
    void identityGet<{ people: { id: string; name: string }[] }>("/api/identity/audit/people").then((result) => { if (result.ok) setPeople(result.data.people ?? []); });
  }, []);

  const set = (patch: Partial<Filters>) => setFilters((current) => ({ ...current, ...patch }));
  const exportCsv = async () => {
    setExporting(true); setExportError(null);
    setExportError(await downloadCsv(filter));
    setExporting(false);
  };

  return (
    <SettingsGroup label={t("identity.audit.title")} block="identity-audit" footnote={t("identity.audit.footnote")}
      actions={<button type="button" disabled={exporting} className={smallButton} onClick={() => void exportCsv()}>{t("activity.export")}</button>}>
      <SettingsRows>
        <SettingRow title={t("identity.audit.person")}>
          <Select aria-label={t("identity.audit.person")} value={filters.person} onChange={(event) => set({ person: event.target.value })}>
            <option value="">{t("identity.audit.anyone")}</option>
            {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </Select>
        </SettingRow>
        <SettingRow title={t("identity.audit.type")}>
          <Select aria-label={t("identity.audit.type")} value={filters.type} onChange={(event) => set({ type: event.target.value as Filters["type"] })}>
            <option value="">{t("identity.audit.allTypes")}</option>
            {AUDIT_GROUPS.map((group) => <option key={group} value={group}>{t(`identity.audit.group.${group}` as LocaleKey)}</option>)}
          </Select>
        </SettingRow>
        <SettingRow title={t("identity.audit.period")}>
          <Select aria-label={t("identity.audit.period")} value={filters.period} onChange={(event) => set({ period: event.target.value as Period })}>
            {(["year", "30", "7", "range"] as const).map((period) => <option key={period} value={period}>{t(`identity.audit.period.${period}` as LocaleKey)}</option>)}
          </Select>
          {filters.period === "range" && (
            <>
              <input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => set({ from: event.target.value })}
                aria-label={t("activity.from")} className={cn(SETTINGS_INLINE_INPUT, "w-[140px] text-left")} />
              <input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => set({ to: event.target.value })}
                aria-label={t("activity.to")} className={cn(SETTINGS_INLINE_INPUT, "w-[140px] text-left")} />
            </>
          )}
        </SettingRow>
      </SettingsRows>
      <SettingsRows>
        <div className="px-4 py-1">
          {exportError ? <p role="alert" className="py-2 text-[13px] text-danger">{exportError}</p> : null}
          {events === null && !error ? <DataList label={t("identity.audit.title")} loading /> : null}
          {events?.length === 0 ? <p className="py-3 text-[13px] text-ink-secondary">{t(narrowed ? "identity.audit.noneMatching" : "identity.audit.none")}</p> : null}
          {events && events.length > 0 ? (
            <ul aria-label={t("identity.audit.title")} className="divide-y divide-hairline/40">
              {events.map((line) => <AuditLine key={line.seq} line={line} />)}
            </ul>
          ) : null}
          {error ? (
            <div className="flex flex-wrap items-center gap-3 py-2">
              <p role="alert" className="text-[13px] text-danger">{error}</p>
              <button type="button" className={smallButton} onClick={() => void load(events && next !== null ? next : null)}>{t("common.tryAgain")}</button>
            </div>
          ) : null}
          {next !== null && !error ? (
            <div className="py-3"><button type="button" disabled={busy} className={smallButton} onClick={() => void load(next)}>{t("identity.audit.older")}</button></div>
          ) : null}
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}
