// Settings → Activity, in server mode: what the identity audit recorded, newest first, a page at a time. Read only: it
// shows names, the event code and the address prefix, never the chain's hashes.
import { useCallback, useEffect, useState } from "react";

import { DataList, type DataListRow } from "@/components/DataList";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { intlLocale, t } from "@/lib/i18n";
import { AUDIT_PAGE_DEFAULT, type AuditEvent, type AuditPage } from "../../shared/identity/types";
import { identityGet } from "./identity-api";

const who = (name: string | null, id: string) => name ?? id;

export function IdentityAudit() {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (before: number | null) => {
    setBusy(true); setError(null);
    const result = await identityGet<AuditPage>(`/api/identity/audit?limit=${AUDIT_PAGE_DEFAULT}${before === null ? "" : `&before=${before}`}`);
    setBusy(false);
    if (!result.ok) { setError(result.refusal.message); return; }
    setEvents((current) => [...(before === null ? [] : current ?? []), ...result.data.events]);
    setNext(result.data.nextBefore);
  }, []);
  useEffect(() => { void load(null); }, [load]);

  const rows: DataListRow[] | undefined = events?.map((line) => ({
    id: String(line.seq),
    title: line.event,
    meta: [
      new Date(line.at).toLocaleString(intlLocale()),
      who(line.actorName, line.actor),
      line.target && line.target !== line.actor ? who(line.targetName, line.target) : null,
      line.ipPrefix,
    ].filter(Boolean).join(" · "),
  }));

  return (
    <SettingsGroup label={t("identity.audit.title")} block="identity-audit" footnote={t("identity.audit.footnote")}>
      <SettingsRows>
        <div className="px-4 py-1">
          <DataList label={t("identity.audit.title")} rows={rows} loading={!events && !error} empty={t("identity.audit.none")} />
          {error ? <p role="alert" className="py-2 text-[13px] text-danger">{error}</p> : null}
          {next !== null ? (
            <div className="py-3"><button type="button" disabled={busy} className="ui-button ui-button-md rounded-full" onClick={() => void load(next)}>{t("identity.audit.older")}</button></div>
          ) : null}
        </div>
      </SettingsRows>
    </SettingsGroup>
  );
}
