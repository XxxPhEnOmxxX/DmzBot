// The choice of who may use a resource of the company (ADR 0025): all bots, these bots and groups, or nobody.
import { useCallback, useEffect, useId, useState } from "react";
import { Search } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { loadOrg } from "@/lib/org-api";
import { useOrgChanges } from "@/lib/org-events";
import type { ReleaseChoice as Choice, ReleaseState } from "@/lib/resource-grants";

export const choiceOf = (state: ReleaseState | undefined): Choice =>
  state?.all ? { scope: "all" }
    : state?.bots.length || state?.groups?.length ? { scope: "bots", bots: state.bots, ...(state.groups ? { groups: state.groups } : {}) }
    : { scope: "none" };

/** The groups there are, by name; none where there is no structure or it cannot be read. */
export function useGroups(enabled = true): ReadonlyArray<{ id: string; name: string }> {
  const [groups, setGroups] = useState<ReadonlyArray<{ id: string; name: string }>>([]);
  const load = useCallback(async () => {
    if (!enabled) return;
    const result = await loadOrg();
    if (result.ok) setGroups(result.data.units ?? []);
  }, [enabled]);
  useEffect(() => { void load(); }, [load]);
  useOrgChanges(() => void load());
  return groups;
}

/** More bots than this and the list gets a search box. */
const SEARCH_FROM = 9;

export function ReleaseChoiceFields({ value, onChange, bots, disabled = false, seed = [] }: {
  value: Choice;
  onChange(next: Choice): void;
  bots: ReadonlyArray<{ id: string; name: string }>;
  disabled?: boolean;
  /** Checked when "these bots" is first chosen. */
  seed?: string[];
}) {
  const name = useId();
  const [query, setQuery] = useState("");
  const chosen = value.scope === "bots" ? value.bots : seed;
  const groups = useGroups();
  const inGroups = value.scope === "bots" ? value.groups ?? [] : [];
  const these = (bots: string[], to = inGroups): Choice => ({ scope: "bots", bots, ...(groups.length ? { groups: to } : {}) });
  const needle = query.trim().toLowerCase();
  const shown = needle ? bots.filter((bot) => bot.name.toLowerCase().includes(needle)) : bots;
  const option = (scope: Choice["scope"], label: string) => (
    <label className="flex min-h-7 items-center gap-2 text-[13px] text-ink">
      <input type="radio" name={name} className="accent-accent" checked={value.scope === scope}
        onChange={() => onChange(scope === "bots" ? these(chosen) : { scope })} />
      {label}
    </label>
  );
  return (
    <fieldset className="flex min-w-0 flex-col gap-0.5" disabled={disabled}>
      <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("release.title")}</legend>
      {option("all", t("release.all"))}
      {option("bots", t(groups.length ? "release.theseAndGroups" : "release.these"))}
      {value.scope === "bots" && (
        <div className="ms-6 flex min-w-0 flex-col gap-0.5">
          {bots.length === 0 && <p className="text-[12px] text-ink-secondary">{t("release.noBots")}</p>}
          {bots.length >= SEARCH_FROM && (
            <label className="mb-1 flex items-center gap-2 rounded-lg border border-hairline/40 bg-card px-2.5 py-1 focus-within:border-focus">
              <Search size={13} aria-hidden="true" className="shrink-0 text-ink-secondary" />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" spellCheck={false}
                placeholder={t("apps.searchBots")} aria-label={t("apps.searchBots")}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none" />
            </label>
          )}
          {needle && shown.length === 0 && <p role="status" className="text-[12px] text-ink-secondary">{t("apps.noBotsMatch")}</p>}
          <div className={cn("flex min-w-0 flex-col gap-0.5", shown.length > 6 && "max-h-44 overflow-y-auto")}>
          {shown.map((bot) => (
            <label key={bot.id} className="flex min-h-7 items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" className="accent-accent" checked={chosen.includes(bot.id)}
                onChange={(event) => onChange(these(event.target.checked ? [...chosen, bot.id] : chosen.filter((id) => id !== bot.id)))} />
              <span className="min-w-0 truncate">{bot.name}</span>
            </label>
          ))}
          </div>
          {groups.length > 0 && (
            <div role="group" aria-label={t("settings.page.groups")} className={cn("mt-1 flex min-w-0 flex-col gap-0.5", groups.length > 6 && "max-h-44 overflow-y-auto")}>
              <span aria-hidden="true" className="text-[12px] font-medium text-ink-secondary">{t("settings.page.groups")}</span>
              {groups.map((group) => (
                <label key={group.id} className="flex min-h-7 items-center gap-2 text-[13px] text-ink">
                  <input type="checkbox" className="accent-accent" checked={inGroups.includes(group.id)}
                    onChange={(event) => onChange(these(chosen, event.target.checked ? [...inGroups, group.id] : inGroups.filter((id) => id !== group.id)))} />
                  <span className="min-w-0 truncate">{group.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {option("none", t("release.none"))}
    </fieldset>
  );
}
