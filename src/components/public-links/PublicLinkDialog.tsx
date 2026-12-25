// The person's confirmation of a public link: what goes up and for how long, before anything is public.
import { useEffect, useRef } from "react";
import { ArrowUpRight, Loader2 } from "lucide-react";
import type { PublicLinkValidity, PublicLinkView } from "../../../shared/published-page";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import { Layer } from "../Layer";
import { Select } from "../Select";
import { choiceDays, choicesOf, choiceValue, daysLabel } from "./validity";

export function PublicLinkDialog({ title, pending, validity, busy, problem, onChange, onPreview, onConfirm, onClose }: {
  title: string;
  pending: NonNullable<PublicLinkView["pending"]>;
  validity: PublicLinkValidity;
  busy: boolean;
  problem: string;
  /** A different date or way of following is a new request: what is confirmed is always what is shown. */
  onChange(next: { days: number | null; live: boolean }): void;
  /** Opens the frozen copy that Confirm would put up. */
  onPreview(): void;
  onConfirm(): void;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useModalDialog(dialog, onClose);
  // Never the confirm button: a stray Enter publishes nothing.
  useEffect(() => cancel.current?.focus(), []);
  const choices = choicesOf(validity);
  return (
    <Layer modal>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 sm:p-6"
        onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
        <div ref={dialog} role="dialog" aria-modal="true" aria-busy={busy} aria-labelledby="public-link-title" tabIndex={-1} data-look="dialog"
          className="flex max-h-full w-full max-w-[440px] flex-col gap-3 overflow-y-auto rounded-2xl border border-hairline/50 bg-panel p-5 text-[13px] shadow-2xl">
          <div className="min-w-0">
            <h2 id="public-link-title" className="text-[17px] font-semibold text-ink">{t("publicLink.confirm.title")}</h2>
            <p dir="auto" className="mt-0.5 truncate text-ink-secondary" title={title}>{title}</p>
          </div>
          <p className="leading-relaxed text-ink">{t("publicLink.confirm.who")}</p>
          <div>
            <p className="mb-1 text-ink-secondary">{t("publicLink.confirm.files", { count: pending.files.length })}</p>
            <ul dir="ltr" className="max-h-40 overflow-y-auto rounded-lg bg-inset px-3 py-2 font-mono text-[12px] leading-5 text-ink-secondary">
              {pending.files.map((file) => <li key={file} className="truncate" title={file}>{file}</li>)}
            </ul>
          </div>
          <div>
            <button type="button" className="ui-button" disabled={busy} onClick={onPreview}>
              <ArrowUpRight size={14} aria-hidden="true" />{t("publicLink.confirm.preview")}
            </button>
          </div>
          <label className="flex items-center justify-between gap-3 text-ink">
            {t("publicLink.validity")}
            <Select value={choiceValue(pending.days)} disabled={busy} className="w-40"
              onChange={(event) => onChange({ days: choiceDays(event.target.value), live: pending.live })}>
              {choices.map((days) => <option key={choiceValue(days)} value={choiceValue(days)}>{daysLabel(days)}</option>)}
            </Select>
          </label>
          <label className="flex items-start gap-2 text-ink">
            <input type="checkbox" checked={pending.live} disabled={busy} className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
              onChange={(event) => onChange({ days: pending.days, live: event.target.checked })} />
            <span>{t("publicLink.confirm.live")}<span className="block text-[12px] text-ink-secondary">{t("publicLink.confirm.liveHelp")}</span></span>
          </label>
          {problem && <p role="alert" className="text-danger">{problem}</p>}
          <div className="mt-1 flex justify-end gap-2">
            <button ref={cancel} type="button" className="ui-button" onClick={onClose}>{t("common.cancel")}</button>
            <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={onConfirm}>
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{t("publicLink.confirm.action")}
            </button>
          </div>
        </div>
      </div>
    </Layer>
  );
}
