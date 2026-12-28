import { CircleAlert } from "lucide-react";
import { t } from "@/lib/i18n";
import { useNoticeTime } from "../use-notice-time";

/** What was just done to a field, with its undo, or why it was not done: on the field itself. A refusal stays until the
 * next try. */
export function FieldNotice({ text, failed = false, sending = false, onUndo, onDone }: { text: string; failed?: boolean; sending?: boolean; onUndo?: () => void; onDone: () => void }) {
  const time = useNoticeTime(sending || failed, onDone);
  return <p role={failed ? "alert" : "status"} {...time} data-studio-field-notice className="mt-1 flex items-start gap-2 text-[12px] leading-4 text-ink-secondary">
    {failed && <CircleAlert size={12} aria-hidden className="mt-0.5 shrink-0 text-warning" />}
    <span className="min-w-0 flex-1 break-words">{text}</span>
    {onUndo && <button type="button" onClick={onUndo} aria-disabled={sending || undefined} className="relative shrink-0 rounded-sm font-medium text-accent-text hover:underline aria-disabled:opacity-50 touch:before:absolute touch:before:-inset-3">{t("common.undo")}</button>}
  </p>;
}
