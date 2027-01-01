import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import { lastSeen } from "@/lib/pairing-time";
import { usePhoneLayer } from "@/lib/phone-layers";
import type { GroupOperation } from "@/lib/studio/change-api";
import { useStoreSelector } from "@/state/store-select";
import type { StudioAction } from "../../../../shared/studio";
import { MESSENGER_KIND, type MessengerGroupSummary, type MessengerGroupView, type MessengerView } from "../../../../shared/messengers";
import { NodeModal } from "../open/NodeModal";
import { GroupDecisionModal } from "./GroupDecisionModal";
import { useChannelChanges } from "./use-channel-changes";

type Group = MessengerGroupSummary & { hidden?: true };
const BUTTON = "ui-button ui-button-sm touch:min-h-11";
const NOTE = "text-[12px] leading-4 text-ink-secondary";
/** A group as named by whoever made it: text from outside, never markup. */
const nameOf = (group: Group) => group.name ?? t("studio.groups.unnamed");
const stateOf = (group: Group) => t(`studio.groups.state.${group.state}`);
/** What became of the leaving of a bot, where the state alone would not say it. */
const leavingOf = (group: Group) => (group.leftWhileAuthorized ? t("studio.groups.wasLeaving") : group.leaveOwed ? t("studio.groups.leaveOwed") : null);
/** Whether the bot takes part, so that how it does is worth telling. */
const partaking = (group: Group) => group.state !== "refused" && group.state !== "out" && !group.leaveOwed;
const troubleOf = (group: Group) => {
  if (group.state !== "active") return leavingOf(group);
  if (group.readsAll === false && group.mode !== "called") return t("studio.groups.notAll");
  if (group.writes === false) return t("studio.groups.adminsWrite");
  return group.initiativePaused ? t("studio.groups.paused") : null;
};

/** The groups of a channel, one row each, and the search for those the number is already in. */
export function GroupList({ channel, groups, connected, onOpen, onFind }: { channel: MessengerView; groups: readonly Group[]; connected: boolean; onOpen: (id: string) => void; onFind?: () => void }) {
  return <section aria-labelledby={`groups-${channel.id}`} className="border-t border-hairline">
    <h3 id={`groups-${channel.id}`} className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">{t("studio.groups.title")} · {groups.length}</h3>
    {!connected && <p className={`px-3 pb-1 ${NOTE}`}>{t("studio.groups.offline")}</p>}
    {groups.length === 0 ? <p className="px-3 py-2 text-[13px] text-ink-secondary">{t("studio.groups.none")}</p>
      : <ul className="max-h-[50dvh] divide-y divide-hairline overflow-y-auto">{groups.map((group) => <li key={group.id} data-group={group.id}>
        <button type="button" onClick={() => onOpen(group.id)} className="block w-full px-3 py-1.5 text-start hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus touch:py-3">
          <span className="block truncate text-[13px] leading-[18px]"><bdi>{nameOf(group)}</bdi></span>
          <span className={`block truncate text-[12px] leading-4 ${group.state === "pending" ? "text-warning" : "text-ink-secondary"}`}>{[stateOf(group), group.mode && group.state !== "pending" && partaking(group) ? t(`studio.groups.mode.${group.mode}`) : null].filter(Boolean).join(" · ")}</span>
          {troubleOf(group) && <span className="block text-[12px] leading-4 text-warning">{troubleOf(group)}</span>}
          {group.lastAt !== undefined && <span className={`block ${NOTE}`}>{[group.waiting ? t("studio.groups.waiting", { count: group.waiting }) : null, lastSeen(group.lastAt)].filter(Boolean).join(" · ")}</span>}
        </button>
      </li>)}</ul>}
    {onFind && <div className="border-t border-hairline p-3"><button type="button" className={BUTTON} onClick={onFind}>{t("studio.groups.find")}</button></div>}
  </section>;
}

/** One group open: what is known of it, and what may be decided. Never a word of what was written there. */
export function GroupNode({ channel, group, can, connected, hold, changed, onBack }: { channel: MessengerView; group: Group; can: readonly StudioAction[]; connected: boolean; hold: () => () => void; changed: () => void; onBack: () => void }) {
  // Above the page it is in and under a modal of its own.
  usePhoneLayer(2, true, onBack);
  const bots = useStoreSelector((state) => state.bots);
  const { change, under, busy } = useChannelChanges({ hold, changed });
  const [deciding, setDeciding] = useState(false), [stopping, setStopping] = useState(false);
  const botName = (id: string) => bots.find((bot) => bot.id === id)?.name ?? channel.links.flatMap(({ to }) => ("bot" in to && to.bot === id ? [to.name] : []))[0] ?? id;
  const [asked, setAsked] = useState<GroupOperation["op"] | null>(null), name = nameOf(group), at = `group/${group.id}`;
  // What the card under the buttons asks a yes for, by its name.
  const title = asked === "forget_messenger_group" ? t("studio.groups.ask.forget", { group: name })
    : asked === "take_out_messenger_group" ? t("studio.groups.ask.takeOut", { group: name })
    : asked === "refuse_messenger_group" ? t(group.state === "pending" ? "studio.groups.ask.refuse" : "studio.groups.ask.leave", { group: name })
    : t("studio.groups.changing", { group: name });
  // The yes says the verb of the act; of the other changes it stays the common word.
  const verb = asked === "forget_messenger_group" ? "studio.groups.deleteYes" as const : asked === "take_out_messenger_group" ? "studio.groups.takeOutYes" as const
    : asked === "refuse_messenger_group" ? (group.state === "pending" ? "studio.groups.refuseYes" as const : "studio.groups.leaveYes" as const) : undefined;
  const run = (op: Extract<GroupOperation, { group: string }>["op"]) => { setAsked(op); change(at, { op, group: group.id, revision: group.revision } as GroupOperation); };
  const action = (label: string, onClick: () => void) => <button type="button" className={BUTTON} disabled={busy} onClick={onClick}>{label}</button>;
  const fact = (term: string, value: string) => <div className="flex justify-between gap-3 px-3 py-1"><dt className="text-ink-secondary">{term}</dt><dd className="min-w-0 break-words text-end"><bdi>{value}</bdi></dd></div>;
  // What may be done with it, where it stands, is the reading's to say.
  const may = (op: GroupOperation["op"]) => can.some((one) => one.op === op && one.allowed);

  return <>
    <div className="flex items-center gap-2 border-b border-hairline px-3 py-2">
      <button type="button" className="ui-icon-button touch:size-11" aria-label={t("studio.step.back")} onClick={onBack}><ArrowLeft size={16} aria-hidden className="rtl:-scale-x-100" /></button>
      <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold"><bdi>{nameOf(group)}</bdi></h3>
    </div>
    <p data-group-state={group.state} className="px-3 py-2 text-[13px]">{stateOf(group)}</p>
    {group.presenting && <p className="px-3 text-[12px] leading-4 text-warning">{t("studio.groups.presenting")}</p>}
    {leavingOf(group) && <p className="px-3 text-[12px] leading-4 text-warning">{leavingOf(group)}</p>}
    {group.initiativePaused && <p className="px-3 text-[12px] leading-4 text-warning">{t("studio.groups.pausedLong")}</p>}
    {group.state === "active" && group.mode !== "called" && group.readsAll === false && <ul className="mx-3 list-disc ps-4 text-[12px] leading-4 text-ink-secondary">
      <li>{t("studio.groups.makeAdmin")}</li><li>{t("studio.groups.privacyOff")}</li>
    </ul>}
    {/* With no button under them, the facts close the card. */}
    <dl className={`mt-1 text-[12px] leading-4 ${channel.manages ? "" : "pb-2"}`}>
      {group.mode && group.state !== "pending" && partaking(group) && fact(t("studio.groups.fact.mode"), t(`studio.groups.mode.${group.mode}`))}
      {fact(t("studio.groups.fact.bots"), [group.bots.map(botName).join(", "), group.hidden ? t("studio.groups.others") : null].filter(Boolean).join(" ") || t("studio.groups.noBot"))}
      {fact(t("studio.groups.fact.responsible"), group.responsible ?? t(group.hiddenResponsible ? "studio.groups.somePerson" : "studio.groups.nobody"))}
      {group.readsAll !== undefined && partaking(group) && fact(t("studio.groups.fact.readsAll"), t(group.readsAll ? "studio.groups.delivers.all" : "studio.groups.delivers.called"))}
      {group.writes !== undefined && partaking(group) && fact(t("studio.groups.fact.writes"), t(group.writes ? "studio.groups.yes" : "studio.groups.adminsOnly"))}
      {group.waiting !== undefined && fact(t("studio.groups.fact.waiting"), String(group.waiting))}
      {group.lastAt !== undefined && fact(t("studio.groups.fact.lastAt"), lastSeen(group.lastAt))}
    </dl>
    {/* Telegram tells of no deletion, so nothing is promised of it there. */}
    {channel.manages && group.state === "active" && channel.kind !== MESSENGER_KIND.telegram && <p className={`px-3 pt-2 ${NOTE}`}>{t("studio.groups.deletedLimit")}</p>}
    {channel.manages && <div className="flex flex-wrap gap-2 p-3">
      {may("activate_messenger_group") && (connected || group.leaveOwed) && action(t(group.state === "stopped" ? "studio.groups.authorizeAgain" : "studio.groups.authorize"), () => setDeciding(true))}
      {may("change_messenger_group") && action(t("studio.groups.change"), () => setDeciding(true))}
      {may("stop_messenger_group") && action(t("studio.groups.stop"), () => setStopping(true))}
      {may("refuse_messenger_group") && action(t(group.state === "pending" ? "studio.groups.refuse" : "studio.groups.leave"), () => run("refuse_messenger_group"))}
      {may("take_out_messenger_group") && connected && action(t("studio.groups.takeOut"), () => run("take_out_messenger_group"))}
      {may("resume_messenger_initiative") && action(t("studio.groups.resume"), () => run("resume_messenger_initiative"))}
      {group.state === "active" && group.mode !== "called" && connected && action(t("studio.groups.resend"), () => run("resend_messenger_presentation"))}
    </div>}
    {/* What destroys stands apart from what only changes. */}
    {channel.manages && <div className="border-t border-hairline p-3">
      <button type="button" className={`${BUTTON} text-danger`} disabled={busy} onClick={() => run("forget_messenger_group")}>{t("studio.groups.forget")}</button>
    </div>}
    <div className="px-3 pb-3 empty:hidden">{under(at, title, verb && { applyLabel: t(verb), danger: asked === "forget_messenger_group", finalSaid: asked === "forget_messenger_group" })}</div>
    {stopping && <NodeModal onClose={() => setStopping(false)} steps={[{
      title: t("studio.groups.stopTitle", { group: name }), body: <p>{t("studio.groups.stopBody")}</p>,
      foot: <>
        <button type="button" className={BUTTON} onClick={() => setStopping(false)}>{t("common.cancel")}</button>
        <button type="button" className={`${BUTTON} ui-button-primary`} onClick={() => { setStopping(false); run("stop_messenger_group"); }}>{t("studio.groups.stopYes")}</button>
      </>,
    }]} />}
    {deciding && <GroupDecisionModal channel={channel} group={group as MessengerGroupView} botName={botName} changed={changed} onClose={() => setDeciding(false)} />}
  </>;
}
