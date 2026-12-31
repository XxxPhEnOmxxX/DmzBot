// Who took a line over and since when (2026-12-27-87): it stays in sight while they have it.
import type { LineView } from "../../../../shared/work-lines";
import { intlLocale, t } from "@/lib/i18n";

export function TakenBar({ taken }: { taken: NonNullable<LineView["taken"]> }) {
  const when = new Date(taken.at).toLocaleString(intlLocale());
  return <p role="status" className="border-b border-hairline bg-ink/[0.05] px-3 py-1.5 text-[13px] text-ink">
    {taken.mine ? t("studio.operation.takenByYouSince", { when }) : t("studio.operation.takenSince", { name: taken.by, when })}
  </p>;
}
