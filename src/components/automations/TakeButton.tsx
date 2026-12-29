// Taking another person's automation over, from the screen (ADR 0027): asks once, then POST .../take. Who may is the
// server's to say (server/host/take.ts).
import { useState } from "react";

import type { Automation } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";

/** Paused for want of authority; "awaiting-author" is a restored one, which has its own words. */
export const AUTHORITY_PAUSES: ReadonlySet<string> = new Set(["no-author", "author-inactive", "author-lacks-permission", "author-lacks-access"]);

const PATH: Record<Exclude<Automation["kind"], "channel">, string> = { schedule: "routines", webhook: "webhooks", app: "app-triggers" };

export function TakeButton({ automation, label, onTaken }: { automation: Pick<Automation, "id" | "name"> & { kind: Exclude<Automation["kind"], "channel"> }; label: string; onTaken: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const take = async () => {
    if (!window.confirm(t("automations.take.confirm", { name: automation.name }))) return;
    setBusy(true);
    setError("");
    try { await api(`/api/${PATH[automation.kind]}/${automation.id}/take`, { method: "POST" }); onTaken(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void take()} className="ui-button ui-button-sm">{label}</button>
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </>
  );
}
