// The installation's two settings of the links between agents (2026-12-13-14, L5b): who may link people's agents (Q779)
// and the rounds of a link that names none. The same two the DmzBot of who administers changes by conversation.
import { useState, type FormEvent } from "react";

import { Segmented, SettingRow, SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { TextField } from "@/components/TextField";
import { useAgentLinks } from "@/lib/agent-links";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { LinkPolicy } from "../../../shared/agent-link";
import { ADD_BESIDE_FIELD } from "./agent-network/AgentNetworkSection";

const POLICIES = ["owners", "admin", "nobody"] as const satisfies readonly LinkPolicy[];
const HELP = { owners: "agentLinks.settings.policy.ownersHelp", admin: "agentLinks.settings.policy.adminHelp", nobody: "agentLinks.settings.policy.nobodyHelp" } as const;

export function AgentLinkSettings() {
  const state = useAgentLinks();
  const [draft, setDraft] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");

  const save = async (change: { policy?: LinkPolicy; rounds?: number }) => {
    setSaving("saving"); setError(null);
    try {
      await api("/api/agent-links/settings", { method: "PUT", body: JSON.stringify(change) });
      await state.refresh();
      setSaving("saved");
      return true;
    } catch (cause) {
      setSaving("idle");
      setError(cause instanceof Error ? cause.message : t("agentLinks.actionFailed"));
      return false;
    }
  };

  const settings = state.settings;
  const rounds = draft ?? String(settings?.rounds ?? "");
  const saveRounds = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(rounds);
    if (!Number.isInteger(value) || value < 1 || value > 100) { setFieldError(t("agentLinks.settings.roundsError")); return; }
    if (await save({ rounds: value })) setDraft(null);
  };

  return (
    <div data-settings-block="agent-links" className="scroll-mt-4">
      <SettingsGroup label={t("agentLinks.settings.title")}>
        {state.status === "loading" && <p role="status" className="px-4 py-3 text-[13px] text-ink-secondary">{t("common.checking")}</p>}
        {state.status === "failed" && (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <p className="min-w-0 flex-1 text-[13px] text-ink-secondary">{t("agentLinks.loadFailed")}</p>
            <button type="button" className="ui-button ui-button-sm" onClick={state.reload}>{t("common.tryAgain")}</button>
          </div>
        )}
        {settings && (
          <>
            <SettingsRows>
              <SettingRow title={t("agentLinks.settings.policy")} subtitle={t(HELP[settings.policy])}>
                <Segmented<LinkPolicy> label={t("agentLinks.settings.policy")} value={settings.policy} disabled={saving === "saving"}
                  onChange={(policy) => { if (policy !== settings.policy) void save({ policy }); }}
                  options={POLICIES.map((value) => ({ value, label: t(`agentLinks.settings.policy.${value}`) }))} />
              </SettingRow>
              <form noValidate onSubmit={(event) => void saveRounds(event)} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
                <TextField label={t("agentLinks.settings.rounds")} value={rounds} onChange={(value) => { setDraft(value); setFieldError(null); }}
                  help={t("agentLinks.settings.roundsHelp")} error={fieldError} autoComplete="off" className="min-w-0 flex-1" />
                <button type="submit" disabled={saving === "saving"} className={ADD_BESIDE_FIELD}>{t("common.save")}</button>
              </form>
            </SettingsRows>
            <p role="status" className="min-h-4 px-4 text-[12px] leading-4 text-ink-secondary">
              {saving === "saving" ? t("common.saving") : saving === "saved" ? t("common.saved") : ""}
            </p>
            {error && <p role="alert" className="px-4 text-[12px] leading-4 text-danger">{error}</p>}
          </>
        )}
      </SettingsGroup>
    </div>
  );
}
