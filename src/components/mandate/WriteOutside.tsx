// The part of the mandate step where an automation is let write first to people outside (2026-12-27-97). The server decides
// which automations may and checks what is saved; this asks for the four things it needs.
import { useId } from "react";

import { mandateSchema, WRITE_OUTSIDE_PER_DAY_MAX, type Mandate } from "../../../shared/mandate.ts";
import { intlLocale, t } from "@/lib/i18n";
import { TextField } from "../TextField";

// The server's own limit, read from its schema: the screen takes no more than it does.
const REASON_MAX = mandateSchema.shape.writeOutside.unwrap().shape.reason.maxLength!;

export interface OutsideDraft { on: boolean; to: string; reason: string; field: string; perDay: string }

export function writeOutsideDraft(had: Mandate["writeOutside"]): OutsideDraft {
  return { on: Boolean(had), to: had?.to ?? "", reason: had?.reason ?? "", field: had?.source.kind === "event" ? had.source.field : "", perDay: had ? String(had.perDay) : "" };
}

/** Null while it is off or something is missing. */
export function writeOutsideOf(draft: OutsideDraft): NonNullable<Mandate["writeOutside"]> | null {
  const to = draft.to.trim(), reason = draft.reason.trim(), field = draft.field.trim(), perDay = Number(draft.perDay);
  if (!draft.on || !to || !reason || !field || !/^\d+$/.test(draft.perDay.trim()) || perDay < 1 || perDay > WRITE_OUTSIDE_PER_DAY_MAX) return null;
  return { to, reason, source: { kind: "event", field }, perDay };
}

export function WriteOutside({ draft, onDraft }: { draft: OutsideDraft; onDraft(next: OutsideDraft): void }) {
  const id = useId();
  const set = (key: "to" | "reason" | "field" | "perDay") => (value: string) => onDraft({ ...draft, [key]: value });
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.mandate.writeOutside.title")}</legend>
      <label className="flex items-start gap-2 text-[13px] text-ink">
        <input type="checkbox" checked={draft.on} onChange={(event) => onDraft({ ...draft, on: event.target.checked })} className="mt-0.5" />
        <span>{t("automations.mandate.writeOutside.allow")}<span className="block text-[12px] text-ink-secondary">{t("automations.mandate.writeOutside.allowWhy")}</span></span>
      </label>
      {draft.on && <div className="flex flex-col gap-3 pt-1">
        <TextField label={t("automations.mandate.writeOutside.to")} maxLength={300} autoComplete="off" value={draft.to} onChange={set("to")} />
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-reason`} className="text-[12px] font-medium text-ink-secondary">{t("automations.mandate.writeOutside.reason")}</label>
          <textarea id={`${id}-reason`} dir="auto" rows={3} maxLength={REASON_MAX} aria-describedby={`${id}-reason-help`} value={draft.reason} onChange={(event) => set("reason")(event.target.value)}
            className="w-full resize-none rounded-md border border-ink/50 bg-inset px-3 py-2 text-[14px] text-ink outline-none focus:border-accent-border" />
          <p id={`${id}-reason-help`} className="text-[12px] text-ink-secondary">{t("automations.mandate.writeOutside.reasonHelp", { max: REASON_MAX })}</p>
        </div>
        <TextField label={t("automations.mandate.writeOutside.field")} maxLength={200} help={t("automations.mandate.writeOutside.fieldHelp")} autoComplete="off" value={draft.field} onChange={set("field")} />
        <TextField label={t("automations.mandate.writeOutside.perDay")} help={t("automations.mandate.writeOutside.perDayHelp", { max: WRITE_OUTSIDE_PER_DAY_MAX.toLocaleString(intlLocale()) })} autoComplete="off" value={draft.perDay} onChange={set("perDay")} />
      </div>}
    </fieldset>
  );
}
