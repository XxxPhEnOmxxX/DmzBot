// The choice of who may use a resource of the company (ADR 0025): all bots, these bots or nobody.
import { useId } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { ReleaseChoice as Choice, ReleaseState } from "@/lib/resource-grants";

export const choiceOf = (state: ReleaseState | undefined): Choice =>
  state?.all ? { scope: "all" } : state?.bots.length ? { scope: "bots", bots: state.bots } : { scope: "none" };

export function ReleaseChoiceFields({ value, onChange, bots, disabled = false }: {
  value: Choice;
  onChange(next: Choice): void;
  bots: ReadonlyArray<{ id: string; name: string }>;
  disabled?: boolean;
}) {
  const name = useId();
  const chosen = value.scope === "bots" ? value.bots : [];
  const option = (scope: Choice["scope"], label: string) => (
    <label className="flex min-h-7 items-center gap-2 text-[13px] text-ink">
      <input type="radio" name={name} className="accent-accent" checked={value.scope === scope}
        onChange={() => onChange(scope === "bots" ? { scope, bots: chosen } : { scope })} />
      {label}
    </label>
  );
  return (
    <fieldset className="flex min-w-0 flex-col gap-0.5" disabled={disabled}>
      <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("release.title")}</legend>
      {option("all", t("release.all"))}
      {option("bots", t("release.these"))}
      {value.scope === "bots" && (
        <div className={cn("ms-6 flex min-w-0 flex-col gap-0.5", bots.length > 6 && "max-h-44 overflow-y-auto")}>
          {bots.length === 0 && <p className="text-[12px] text-ink-secondary">{t("release.noBots")}</p>}
          {bots.map((bot) => (
            <label key={bot.id} className="flex min-h-7 items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" className="accent-accent" checked={chosen.includes(bot.id)}
                onChange={(event) => onChange({ scope: "bots", bots: event.target.checked ? [...chosen, bot.id] : chosen.filter((id) => id !== bot.id) })} />
              <span className="min-w-0 truncate">{bot.name}</span>
            </label>
          ))}
        </div>
      )}
      {option("none", t("release.none"))}
    </fieldset>
  );
}
