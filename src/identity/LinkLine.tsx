import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

/** A link the server could not mail, for whoever asked for it to hand over. */
export function LinkLine({ link, label }: { link: string; label: string }) {
  const { copy, state } = useCopyFeedback(link);
  return (
    <div role="status" data-mailed-link="" className="flex flex-col gap-2 rounded-lg bg-inset p-3">
      <p className="text-[12px] text-ink-secondary">{label}</p>
      <code className="break-all text-[12px] text-ink" dir="ltr">{link}</code>
      <div><button type="button" className="ui-button ui-button-md rounded-full" onClick={copy}>{state === "copied" ? t("identity.field.copied") : t("common.copy")}</button></div>
    </div>
  );
}
