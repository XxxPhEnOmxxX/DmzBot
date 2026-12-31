import { t } from "@/lib/i18n";
import type { LinkOperation, LinkTerms } from "@/lib/studio/link-drag";
import { MovePreview } from "./MovePreview";
import type { Asking } from "./use-studio-changes";

const CAN = ["ask", "work", "notify"] as const;
const WORDS = { ask: "agentLinks.can.ask", work: "agentLinks.can.work", notify: "agentLinks.can.notify" } as const;
const numberOf = (value: string, most: number) => (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= most ? Number(value) : undefined);

/** A link asked for on the map: what it would let through, and the terms it is asked with. Nothing here releases anything. */
export function LinkPreview({ from, to, operation, preview, error, sending, onTerms, onApply, onCancel }: Pick<Asking, "preview" | "error" | "sending"> & {
  from: string;
  to: string;
  operation: LinkOperation;
  onTerms: (terms: LinkTerms) => void;
  onApply: () => void;
  onCancel: () => void;
}) {
  const can = operation.can ?? ["ask"], units = operation.from.kind === "group" && operation.to.kind === "group";
  const box = (label: string, checked: boolean, onChange: (checked: boolean) => void) => <label className="flex min-h-8 items-center gap-2 text-[13px] leading-[18px] touch:min-h-10">
    <input type="checkbox" checked={checked} disabled={sending} onChange={(event) => onChange(event.target.checked)} />{label}
  </label>;
  const number = (label: string, empty: string, value: number | undefined, most: number, set: (value: number | undefined) => void) => <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] leading-[18px]">
    {label}<input inputMode="numeric" placeholder={empty} defaultValue={value ?? ""} disabled={sending} onBlur={(event) => { const next = numberOf(event.target.value, most); if (next !== value) set(next); }}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} className="w-full rounded-lg border border-hairline bg-inset px-2.5 py-1.5 text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-focus" />
  </label>;
  return <MovePreview tall title={t("studio.link.ask", { from, to })} applyLabel={t("studio.link.make")} name={from} to={to} preview={preview} error={error} sending={sending} onApply={onApply} onCancel={onCancel}>
    <fieldset className="mt-3 flex flex-col gap-2">
      <legend className="text-[13px] font-medium leading-[18px]">{t("agentLinks.limitCan")}</legend>
      <div className="flex flex-wrap gap-x-4">{CAN.map((one) => <span key={one}>{box(t(WORDS[one]), can.includes(one), (checked) => {
        const next = CAN.filter((each) => (each === one ? checked : can.includes(each)));
        // A link that lets nothing through is none.
        if (next.length) onTerms({ can: next });
      })}</span>)}</div>
      <div className="flex items-end gap-3">
        {number(t("agentLinks.limitRounds"), t("studio.link.usualRounds"), operation.rounds, 100, (rounds) => onTerms({ rounds }))}
        {number(t("agentLinks.limitDays"), t("studio.link.noEnd"), operation.days, 3650, (days) => onTerms({ days }))}
      </div>
      {units && box(t("agentLinks.allBots"), operation.allBots === true, (allBots) => onTerms({ allBots }))}
      {box(t("studio.link.bothWays"), operation.bothWays === true, (bothWays) => onTerms({ bothWays }))}
    </fieldset>
  </MovePreview>;
}
