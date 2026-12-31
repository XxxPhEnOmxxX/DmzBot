import { CircleAlert, Minus, Plus, type LucideIcon } from "lucide-react";
import type { StudioImpactLine, StudioMeaning, StudioPreview } from "../../../shared/studio";
import { serverText } from "@/lib/event-channels";
import { t } from "@/lib/i18n";

const MEANINGS = ["granted", "routed", "assigned"] as const satisfies readonly StudioMeaning[];

function Lines({ icon: Icon, tone, title, lines }: { icon: LucideIcon; tone: string; title: string; lines: readonly StudioImpactLine[] }) {
  if (!lines.length) return null;
  return <section className="mt-3">
    <h3 className="text-[13px] font-medium leading-[18px] text-ink">{title}</h3>
    {MEANINGS.map((meaning) => ({ meaning, of: lines.filter((line) => line.meaning === meaning) })).filter(({ of }) => of.length).map(({ meaning, of }) => <div key={meaning} data-meaning={meaning}>
      <h4 className="mt-2 text-[12px] leading-4 text-ink-secondary">{t(`studio.meaning.${meaning}`)}</h4>
      <ul className="mt-1 space-y-1">
        {of.map(({ text }, at) => <li key={at} className="flex gap-2 text-[13px] leading-[18px] text-ink-secondary"><Icon size={14} aria-hidden className={`mt-0.5 shrink-0 ${tone}`} /><span className="min-w-0 break-words">{text}</span></li>)}
      </ul>
    </div>)}
  </section>;
}

/** What a change would do, with the server's words: all that the yes to it covers. `preview` is null while it is asked for. */
export function PreviewBody({ preview, error, finalSaid }: { preview: StudioPreview | null; error?: string; /** The preview's own words already say that it cannot be undone. */ finalSaid?: boolean }) {
  return <>
    {error && <p role="alert" className="mt-2 flex gap-2 text-[13px] leading-[18px]"><CircleAlert size={14} aria-hidden className="mt-0.5 shrink-0 text-warning" /><span className="min-w-0 break-words">{error}</span></p>}
    {preview ? <div aria-live="polite">
      {preview.lines.map((line, at) => <p key={at} className="mt-2 break-words text-[13px] leading-[18px] text-ink-secondary">{line}</p>)}
      {preview.phrases?.flatMap((phrase) => serverText(phrase) ?? []).map((line, at) => <p key={at} className="mt-2 break-words text-[13px] leading-[18px] text-ink-secondary">{line}</p>)}
      {preview.shown.map((text, at) => <pre key={at} tabIndex={0} className="mt-2 max-h-48 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words rounded-lg bg-inset p-3 font-sans text-[13px] leading-[18px] text-ink">{text}</pre>)}
      <Lines icon={Plus} tone="text-success" title={t("studio.move.gains")} lines={preview.gains} />
      <Lines icon={Minus} tone="text-warning" title={t("studio.move.losses")} lines={preview.losses} />
      {preview.stays && <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">{preview.stays}</p>}
      {preview.hidden && <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">{t("studio.move.hidden")}</p>}
      {!preview.undoable && !finalSaid && <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">{t("studio.move.final")}</p>}
    </div> : <p role="status" className="mt-2 text-[13px] leading-[18px] text-ink-secondary">{t("studio.move.asking")}</p>}
  </>;
}
