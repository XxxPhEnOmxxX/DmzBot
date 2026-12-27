// An automation whose words came through a messenger or from outside, and that its author has not confirmed: it runs
// without their administrative permissions until then (ADR 0021, amendment 2026-12-27-84).
import { useState } from "react";

import { useFollowUp } from "@/lib/automation-activity";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";

/** `seen`: the version on the screen, an automation's `updatedAt` or an entry channel's `revision`. */
export function UnconfirmedNotice({ id, seen, onConfirmed }: { id: string; seen: number; onConfirmed: () => void }) {
  const { followUp } = useFollowUp(id, [seen]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const responsible = followUp?.responsible;
  const confirm = async () => {
    setBusy(true);
    setError("");
    try { await api(`/api/automations/${id}/confirm`, { method: "POST", body: JSON.stringify({ seen }) }); onConfirmed(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  };
  return (
    <div data-automation-unconfirmed="" className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-[13px]">
      <p className="text-ink">{responsible && !responsible.you ? t("automations.unconfirmed.other", { name: responsible.name ?? t("automations.followUp.nobody") }) : t("automations.unconfirmed.yours")}</p>
      {responsible?.you && <button type="button" disabled={busy} onClick={() => void confirm()} className="ui-button ui-button-sm">{t("automations.unconfirmed.confirm")}</button>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  );
}
