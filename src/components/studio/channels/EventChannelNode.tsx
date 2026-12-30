// An open channel that hands events of another system to bots (2026-12-27-99, P18): how it arrives, where it goes and the
// slot a new line fills. Security: its detail is asked only for who may change it, its address only by a click, and both
// leave with this component.
import { useEffect, useState, type ReactNode } from "react";
import { slotNames, stepName, rulesText } from "@/lib/flow-words";
import { stepEntry } from "@/lib/flow-links";
import { t } from "@/lib/i18n";
import type { EventChannelOperation } from "@/lib/studio/change-api";
import { useStoreSelector } from "@/state/store-select";
import { api } from "@/state/api";
import { en, type LocaleKey } from "@/locales";
import { standingOfEvent } from "../../../../shared/channel-standing";
import type { ChannelCatalog, FlowDocument } from "../../../../shared/event-channel";
import type { ChannelDetail } from "../../../../shared/event-channel-view";
import type { StudioFilter, StudioItem, StudioLink, StudioView } from "../../../../shared/studio";
import { askMandate } from "../../mandate/MandateDialog";
import { ChannelAddress } from "../../event-channels/ChannelAddress";
import { ChannelConfirm } from "../../event-channels/ChannelConfirm";
import { useChannelChange } from "../../event-channels/use-channel-change";
import { LoadFailed } from "../../LoadFailed";
import { NodeModal, type ModalStep } from "../open/NodeModal";
import { NodeRow } from "../open/NodeRow";
import { useChannelChanges } from "./use-channel-changes";

export interface EventChannelNodeProps {
  /** The channel's own id. */
  id: string;
  view: StudioView;
  hold: () => () => void;
  reload: () => void;
  onOpenEvent?: (id: string) => void;
}

const SMALL = "ui-button ui-button-sm touch:min-h-10", GROUP = "px-3 pt-2 text-[12px] font-semibold leading-4 text-ink-secondary", LINE = "px-3 py-2 text-[13px] text-ink-secondary";
const known = (key: string): key is LocaleKey => Object.hasOwn(en, key);

/** The slots a flow names, each by the first step that does. */
function slotsOf(catalog: ChannelCatalog, flow: FlowDocument, who: Record<string, string>): { id: string; name: string }[] {
  const found = new Map<string, string>();
  for (const node of flow.nodes) {
    for (const field of stepEntry(catalog, node)?.form ?? []) {
      const value = field.name.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], node);
      const each = field.control === "slot" ? [{ slot: value, value: undefined }] : field.control === "destinations" && Array.isArray(value) ? value as { slot?: unknown; value?: unknown }[] : [];
      for (const { slot, value: of } of each) {
        if (typeof slot === "string" && !found.has(slot)) found.set(slot, `${stepName(catalog, flow, node, who)}${of === undefined ? "" : `: ${String(of)}`}`);
      }
    }
  }
  return [...found].map(([id, name]) => ({ id, name }));
}

function filterText(catalog: ChannelCatalog | null, filter: StudioFilter): string {
  if (filter === "all") return t("studio.channels.event.all");
  if (filter === "many") return t("studio.channels.event.many");
  if (!catalog) return "";
  const word = (is: string) => { const label = catalog.lists.operators.find(({ name }) => name === is)?.label; return label && known(label) ? t(label) : is; };
  const ways = filter.map((way) => rulesText(way.map((rule) => ({ field: rule.field, is: word(rule.is), value: String((rule as { value?: unknown }).value ?? "") }))));
  return t("studio.channels.event.when", { rules: ways.join(` ${t("studio.channels.event.or")} `) });
}

type Step = { ask: "who" } | { ask: "slot"; to: string } | { ask: "how"; to: string; slot: string };

export function EventChannelNode({ id, view, hold, reload, onOpenEvent }: EventChannelNodeProps) {
  const node = view.nodes.find((one) => one.id === `event-channel:${id}`);
  const may = (op: string) => node?.can.some((one) => one.op === op && one.allowed) ?? false;
  const changes = may("link_event_channel") || may("turn_event_channel");
  const lines = view.links.filter((link) => link.from === node?.id && link.kind === "event-channel");
  const items = (holder: string, family: string): StudioItem | undefined => view.items.find((item) => item.holder === holder && item.family === family);
  const worded = lines.some((link) => Array.isArray(items(link.id, "event-filter")?.filter));

  const [detail, setDetail] = useState<ChannelDetail | null>(null), [catalog, setCatalog] = useState<ChannelCatalog | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    let left = false;
    const read = <T,>(path: string, keep: (value: T) => void) => api<T>(path).then((value) => { if (!left) { keep(value); setFailed(false); } }, () => { if (!left) setFailed(true); });
    if (changes) void read<ChannelDetail>(`/api/event-channels/${id}`, setDetail);
    if (node && (changes || worded)) void read<ChannelCatalog>("/api/event-channels/catalog", setCatalog);
    return () => { left = true; };
  }, [id, changes, worded, view.version, tries]);

  const bots = useStoreSelector((state) => state.bots);
  const [step, setStep] = useState<Step | null>(null), [address, setAddress] = useState(false);
  const { change, under, busy } = useChannelChanges({ hold, changed: () => { setTries((now) => now + 1); reload(); } });
  const card = useChannelChange(id, () => { setTries((now) => now + 1); reload(); });

  if (!node) return <p className="p-3 text-[13px] text-ink-secondary">{t("studio.channels.gone")}</p>;
  const revision = detail?.channel.revision, flow = detail?.flow;
  const nameOf = (target: string) => view.nodes.find((one) => one.id === target)?.name ?? target;
  const who = detail ? slotNames(Object.fromEntries(detail.channel.slots.map((one) => [one.slot, one.unit ? { unit: one.unit } : { bots: one.bots ?? [] }])), (bot) => bots.find((one) => one.id === bot)?.name ?? bot, (unit) => nameOf(`unit:${unit}`)) : {};
  const slots = flow && catalog ? slotsOf(catalog, flow, who) : [];
  const slotOf = (link: StudioLink) => link.id.slice(`event-channel-link:${id}/`.length, -(link.to.length + 1));
  const end = (target: string) => (target.startsWith("unit:") ? { unit: target.slice(5) } : { bot: target.slice(4) });
  const send = (at: string, operation: EventChannelOperation) => change(at, operation);
  const title = t("studio.channels.event.changing", { channel: node.name });

  /** The slots `target` has no line in yet. */
  const open = (target: string) => slots.filter((slot) => !lines.some((link) => link.to === target && slotOf(link) === slot.id));
  const fill = (target: string, slot: string, mode: "replace" | "share") => {
    setStep(null);
    if (revision !== undefined) send("event-link", { op: "link_event_channel", channel: id, revision, slot, to: end(target), mode });
  };
  const choose = (target: string, slot: string) => {
    if (lines.some((link) => slotOf(link) === slot)) setStep({ ask: "how", to: target, slot });
    else fill(target, slot, "replace");
  };
  const pick = (target: string) => {
    const free = open(target);
    if (slots.length === 1 && free.length === 1) choose(target, free[0]!.id);
    else setStep({ ask: "slot", to: target });
  };
  const turn = async (to: "on" | "paused") => {
    if (to === "on" && !(await askMandate(id, node.name))) return;
    if (revision !== undefined) send("event-turn", { op: "turn_event_channel", channel: id, revision, to });
  };

  const button = (key: string, label: string, onClick: () => void) => <li key={key} className="py-1"><button type="button" className="ui-button w-full touch:min-h-10" onClick={onClick}>{label}</button></li>;
  const steps: ModalStep[] = !step ? [] : [
    { title: t("studio.channels.event.link"), body: <ul>{view.nodes.filter((one) => one.kind === "bot" || one.kind === "unit").map((one) => button(one.id, one.name, () => pick(one.id)))}</ul> },
    ...(step.ask === "who" ? [] : [{ title: t("studio.channels.event.which"), body: <>
      <ul>{open(step.to).map((slot) => button(slot.id, slot.name, () => choose(step.to, slot.id)))}</ul>
      {!open(step.to).length && <p className="text-ink-secondary">{t("studio.channels.event.noSlot")}</p>}
    </> }]),
    ...(step.ask === "how" ? [{ title: t("studio.channels.event.taken"),
      body: <p>{t("studio.channels.event.takenBody", { slot: slots.find((slot) => slot.id === step.slot)?.name ?? step.slot, who: lines.filter((link) => slotOf(link) === step.slot).map((link) => nameOf(link.to)).join(", ") })}</p>,
      foot: <>
        <button type="button" className="ui-button" onClick={() => fill(step.to, step.slot, "replace")}>{t("studio.channels.event.replace")}</button>
        {/* A group fills a slot alone. */}
        {step.to.startsWith("bot:") && !lines.some((link) => slotOf(link) === step.slot && link.to.startsWith("unit:")) && <button type="button" className="ui-button ui-button-primary" onClick={() => fill(step.to, step.slot, "share")}>{t("studio.channels.event.share")}</button>}
      </> }] : []),
  ];

  const standing = standingOfEvent(node.state ?? "", node.why ?? null).standing;
  const secret = items(node.id, "event-secret"), mandate = items(node.id, "event-mandate"), source = items(node.id, "event-address");
  const model = mandate?.state;
  const allowed = model === "operate" || model === "all" ? t(`automations.mandate.${model}`) : model === "own" ? t("studio.channels.event.ownChoice") : t("automations.mandate.nothing");
  const row = (name: string, note?: ReactNode, below?: ReactNode) => <NodeRow name={name} note={note} below={below} />;

  return <>
    <p data-channel-state={node.state} className="border-b border-hairline px-3 py-2 text-[13px]">{t("studio.channels.event.kind")} · {t(`studio.channels.standing.${standing}`)}</p>
    {failed && <LoadFailed onRetry={() => setTries((now) => now + 1)} className="p-3" />}
    <h3 className={GROUP}>{t("studio.channels.event.howIn")}</h3>
    <ul className="divide-y divide-hairline">
      {source && row(source.name === "poll" ? t("studio.channels.event.polls", { minutes: source.state ?? "" }) : t("studio.channels.event.hasAddress"), undefined,
        detail?.channel.canChange && source.name !== "poll" ? <p className="mt-2"><button type="button" className={SMALL} onClick={() => setAddress(!address)}>{t(address ? "studio.channels.event.hideAddress" : "studio.channels.event.showAddress")}</button></p> : undefined)}
      {secret && row(t(secret.state === "missing" ? "studio.channels.event.secret.missing" : "studio.channels.event.secret.kept"))}
      {mandate && row(t("studio.channels.event.aloneTitle"), t("studio.channels.event.alone", { what: allowed, name: mandate.name }))}
    </ul>
    {address && detail && <div className="px-3 py-2">
      <ChannelAddress channel={detail.channel} busy={card.busy} run={card.run} />
      {card.error && <p role="alert" className="text-[13px] text-danger">{card.error}</p>}
    </div>}
    <ChannelConfirm asked={card.confirming?.confirmation ?? null} name={node.name} confirmLabel={card.confirming?.change.confirmLabel ?? ""} busy={card.busy} onCancel={card.cancel} onConfirm={card.confirm} />
    <h3 className={GROUP}>{t("studio.channels.event.whereTo")}</h3>
    {!lines.length && <p className={LINE}>{t("studio.channels.event.nobody")}</p>}
    <ul className="divide-y divide-hairline">{lines.map((link) => {
      const slot = slotOf(link), filter = items(link.id, "event-filter")?.filter, name = nameOf(link.to), slotName = slots.find((one) => one.id === slot)?.name;
      const words = filter === undefined ? "" : filterText(catalog, filter);
      const unlinks = link.can.some((one) => one.op === "unlink_event_channel" && one.allowed);
      return <NodeRow key={link.id} data-event-line={link.id} name={name} note={[slotName, words].filter(Boolean).join(": ")}
        below={unlinks ? <p className="mt-2 flex flex-wrap gap-2">
          {filter !== undefined && <button type="button" className={SMALL} aria-label={t("studio.channels.event.editFilterOf", { name })} onClick={() => onOpenEvent?.(id)}>{t("studio.channels.event.editFilter")}</button>}
          <button type="button" className={SMALL} disabled={busy || revision === undefined} aria-label={t("studio.channels.event.unlinkOf", { name })}
            onClick={() => send(`event-unlink`, { op: "unlink_event_channel", channel: id, revision: revision!, slot, from: end(link.to) })}>{t("studio.channels.event.unlink")}</button>
        </p> : undefined} />;
    })}</ul>
    <div className="px-3 empty:hidden">{under("event-unlink", title)}{under("event-link", title)}{under("event-turn", title)}</div>
    <div className="flex flex-wrap gap-2 p-3 empty:hidden">
      {may("link_event_channel") && detail && catalog && <button type="button" className={SMALL} onClick={() => setStep({ ask: "who" })}>{t("studio.channels.event.link")}</button>}
      {may("turn_event_channel") && detail && <button type="button" className={SMALL} disabled={busy} onClick={() => void turn(node.state === "on" || node.state === "watching" ? "paused" : "on")}>{t(node.state === "on" || node.state === "watching" ? "studio.channels.event.off" : "studio.channels.event.on")}</button>}
      {onOpenEvent && <button type="button" className={SMALL} onClick={() => onOpenEvent(id)}>{t("studio.channels.openEvent")}</button>}
    </div>
    {step && <NodeModal steps={steps} onBack={() => setStep(step.ask === "how" ? { ask: "slot", to: step.to } : { ask: "who" })} onClose={() => setStep(null)} />}
  </>;
}
