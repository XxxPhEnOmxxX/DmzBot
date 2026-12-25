// The pages an automation may make public by itself (ADR 0026), as its responsible lists them on the mandate step.
import { X } from "lucide-react";

import type { Mandate } from "../../../shared/mandate.ts";
import { t } from "@/lib/i18n";

type Page = NonNullable<Mandate["publicPages"]>[number];
export interface PageDraft { source: string; days: string }
export const NO_DRAFT: PageDraft = { source: "", days: "" };
/** The list's own bound (shared/mandate.ts). */
const MAX_PAGES = 50;

/** The list with what is still typed in, so Confirm never drops it. */
export function withDraft(pages: readonly Page[], draft: PageDraft, bot: string): Page[] {
  const source = draft.source.trim(), days = Math.round(Number(draft.days));
  return source ? [...pages, { bot, source, days: days >= 1 ? Math.min(days, 3650) : null }] : [...pages];
}

export function PublicPages({ pages, bot, may, draft, onDraft, onChange }: {
  pages: readonly Page[]; bot: string; may: boolean; draft: PageDraft;
  onDraft(draft: PageDraft): void; onChange(pages: Page[]): void;
}) {
  const field = "rounded-lg border border-hairline/60 bg-inset px-2 py-1 text-ink";
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-tertiary">{t("automations.mandate.pages")}</legend>
      <p className="text-[12px] text-ink-secondary">{t("automations.mandate.pagesEffect")}</p>
      <ul className="space-y-1">
        {pages.map((page, index) => (
          <li key={`${page.bot}:${page.source}:${index}`} className="flex items-center gap-2 text-[13px]">
            <code dir="ltr" className="min-w-0 flex-1 truncate text-ink" title={page.source}>{page.source}</code>
            <span className="shrink-0 text-ink-secondary">{page.days === null ? t("automations.mandate.pageNoDate") : t("automations.mandate.pageDays", { days: page.days })}</span>
            <button type="button" onClick={() => onChange(pages.filter((_, at) => at !== index))} aria-label={t("automations.mandate.pageRemove", { source: page.source })} className="rounded-full p-1.5 text-ink-secondary hover:bg-raised hover:text-ink"><X size={14} /></button>
          </li>
        ))}
      </ul>
      {may && pages.length < MAX_PAGES && (
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <input aria-label={t("automations.mandate.pageSource")} placeholder={t("automations.mandate.pageSource")} value={draft.source} maxLength={1024} onChange={(event) => onDraft({ ...draft, source: event.target.value })} className={`${field} min-w-0 basis-full`} />
          <label className="flex items-center gap-2 text-ink-secondary">{t("automations.mandate.pageValidityShort")}
            <input aria-label={t("automations.mandate.pageValidity")} placeholder={t("automations.mandate.pageNoDate")} type="number" min={1} max={3650} value={draft.days} onChange={(event) => onDraft({ ...draft, days: event.target.value })} className={`${field} w-28`} />
          </label>
          <button type="button" disabled={!draft.source.trim()} onClick={() => { onChange(withDraft(pages, draft, bot)); onDraft(NO_DRAFT); }} className="ui-button ui-button-sm">{t("automations.mandate.pageAdd")}</button>
        </div>
      )}
    </fieldset>
  );
}
