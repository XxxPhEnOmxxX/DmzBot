import { Select } from "../../Select";
import { useState } from "react";
import { Plus, TriangleAlert } from "lucide-react";
import { parseNodeId, type StudioView } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeRow } from "../open/NodeRow";
import { reasonText } from "../use-studio-changes";
import { ChannelLink } from "./ChannelLink";
import { ChannelTemplates } from "./ChannelTemplates";
import { ConnectModal } from "./ConnectModal";
import { ContactsModal } from "./ContactsModal";
import { StartsModal } from "./StartsModal";
import { FindGroups } from "./FindGroups";
import { MESSENGER_KIND } from "../../../../shared/messengers";
import { GroupList, GroupNode } from "./GroupNode";
import { LinkMine } from "./LinkMine";
import { TestChat } from "./TestChat";
import { EventChannelNode } from "./EventChannelNode";
import { channelState, limitedText, linkName } from "./channel-words";
import { useChannelChanges } from "./use-channel-changes";
import { useChannels, useKinds } from "./use-channels";

const FIELD = "min-w-0 flex-1 rounded-md border border-hairline bg-inset px-2 py-1 text-[13px] text-ink";

export interface ChannelNodeProps {
  /** The id of the channel's node. */
  node: string;
  view: StudioView;
  hold: () => () => void;
  /** Reads the structure again. */
  reload: () => void;
  /** Opens today's editor of an entry channel. */
  onOpenEvent?: (id: string) => void;
}

/** An open channel: how it is doing and which bots answer on it. */
export function ChannelNode(props: ChannelNodeProps) {
  const parsed = parseNodeId(props.node);
  if (parsed?.kind === "event-channel") return <EventChannelNode {...props} id={parsed.id} />;
  return <Messenger {...props} id={parsed?.id ?? ""} />;
}

function Messenger({ node, view, hold, reload, id }: ChannelNodeProps & { id: string }) {
  const { list, failed, again } = useChannels(), bots = useStoreSelector((state) => state.bots);
  const changed = () => { again(); reload(); };
  const { change, under } = useChannelChanges({ hold, changed });
  const [open, setOpen] = useState<string | null>(null), [naming, setNaming] = useState<string | null>(null), [linking, setLinking] = useState<string | null>(null);
  const seen = view.nodes.find((one) => one.id === node), channel = seen && list?.channels.find((one) => one.id === id);
  const [modal, setModal] = useState<"connect" | "contacts" | "starts" | "test" | "find" | null>(null), close = () => setModal(null);
  const [group, setGroup] = useState<string | null>(null);
  // What the kind does says what the node shows; only who manages may write a test, and only into a simulated one.
  const { kinds } = useKinds(Boolean(channel));
  const kind = kinds?.find((one) => one.kind === channel?.kind);
  const simulated = Boolean(kind?.simulated), takesGroups = Boolean(kind?.can?.groups) && kind?.can?.groups !== "none";

  if (!channel) return failed ? <LoadFailed onRetry={again} className="p-3" /> : !list ? <Loading className="p-3" /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.channels.gone")}</p>;
  const author = channel.connectedBy ? t("studio.channels.connectedBy", { name: channel.connectedBy }) : channel.createdBy ? t("studio.channels.createdBy", { name: channel.createdBy }) : null;
  const link = channel.links.find((one) => one.id === open);
  if (link) return <ChannelLink channel={channel} link={link} view={view} hold={hold} changed={changed} onBack={() => setOpen(null)} />;
  // Who does not manage the channel is sent little of each group, and is offered nothing over it.
  const groups = channel.groups, connected = channel.state === "on";
  const opened = groups?.find((one) => one.id === group);
  if (opened) return <GroupNode key={opened.id} channel={channel} group={opened} can={view.nodes.find((one) => one.id === `channel-group:${opened.id}`)?.can ?? []} connected={connected} hold={hold} changed={changed} onBack={() => setGroup(null)} />;

  const may = (op: string) => seen!.can.some((one) => one.op === op && one.allowed);
  const why = seen!.can.find((one) => !one.allowed)?.reason, of = { channel: channel.id, revision: channel.revision };
  const linked = new Set(channel.links.flatMap(({ to }) => ("bot" in to ? [to.bot] : []))), free = bots.filter((bot) => !linked.has(bot.id));
  const title = t("studio.channels.changingChannel", { channel: channel.name });

  return <>
    {failed && <LoadFailed onRetry={again} className="border-b border-hairline p-3" />}
    <p data-channel-state={channel.state} className="px-3 py-2 text-[13px] leading-[18px]">{channelState(channel)}</p>
    {limitedText(channel) && <p className="flex items-start gap-2 px-3 pb-2 text-[13px] leading-[18px]"><TriangleAlert size={16} aria-hidden className="mt-px shrink-0 text-warning" />{limitedText(channel)}</p>}
    {author && <p data-channel-author className="px-3 pb-2 text-[12px] leading-4 text-ink-secondary">{author}</p>}
    <ul className="divide-y divide-hairline border-t border-hairline">{channel.links.map((one) => <NodeRow key={one.id} data-studio-row={one.id} name={linkName(one)} out={!one.serves} note={one.default ? t("studio.channels.default") : undefined} onOpen={() => setOpen(one.id)} />)}</ul>
    {channel.hidden && <p className="px-3 py-2 text-[12px] leading-4 text-ink-secondary">{t("studio.channels.hidden")}</p>}
    {why && <p className="border-t border-hairline px-3 py-2 text-[12px] leading-4 text-ink-secondary">{why === "connectors.manage" ? t("studio.channels.readOnly") : reasonText(why)}</p>}
    {groups && (groups.length > 0 || takesGroups) && <GroupList channel={channel} groups={groups} connected={connected} onOpen={setGroup} onFind={channel.manages && takesGroups && connected && channel.kind !== MESSENGER_KIND.telegram ? () => setModal("find") : undefined} />}
    {kind?.can?.starts === "template" && <ChannelTemplates channel={channel} hold={hold} changed={changed} />}
    <LinkMine channel={channel.id} embedded />
    <div className="flex flex-wrap gap-2 border-t border-hairline p-3">
      {channel.manages && <button type="button" className="ui-button ui-button-sm touch:min-h-11" onClick={() => setModal("connect")}>{t("studio.channels.connect")}</button>}
      <button type="button" className="ui-button ui-button-sm touch:min-h-11" onClick={() => setModal("contacts")}>{t("studio.channels.contacts")}</button>
      {channel.manages && <button type="button" className="ui-button ui-button-sm touch:min-h-11" onClick={() => setModal("starts")}>{t("studio.channels.starts.button")}</button>}
      {channel.manages && simulated && channel.state === "on" && <button type="button" className="ui-button ui-button-sm touch:min-h-11" onClick={() => setModal("test")}>{t("studio.channels.test")}</button>}
      {may("link_bot") && linking === null && <button type="button" className="ui-button ui-button-sm" onClick={() => setLinking("")}><Plus size={14} aria-hidden />{t("studio.channels.link")}</button>}
      {may("change_channel") && naming === null && <button type="button" className="ui-button ui-button-sm" onClick={() => setNaming(channel.name)}>{t("studio.channels.rename")}</button>}
      {may("remove_channel") && <button type="button" className="ui-button ui-button-sm" onClick={() => change(`${node}/remove`, { op: "remove_channel", ...of })}>{t("studio.channels.remove")}</button>}
    </div>
    <div className="px-3 pb-3 empty:hidden">
      {linking !== null && <div className="flex flex-wrap items-center gap-2">
        <Select size="sm" className="min-w-0 flex-1" aria-label={t("studio.channels.linkWhich")} value={linking} onChange={(event) => setLinking(event.target.value)}>
          <option value="">{t("studio.channels.linkWhich")}</option>
          {free.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
        </Select>
        <button type="button" className="ui-button ui-button-sm" onClick={() => setLinking(null)}>{t("common.cancel")}</button>
        <button type="button" className="ui-button ui-button-sm ui-button-primary" disabled={!linking} onClick={() => { change(`${node}/link`, { op: "link_bot", ...of, to: { bot: linking } }); setLinking(null); }}>{t("studio.channels.linkConfirm")}</button>
      </div>}
      {naming !== null && <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => event.preventDefault()}>
        <input className={FIELD} aria-label={t("studio.channels.name")} maxLength={400} value={naming} onChange={(event) => setNaming(event.target.value)} />
        <button type="button" className="ui-button ui-button-sm" onClick={() => setNaming(null)}>{t("common.cancel")}</button>
        <button type="submit" className="ui-button ui-button-sm ui-button-primary" disabled={!naming.trim() || naming === channel.name} onClick={() => { change(`${node}/name`, { op: "change_channel", ...of, name: naming.trim() }); setNaming(null); }}>{t("common.save")}</button>
      </form>}
      {under(`${node}/link`, title)}{under(`${node}/name`, title)}{under(`${node}/remove`, title)}
    </div>
    {modal === "connect" && <ConnectModal channel={channel} onClose={close} changed={changed} />}
    {modal === "contacts" && <ContactsModal channel={channel} registers={kind?.can?.starts === "template"} onClose={close} />}
    {modal === "starts" && <StartsModal channel={channel.id} onClose={close} />}
    {modal === "find" && <FindGroups channel={channel.id} hold={hold} changed={changed} onClose={close} />}
    {modal === "test" && <TestChat channel={{ id: channel.id, name: channel.name, simulated }} onClose={close} />}
  </>;
}
