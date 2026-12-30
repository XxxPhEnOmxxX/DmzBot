import { useState } from "react";
import type { StudioView } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeRow } from "../open/NodeRow";
import { AddChannel } from "./AddChannel";
import { ChannelLink } from "./ChannelLink";
import { channelState } from "./channel-words";
import { useChannels } from "./use-channels";

/** The channels one bot answers on. */
export function ChannelFamily({ bot, view, hold, reload }: { /** The id of the bot's node. */ bot: string; view: StudioView; hold: () => () => void; reload: () => void }) {
  const { list, failed, again } = useChannels(), [open, setOpen] = useState<string | null>(null);
  const seen = new Set(view.links.filter((link) => link.to === bot).map((link) => link.id));
  const mine = (list?.channels ?? []).flatMap((channel) => channel.links.filter((link) => seen.has(`channel-link:${link.id}`)).map((link) => ({ channel, link })));
  const shown = mine.find(({ link }) => link.id === open);
  if (shown) return <ChannelLink channel={shown.channel} link={shown.link} view={view} hold={hold} changed={() => { again(); reload(); }} onBack={() => setOpen(null)} />;
  return <>
    {failed && <LoadFailed onRetry={again} className="p-3" />}
    {!list && !failed && <Loading className="p-3" />}
    <ul className="divide-y divide-hairline">{mine.map(({ channel, link }) => <NodeRow key={link.id} data-studio-row={link.id} name={channel.name} out={!link.serves} note={channelState(channel)} onOpen={() => setOpen(link.id)} />)}</ul>
    {list && !mine.length && <p className="p-3 text-[13px] text-ink-secondary">{t("studio.channels.none")}</p>}
    <AddChannel view={view} node={bot} hold={hold} reload={() => { again(); reload(); }} />
  </>;
}
