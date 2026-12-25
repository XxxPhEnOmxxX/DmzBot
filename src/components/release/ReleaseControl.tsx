// "Used by …" on a resource of the company, and the panel that changes who may use it.
import { useId, useState } from "react";

import { t } from "@/lib/i18n";
import { saveRelease, useResourceGrants, type ReleaseChoice, type ReleaseState } from "@/lib/resource-grants";
import { useStoreSelector } from "@/state/store-select";
import type { ResourceKey } from "../../../shared/resource-grants";
import { choiceOf, ReleaseChoiceFields, useGroups } from "./ReleaseChoice";

export function releaseSummary(state: ReleaseState | undefined, bots: ReadonlyArray<{ id: string; name: string }>, groups: ReadonlyArray<{ id: string; name: string }> = []): string {
  if (state?.all) return t("release.usedByAll");
  const named = state?.bots.length ?? 0, grouped = state?.groups?.length ?? 0;
  if (grouped) {
    const sole = grouped === 1 && !named ? groups.find((group) => group.id === state!.groups![0]) : undefined;
    return sole ? t("release.usedByGroup", { name: sole.name }) : t("release.usedByMixed", { bots: named, groups: grouped });
  }
  if (named === 0) return t("release.usedByNone");
  const only = named === 1 ? bots.find((bot) => bot.id === state!.bots[0]) : undefined;
  return only ? t("release.usedByOne", { name: only.name }) : t("release.usedByCount", { count: named });
}

export function ReleaseControl({ resource, name }: { resource: ResourceKey; name: string }) {
  const { grants, error: unread, refresh } = useResourceGrants();
  const everyBot = useStoreSelector((state) => state.bots) ?? [];
  const bots = everyBot.filter((bot) => !bot.hidden);
  const groups = useGroups();
  const [draft, setDraft] = useState<ReleaseChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextTurn, setNextTurn] = useState(false);
  const panel = useId();

  if (!grants) {
    if (!unread) return <div className="mt-1.5 min-h-5 text-[12px] text-ink-secondary">{t("common.checking")}</div>;
    return (
      <div role="alert" className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-danger">
        {t("release.loadError")}
        <button type="button" onClick={() => void refresh()} className="underline underline-offset-2">{t("connectors.action.retry")}</button>
      </div>
    );
  }
  const state = grants[resource];
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const { takesEffect } = await saveRelease(resource, draft);
      setNextTurn(takesEffect === "next-turn");
      setDraft(null);
    } catch (cause) {
      setError(t("release.saveError", { reason: cause instanceof Error ? cause.message : String(cause) }));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div data-release={resource} className="mt-1.5 min-w-0">
      <div className="flex min-w-0 items-center gap-2 text-[12px] leading-5 text-ink-secondary">
        <span className="min-w-0 truncate">{releaseSummary(state, everyBot, groups)}</span>
        <button type="button" aria-expanded={draft !== null} aria-controls={panel} aria-label={t("release.changeAria", { name })}
          onClick={() => { setError(null); setNextTurn(false); setDraft((current) => (current ? null : choiceOf(state))); }}
          className="ms-auto shrink-0 rounded-full px-2 text-[12px] font-medium leading-5 text-accent-text transition-colors hover:bg-raised-hover">
          {t("release.change")}
        </button>
      </div>
      <div id={panel} hidden={draft === null}>
        {draft && (
          <div className="mt-2 rounded-lg bg-inset px-3 py-2.5">
            <ReleaseChoiceFields value={draft} onChange={setDraft} bots={bots} disabled={saving} />
            {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} disabled={saving} className="ui-button ui-button-sm ui-button-ghost">{t("release.cancel")}</button>
              <button type="button" onClick={() => void save()} disabled={saving} className="ui-button ui-button-sm ui-button-primary">{t("release.save")}</button>
            </div>
          </div>
        )}
      </div>
      {nextTurn && draft === null && <p role="status" className="mt-1 text-[12px] text-ink-secondary">{t("release.nextTurn")}</p>}
    </div>
  );
}
