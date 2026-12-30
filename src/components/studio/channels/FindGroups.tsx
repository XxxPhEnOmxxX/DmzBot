import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal } from "../open/NodeModal";
import { useChannelChanges } from "./use-channel-changes";
import type { MessengerFoundGroups } from "../../../../shared/messengers";

type Found = MessengerFoundGroups["groups"][number];

/** Groups the number is already in. The list lives only while the window is open: nothing is kept of what is not added. */
export function FindGroups({ channel, hold, changed, onClose }: { channel: string; hold: () => () => void; changed: () => void; onClose: () => void }) {
  const [groups, setGroups] = useState<Found[] | null>(null), [failed, setFailed] = useState<string | null>(null), [tries, setTries] = useState(0);
  const { change, under, busy } = useChannelChanges({ hold, changed: () => { changed(); onClose(); } });
  useEffect(() => {
    let left = false;
    setFailed(null);
    api<MessengerFoundGroups>(`/api/messengers/${channel}/groups`).then((read) => { if (!left) setGroups(read.groups); }, (error: Error) => { if (!left) setFailed(error.message); });
    return () => { left = true; };
  }, [channel, tries]);
  const at = `find/${channel}`;
  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.groups.find"),
    body: <>
      <p className="text-[13px] text-ink-secondary">{t("studio.groups.findBody")}</p>
      {failed ? <LoadFailed text={failed} onRetry={() => setTries((now) => now + 1)} className="py-3" />
        : !groups ? <Loading /> : groups.length === 0 ? <p className="py-3">{t("studio.groups.noNew")}</p>
        : <ul className="mt-2 divide-y divide-hairline">{groups.map((one) => <li key={one.found} className="flex items-center justify-between gap-2 py-1.5">
          <span className="min-w-0 truncate"><bdi>{one.name ?? t("studio.groups.unnamed")}</bdi></span>
          <button type="button" className="ui-button ui-button-sm touch:min-h-11" disabled={busy} onClick={() => change(at, { op: "add_messenger_group", channel, found: one.found })}>{t("studio.groups.add")}</button>
        </li>)}</ul>}
      {under(at, t("studio.groups.find"))}
    </>,
  }]} />;
}
