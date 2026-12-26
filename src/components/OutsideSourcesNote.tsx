import { Globe } from "lucide-react";

import { activeLocale, tFromServer, t } from "@/lib/i18n";

/** The note below already says why the card asks, so the held line would repeat it. */
export const saidBySources = (card?: { heldCode?: string; outsideSources?: string[] }): boolean =>
  card?.heldCode === "approval.held.outsideContent" && Boolean(card.outsideSources?.length);

/** Why a send or a change asks: what kinds of outside content the conversation read (ADR 0022). */
export function OutsideSourcesNote({ kinds }: { kinds?: string[] }) {
  if (!kinds?.length) return null;
  const names = kinds.map((kind) => tFromServer(`approval.outsideKind.${kind}`, kind));
  return (
    <p data-outside-sources className="mt-2 flex items-start gap-1.5 text-[13px] leading-[18px] text-warning">
      <Globe size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>{t("approval.outsideSources", { sources: new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(names!.map(String)) })}</span>
    </p>
  );
}
