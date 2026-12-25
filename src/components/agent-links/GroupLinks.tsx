// A group's links, on its page (2026-12-13-14, L10b): those with the group at either end, and a new one from its bots to
// another group's. Shown to who manages the group; the server decides what each may do and refuses the rest.
import { useRef, useState } from "react";

import { Select } from "@/components/Select";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { useAgentLinks } from "@/lib/agent-links";
import { t } from "@/lib/i18n";
import { focusChoice } from "./focus-choice";
import { useOrgChanges } from "@/lib/org-events";
import { api, ApiError } from "@/state/api";
import { LinksBody } from "./AgentLinks";

export function GroupLinks({ unitId, units }: { unitId: string; units: ReadonlyArray<{ id: string; name: string }> }) {
  const all = useAgentLinks();
  useOrgChanges(() => void all.refresh());
  const state = { ...all, links: all.links.filter((link) => link.from.groupId === unitId || link.to.groupId === unitId), outside: [] };
  const [to, setTo] = useState("");
  const [allBots, setAllBots] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLDivElement>(null);
  const others = units.filter((unit) => unit.id !== unitId);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/agent-links", { method: "POST", body: JSON.stringify({ fromGroup: unitId, toGroup: to, allBots }) });
      setTo("");
      focusChoice(form.current);
      await state.refresh();
    } catch (refused) {
      setError(t(refused instanceof ApiError && refused.status === 409 ? "agentLinks.exists" : "agentLinks.actionFailed"));
      focusChoice(form.current);
    }
    setBusy(false);
  };

  return (
    <SettingsGroup label={t("agentLinks.title")} block="group-links" footnote={`${t("agentLinks.groupReaders")} ${t("agentLinks.groupNeedsPerson")}`}>
      <SettingsRows>
        <LinksBody state={state} empty={t("agentLinks.groupEmpty")} noted />
        {others.length > 0 && (
          <div ref={form} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            {error && <p role="alert" className="w-full text-[13px] text-danger">{error}</p>}
            <span className="text-[13px] text-ink">{t("agentLinks.newFrom")}</span>
            <Select aria-label={t("agentLinks.newFrom")} value={to} onChange={(event) => setTo(event.target.value)}>
              <option value="">{t("agentLinks.chooseGroup")}</option>
              {others.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
            </Select>
            <label className="flex min-h-[36px] items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" checked={allBots} disabled={busy} onChange={(event) => setAllBots(event.target.checked)} />
              {t("agentLinks.allBots")}
            </label>
            <button type="button" data-group-link-new className="ui-button ui-button-md rounded-full" disabled={busy || !to} onClick={() => void create()}>{t("agentLinks.create")}</button>
          </div>
        )}
      </SettingsRows>
    </SettingsGroup>
  );
}
