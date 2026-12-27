import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

/** A read that failed, with Try again: a screen shows this instead of looking empty. */
export function LoadFailed({ text = t("common.loadFailed"), onRetry, className }: { text?: string; onRetry: () => void; className?: string }) {
  return (
    <div role="alert" data-load-failed="" className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-danger", className)}>
      <span className="min-w-0 flex-1">{text}</span>
      <button type="button" className="ui-button ui-button-sm" onClick={onRetry}>{t("common.tryAgain")}</button>
    </div>
  );
}

export function Loading({ className, ...rest }: { className?: string } & Record<`data-${string}`, string>) {
  return <p role="status" className={cn("text-[13px] text-ink-tertiary", className)} {...rest}>{t("common.loading")}</p>;
}
