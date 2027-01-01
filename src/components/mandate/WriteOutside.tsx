// The part of the mandate step where an automation is let write first to people outside (2026-12-27-97). The server decides
// which automations may, which sources serve each, and checks what is saved; this asks for what it needs.
import { useId } from "react";

import { isCallingCode } from "../../../shared/calling-codes.ts";
import { mandateSchema, WRITE_OUTSIDE_PER_DAY_MAX, writesNoMore, type Mandate } from "../../../shared/mandate.ts";
import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import { LoadFailed } from "../LoadFailed";
import { TextField } from "../TextField";
import { type SourceApp, ToolPicker, toolNamed } from "./ToolPicker";

export type { SourceApp };

// The server's own limit, read from its schema: the screen takes no more than it does.
const REASON_MAX = mandateSchema.shape.writeOutside.unwrap().shape.reason.maxLength!;

/** Where the number may come from, as the server says for this automation. */
export type OutsideSource = NonNullable<Mandate["writeOutside"]>["source"]["kind"];

export interface OutsideDraft { on: boolean; to: string; reason: string; from: OutsideSource; field: string; tool: string; country: string; perDay: string; agreed: boolean }

export function writeOutsideDraft(had: Mandate["writeOutside"]): OutsideDraft {
  const source = had?.source;
  return {
    on: Boolean(had), to: had?.to ?? "", reason: had?.reason ?? "", from: source?.kind ?? "event",
    field: source?.kind === "event" ? source.field : "", tool: source?.kind === "tool" ? source.tool : "",
    country: had?.defaultCountry ?? "", perDay: had ? String(had.perDay) : "", agreed: had?.agreed === true,
  };
}

const fromOf = (draft: OutsideDraft, sources: OutsideSource[]): OutsideSource => sources.includes(draft.from) ? draft.from : sources[0]!;

/** A source of the number that cannot be used, which is not the same as one still to be chosen. */
export function sourceUnavailable(draft: OutsideDraft, sources: OutsideSource[], apps: SourceApp[]): boolean {
  return fromOf(draft, sources) === "tool" && !toolNamed(apps, draft.tool) && (!apps.length || draft.tool !== "");
}

/** Null while it is off or something is missing. A tool out of the list serves only what writes no more than `had`. */
export function writeOutsideOf(draft: OutsideDraft, sources: OutsideSource[], apps: SourceApp[] = [], had?: Mandate["writeOutside"], declares = false): NonNullable<Mandate["writeOutside"]> | null {
  const to = draft.to.trim(), reason = draft.reason.trim(), country = draft.country.trim(), perDay = Number(draft.perDay);
  const from = fromOf(draft, sources), named = (from === "event" ? draft.field : draft.tool).trim();
  if (!draft.on || !to || !reason || !named || (country && !isCallingCode(country))) return null;
  if (declares && !draft.agreed) return null;
  if (!/^\d+$/.test(draft.perDay.trim()) || perDay < 1 || perDay > WRITE_OUTSIDE_PER_DAY_MAX) return null;
  // A connected app alone serves as a tool: one of the person's own servers is refused.
  const source = from === "event" ? { kind: from, field: named } : { kind: from, server: "composio", tool: named };
  const made = { to, reason, source, perDay, ...(country && { defaultCountry: country }), ...(draft.agreed && { agreed: true as const }) };
  return from === "tool" && !toolNamed(apps, named) && !writesNoMore(made, had) ? null : made;
}

export function WriteOutside({ draft, sources, apps, failed = false, declares = false, onDraft, onRetry }: { draft: OutsideDraft; sources: OutsideSource[]; apps: SourceApp[]; failed?: boolean; declares?: boolean; onDraft(next: OutsideDraft): void; onRetry(): void }) {
  const id = useId();
  const from = fromOf(draft, sources);
  const noTool = (source: OutsideSource) => source === "tool" && !apps.length && from !== "tool";
  const set = <Key extends keyof OutsideDraft>(key: Key) => (value: OutsideDraft[Key]) => {
    // What was declared is about these people and where their number comes from: another of either is declared again.
    const other = (key === "to" || key === "reason" || key === "from" || key === "field" || key === "tool") && draft[key] !== value;
    onDraft({ ...draft, [key]: value, ...(other && { agreed: false }) });
  };
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.mandate.writeOutside.title")}</legend>
      <label className="flex items-start gap-2 text-[13px] text-ink">
        <input type="checkbox" checked={draft.on} onChange={(event) => set("on")(event.target.checked)} className="mt-0.5" />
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
        {sources.length > 1 && (
          <fieldset className="space-y-1.5">
            <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("automations.mandate.writeOutside.from")}</legend>
            {sources.map((source) => (
              <label key={source} className={cn("flex items-start gap-2 text-[13px] text-ink", noTool(source) && "opacity-50")}>
                <input type="radio" name={`${id}-from`} checked={from === source} disabled={noTool(source)} onChange={() => set("from")(source)} className="mt-0.5" />
                {t(source === "event" ? "automations.mandate.writeOutside.fromEvent" : "automations.mandate.writeOutside.fromTool")}
              </label>
            ))}
          </fieldset>
        )}
        {sources.length === 1 && sources[0] === "tool" && (
          <div className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-ink-secondary">{t("automations.mandate.writeOutside.from")}</span>
            <span className="text-[13px] text-ink">{t("automations.mandate.writeOutside.fromTool")}</span>
          </div>
        )}
        {sources.includes("tool") && !apps.length && (failed
          ? <LoadFailed text={t("automations.mandate.writeOutside.toolsFailed")} onRetry={onRetry} className="text-[12px]" />
          : <p className="text-[12px] text-ink-secondary">{t("automations.mandate.writeOutside.noApp")}</p>)}
        {from === "event" && <TextField label={t("automations.mandate.writeOutside.field")} maxLength={200} help={t("automations.mandate.writeOutside.fieldHelp")} autoComplete="off" value={draft.field} onChange={set("field")} />}
        {from === "tool" && (apps.length > 0 || draft.tool !== "") && <ToolPicker apps={apps} unread={failed} value={draft.tool} onPick={set("tool")} />}
        <TextField label={t("automations.mandate.writeOutside.country")} maxLength={4} help={t("automations.mandate.writeOutside.countryHelp")} autoComplete="off" value={draft.country} onChange={set("country")} />
        <TextField label={t("automations.mandate.writeOutside.perDay")} help={t("automations.mandate.writeOutside.perDayHelp", { max: WRITE_OUTSIDE_PER_DAY_MAX.toLocaleString(intlLocale()) })} autoComplete="off" value={draft.perDay} onChange={set("perDay")} />
        {declares && (
          <label className="flex items-start gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={draft.agreed} aria-describedby={`${id}-agreed-help`} onChange={(event) => set("agreed")(event.target.checked)} className="mt-0.5" />
            <span>{t("automations.mandate.writeOutside.agreed")}<span id={`${id}-agreed-help`} className="block text-[12px] text-ink-secondary">{t("automations.mandate.writeOutside.agreedHelp")}</span></span>
          </label>
        )}
      </div>}
    </fieldset>
  );
}
