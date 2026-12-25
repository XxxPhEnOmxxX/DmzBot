import type { ChannelEdit } from "../../../shared/event-channel-edits";
import type { ChannelGroup } from "../../../shared/event-channel-view";
import { Select } from "@/components/Select";
import { useCan } from "@/lib/use-permission";
import { t } from "@/lib/i18n";

/** Whose the channel is: the organisation's, or a group's (ADR 0014). `groups`: those this person may give it to. */
export function ChannelOwner({ owner, groups, onEdit }: { owner: string | undefined; groups: readonly ChannelGroup[]; onEdit: (edit: ChannelEdit) => void }) {
  // Only whoever manages every bot gives a channel back to the organisation.
  const all = useCan("bots.manage") !== false, label = t("eventChannels.edit.owner");
  if (!groups.length && owner === undefined) return null;
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink">{label}
      <Select size="sm" className="w-full" value={owner ?? ""} aria-label={label} onChange={(event) => onEdit({ channel: { unit: event.target.value || null } })}>
        {(all || owner === undefined) && <option value="">{t("eventChannels.owner.organization")}</option>}
        {groups.map(({ id, name }) => <option key={id} value={id}>{t("eventChannels.edit.group", { name })}</option>)}
      </Select>
      <span className="text-[12px] font-normal text-ink-secondary">{t("eventChannels.edit.ownerHint")}</span>
    </label>
  );
}
