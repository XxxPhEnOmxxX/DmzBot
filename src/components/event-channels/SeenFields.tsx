import type { ChannelSeenField } from "../../../shared/event-channel-view";
import { t } from "@/lib/i18n";

/** What came, by name and kind, for finding where a value is. Never a value. */
export function SeenFields({ fields, open }: { fields: readonly ChannelSeenField[]; open?: boolean }) {
  if (!fields.length) return null;
  return (
    <details open={open}>
      <summary className="cursor-pointer rounded text-ink-secondary focus-visible:outline-2 focus-visible:outline-focus">{t("eventChannels.query.fields")}</summary>
      <ul className="mt-1 divide-y divide-hairline/30">{fields.map(({ path, in: lists = [], types, present, of }) => (
        <li key={JSON.stringify([lists, path])} data-seen-field={path} className="py-1">
          <span dir="ltr" className="block break-words font-mono text-[12px] text-ink">{[...lists.map((list) => `${list}[]`), path].join(".")}</span>
          <span className="text-ink-secondary">{types.map((type) => t(`eventChannels.query.type.${type}`)).join(", ")}{present < of && ` · ${t("eventChannels.query.present", { present, of })}`}</span>
        </li>
      ))}</ul>
    </details>
  );
}

/** How many more there were, and why they are not in the list. */
export function SeenLeftOut({ hiddenNames, leftOut }: { hiddenNames: number; leftOut: number }) {
  return <>
    {hiddenNames > 0 && <p className="text-ink-secondary">{t(hiddenNames === 1 ? "eventChannels.query.hidden.one" : "eventChannels.query.hidden.other", { count: hiddenNames })}</p>}
    {leftOut > 0 && <p className="text-ink-secondary">{t(leftOut === 1 ? "eventChannels.query.leftOut.one" : "eventChannels.query.leftOut.other", { count: leftOut })}</p>}
  </>;
}
