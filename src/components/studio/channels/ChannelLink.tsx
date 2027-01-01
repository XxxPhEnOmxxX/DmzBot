import { Select } from "../../Select";
import { useState, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { usePhoneLayer } from "@/lib/phone-layers";
import { t } from "@/lib/i18n";
import { IDLE_HOURS_MAX, DEFAULT_IDLE_HOURS } from "../../../../shared/idle-hours";
import { MANDATE_CLASSES, type Mandate } from "../../../../shared/mandate";
import { MESSENGER_PERMISSIONS, START_WAYS, type GapReason, type MessengerLinkView, type MessengerPermission, type MessengerView, type StartRule } from "../../../../shared/messengers";
import type { StudioView } from "../../../../shared/studio";
import { Switch } from "../../SettingsPrimitives";
import { NodeModal } from "../open/NodeModal";
import { ChannelConnect } from "./ChannelConnect";
import { reasonText } from "../use-studio-changes";
import { gapText, linkName, permissionName } from "./channel-words";
import { TriggerList } from "./TriggerList";
import { useChannelChanges } from "./use-channel-changes";

const HEADING = "text-[12px] font-semibold leading-4 text-ink-secondary", SECTION = "border-t border-hairline px-3 py-2", QUIET = "text-[12px] leading-4 text-ink-secondary";
const FIELD = "rounded-md border border-hairline bg-inset px-2 py-1 text-[13px] text-ink";
/** What a bot may do for someone nobody knows, as the automations name it. */
const MODELS: readonly { key: "read" | "operate" | "all"; mandate: Mandate }[] = [
  { key: "read", mandate: { classes: [], native: "refused", outside: "refuse" } },
  { key: "operate", mandate: { classes: ["send-pay", "write"], native: "refused", outside: "refuse" } },
  { key: "all", mandate: { classes: [...MANDATE_CLASSES], native: "free", outside: "refuse" } },
];
const startsBy = (permissions: readonly MessengerPermission[]) => permissions.includes("start-user") || permissions.includes("write-contact");

export interface ChannelLinkProps {
  channel: MessengerView;
  link: MessengerLinkView;
  view: StudioView;
  hold: () => () => void;
  /** After each change: what is shown is read again. */
  changed: () => void;
  onBack: () => void;
}

/** One bot on one channel: what it may do there. */
export function ChannelLink({ channel, link, view, hold, changed, onBack }: ChannelLinkProps) {
  // Above the page it is in and under a modal of its own.
  usePhoneLayer(2, true, onBack);
  const { change, under, busy } = useChannelChanges({ hold, changed });
  const node = `channel-link:${link.id}`, of = { channel: channel.id, revision: channel.revision, link: link.id };
  const can = view.links.find(({ id }) => id === node)?.can ?? [];
  const changes = can.some(({ op, allowed }) => op === "change_link" && allowed), unlinks = can.some(({ op, allowed }) => op === "unlink_bot" && allowed);
  const why = can.find(({ op, allowed }) => op === "change_link" && !allowed)?.reason;
  const name = linkName(link), title = t("studio.channels.changing", { bot: name, channel: channel.name });
  /** The permissions that wait for a yes because the rule of writing first goes with them. */
  const [losing, setLosing] = useState<MessengerPermission[] | null>(null);
  const [mandate, setMandate] = useState<Mandate | null>(null), [picking, setPicking] = useState(false), [leaving, setLeaving] = useState(false), [heir, setHeir] = useState("");
  const others = channel.links.filter(({ id }) => id !== link.id), needsHeir = link.default && others.length > 0;

  const put = (permissions: MessengerPermission[]) => change(`${node}/permissions`, { op: "change_link", ...of, permissions });
  const toggle = (one: MessengerPermission, on: boolean) => {
    const permissions = MESSENGER_PERMISSIONS.filter((each) => (each === one ? on : link.permissions.includes(each)));
    if (link.start && startsBy(link.permissions) && !startsBy(permissions)) setLosing(permissions);
    else put(permissions);
  };

  return <div data-channel-link={link.id}>
    <div className="flex items-center gap-1 px-1.5 py-1">
      <button type="button" onClick={onBack} aria-label={t("studio.step.back")} title={t("studio.step.back")} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><ArrowLeft size={14} aria-hidden className="rtl:-scale-x-100" /></button>
      <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-[18px]"><bdi>{name} · {channel.name}</bdi></h3>
    </div>
    {!changes && why && <p className={`px-3 pb-2 ${QUIET}`}>{reasonText(why)}</p>}
    <ChannelConnect channel={channel} changed={changed} className="px-3 pb-2" />
    <section className={SECTION}>
      <ul>{MESSENGER_PERMISSIONS.map((one) => {
        const item = view.items.find(({ id }) => id === `${node}/channel-permission/${one}`), gap: GapReason | undefined = channel.gaps[one];
        const on = link.permissions.includes(one);
        return <li key={one} data-channel-permission={one} className="flex min-h-8 items-center gap-3">
          <span className="min-w-0 flex-1 text-[13px] leading-[18px]">{permissionName(one)}{gap && <span className={`block ${QUIET}`}>{gapText(gap)}</span>}</span>
          {!gap && (item?.can.some(({ allowed }) => allowed)
            ? <Switch compact checked={on} aria-label={permissionName(one)} aria-disabled={busy || undefined} onClick={() => { if (!busy) toggle(one, !on); }} />
            : <span className={QUIET}>{on ? t("studio.channels.on") : t("studio.channels.off")}</span>)}
        </li>;
      })}</ul>
      {losing && <div role="group" className="mt-2 rounded-xl border border-hairline bg-card p-3">
        <p className="text-[13px] leading-[18px]">{t("studio.channels.startGoes")}</p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className="ui-button ui-button-sm" onClick={() => setLosing(null)}>{t("common.cancel")}</button>
          <button type="button" className="ui-button ui-button-sm ui-button-primary" onClick={() => { put(losing); setLosing(null); }}>{t("studio.channels.startGoesConfirm")}</button>
        </div>
      </div>}
      {under(`${node}/permissions`, title)}
    </section>
    <TriggerList channel={channel} link={link} view={view} hold={hold} changed={changed} />

    {!channel.own && "bot" in link.to && <section className={SECTION}>
      {link.strangers && <p className={QUIET}>{link.mandateBy === null ? t("studio.channels.strangersByAPerson") : t("studio.channels.strangersBy", { name: link.mandateBy })}</p>}
      <div className="flex min-h-8 items-center gap-3">
        <span className="min-w-0 flex-1 text-[13px] leading-[18px]">{t("studio.channels.strangers")}</span>
        {changes ? <Switch compact checked={link.strangers} aria-label={t("studio.channels.strangers")} aria-disabled={busy || undefined} onClick={() => {
          if (busy) return;
          if (link.strangers) change(`${node}/strangers`, { op: "change_link", ...of, strangers: false });
          else { setMandate(null); setPicking(true); }
        }} /> : <span className={QUIET}>{link.strangers ? t("studio.channels.on") : t("studio.channels.off")}</span>}
      </div>
      {under(`${node}/strangers`, title)}
    </section>}

    <Idle key={`idle:${channel.revision}`} link={link} changes={changes} onSave={(idleHours) => change(`${node}/idle`, { op: "change_link", ...of, idleHours })}>{under(`${node}/idle`, title)}</Idle>

    {link.start && <Start key={`start:${channel.revision}`} start={link.start} started={link.startedToday} changes={changes} onSave={(start) => change(`${node}/start`, { op: "change_link", ...of, start })}>
      {link.startsHeld && <div className="mt-2">
        <p className="text-[13px] leading-[18px] text-warning">{t("studio.channels.startsHeld")}</p>
        {channel.manages && <button type="button" className="ui-button ui-button-sm mt-1" onClick={() => change(`${node}/start`, { op: "resume_link_starts", ...of })}>{t("studio.channels.resume")}</button>}
      </div>}
      {under(`${node}/start`, title)}
    </Start>}

    {unlinks && <section className={SECTION}>
      {!leaving && <button type="button" className="ui-button ui-button-sm" onClick={() => setLeaving(true)}>{t("studio.channels.unlink")}</button>}
      {leaving && <div className="flex flex-wrap items-center gap-2">
        {needsHeir && <Select size="sm" aria-label={t("studio.channels.heir")} value={heir} onChange={(event) => setHeir(event.target.value)}>
          <option value="">{t("studio.channels.heir")}</option>
          {others.map((one) => <option key={one.id} value={one.id}>{linkName(one)}</option>)}
        </Select>}
        <button type="button" className="ui-button ui-button-sm" onClick={() => setLeaving(false)}>{t("common.cancel")}</button>
        <button type="button" className="ui-button ui-button-sm ui-button-primary" disabled={needsHeir && !heir} onClick={() => change(`${node}/unlink`, { op: "unlink_bot", ...of, ...(needsHeir && { heir }) })}>{t("studio.channels.unlinkConfirm")}</button>
      </div>}
      {under(`${node}/unlink`, title)}
    </section>}

    {picking && <NodeModal onClose={() => setPicking(false)} steps={[{
      title: t("studio.channels.strangers"),
      body: <fieldset>
        <legend className="mb-2 text-[13px] leading-[18px] text-ink-secondary">{t("studio.channels.strangersWhy")}</legend>
        {MODELS.map((one) => <label key={one.key} className="flex items-center gap-2 py-1">
          <input type="radio" name="channel-mandate" aria-label={t(`automations.mandate.${one.key}`)} checked={mandate === one.mandate} onChange={() => setMandate(one.mandate)} />{t(`automations.mandate.${one.key}`)}
        </label>)}
      </fieldset>,
      foot: <button type="button" className="ui-button ui-button-primary" disabled={!mandate} onClick={() => { setPicking(false); change(`${node}/strangers`, { op: "change_link", ...of, strangers: true, mandate: mandate! }); }}>{t("studio.channels.strangersConfirm")}</button>,
    }]} />}
  </div>;
}

/** After how long with nothing said a conversation with someone outside ends. */
function Idle({ link, changes, onSave, children }: { link: MessengerLinkView; changes: boolean; onSave: (idle: number | "never" | null) => void; children: ReactNode }) {
  const [chosen, setChosen] = useState<"default" | "hours" | "never">(link.idleHours === null ? "default" : link.idleHours === "never" ? "never" : "hours");
  const [hours, setHours] = useState(String(typeof link.idleHours === "number" ? link.idleHours : DEFAULT_IDLE_HOURS));
  const count = Number(hours), valid = Number.isInteger(count) && count >= 1 && count <= IDLE_HOURS_MAX;
  const words = { default: t("studio.channels.idleDefault", { hours: DEFAULT_IDLE_HOURS }), hours: t("studio.channels.idleAfter"), never: t("studio.channels.idleNever") };
  return <section className={SECTION} data-channel-section="idle">
    <h4 className={HEADING}>{t("studio.channels.idle")}</h4>
    {changes ? <div className="mt-1 flex flex-wrap items-center gap-2">
      <Select size="sm" aria-label={t("studio.channels.idle")} value={chosen} onChange={(event) => {
        const next = event.target.value as typeof chosen;
        setChosen(next);
        if (next !== "hours") onSave(next === "never" ? "never" : null);
      }}>{(["default", "hours", "never"] as const).map((one) => <option key={one} value={one}>{words[one]}</option>)}</Select>
      {chosen === "hours" && <>
        <input type="number" min={1} max={IDLE_HOURS_MAX} className={`${FIELD} w-24`} aria-label={t("studio.channels.idleHours")} value={hours} onChange={(event) => setHours(event.target.value)} />
        <button type="button" className="ui-button ui-button-sm" disabled={!valid || count === link.idleHours} onClick={() => onSave(count)}>{t("common.save")}</button>
      </>}
    </div> : <p className="mt-1 text-[13px] leading-[18px]">{chosen === "hours" ? t("studio.channels.idleDefault", { hours: count }) : words[chosen]}</p>}
    {children}
  </section>;
}

/** By which ways the bot comes to write first, who may order it, and to how many people from outside a day. */
function Start({ start, started, changes, onSave, children }: { start: StartRule; started: number; changes: boolean; onSave: (start: StartRule) => void; children: ReactNode }) {
  const [ways, setWays] = useState(start.ways), [orders, setOrders] = useState(start.orders), [perDay, setPerDay] = useState(String(start.perDay));
  const count = Number(perDay), valid = Number.isInteger(count) && count >= 1 && count <= 1_000;
  const same = ways.join() === start.ways.join() && orders === start.orders && count === start.perDay;
  return <section className={SECTION} data-channel-section="start">
    <h4 className={HEADING}>{t("studio.channels.start")}</h4>
    {changes ? <>
      {START_WAYS.map((way) => <label key={way} className="flex items-center gap-2 py-0.5 text-[13px] leading-[18px]">
        <input type="checkbox" aria-label={t(`studio.channels.way.${way}`)} checked={ways.includes(way)} onChange={(event) => setWays(START_WAYS.filter((one) => (one === way ? event.target.checked : ways.includes(one))))} />{t(`studio.channels.way.${way}`)}
      </label>)}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Select size="sm" aria-label={t("studio.channels.orders")} value={orders} onChange={(event) => setOrders(event.target.value as StartRule["orders"])}>
          <option value="users">{t("studio.channels.ordersUsers")}</option><option value="keepers">{t("studio.channels.ordersKeepers")}</option>
        </Select>
        <input type="number" min={1} max={1000} className={`${FIELD} w-24`} aria-label={t("studio.channels.perDay")} value={perDay} onChange={(event) => setPerDay(event.target.value)} />
        <button type="button" className="ui-button ui-button-sm" disabled={!valid || same} onClick={() => onSave({ ways, orders, perDay: count })}>{t("common.save")}</button>
      </div>
    </> : <p className="mt-1 text-[13px] leading-[18px]">{ways.map((way) => t(`studio.channels.way.${way}`)).join("; ")}</p>}
    <p className={`mt-1 ${QUIET}`}>{t("studio.channels.startedToday", { count: started })}</p>
    {children}
  </section>;
}
