// Which slot of an entry channel a new line fills, and whether it takes the slot or shares it (2026-12-27-99, P18). It
// only builds the operation: who asked previews and applies it, and the server checks it again.
import { useEffect, useRef, useState } from "react";
import { stepEntry } from "@/lib/flow-links";
import { slotNames, stepName } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import type { EventChannelOperation } from "@/lib/studio/change-api";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import type { ChannelCatalog, FlowDocument } from "../../../../shared/event-channel";
import type { ChannelDetail } from "../../../../shared/event-channel-view";
import type { StudioView } from "../../../../shared/studio";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal, type ModalStep } from "../open/NodeModal";

export interface EventSlot { id: string; name: string }
export type EventLinkOperation = Extract<EventChannelOperation, { op: "link_event_channel" }>;

export interface EventChannelSlotProps {
  /** The channel's own id. */
  id: string;
  view: StudioView;
  revision: number;
  slots: readonly EventSlot[];
  /** The node the line was pulled to; without it, who is asked first. */
  to?: string;
  onChoose: (operation: EventLinkOperation) => void;
  onClose: () => void;
}

type Step = { ask: "who" } | { ask: "slot"; to: string } | { ask: "how"; to: string; slot: string };

/** The slots a flow names, each by the first step that does. */
export function slotsOf(catalog: ChannelCatalog, flow: FlowDocument, who: Record<string, string>): { id: string; name: string }[] {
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

/** Who fills each slot today, for the steps named after it. */
export function slotWho(view: StudioView, detail: ChannelDetail, bots: readonly { id: string; name: string }[]): Record<string, string> {
  return slotNames(Object.fromEntries(detail.channel.slots.map((one) => [one.slot, one.unit ? { unit: one.unit } : { bots: one.bots ?? [] }])),
    (bot) => bots.find((one) => one.id === bot)?.name ?? bot, (unit) => view.nodes.find((one) => one.id === `unit:${unit}`)?.name ?? unit);
}

/** Where a line out of `event-channel:<id>` may land, from what this reader already sees. */
export function eventLinkTargets(view: StudioView, from: string): { node: string; allowed: boolean }[] {
  const allowed = view.nodes.find((one) => one.id === from)?.can.some((one) => one.op === "link_event_channel" && one.allowed) ?? false;
  return view.nodes.filter((one) => one.kind === "bot" || one.kind === "unit").map((one) => ({ node: one.id, allowed }));
}

export function EventChannelSlot({ id, view, revision, slots, to: pulled, onChoose, onClose }: EventChannelSlotProps) {
  const lines = view.links.filter((link) => link.from === `event-channel:${id}` && link.kind === "event-channel");
  const slotOf = (link: (typeof lines)[number]) => link.id.slice(`event-channel-link:${id}/`.length, -(link.to.length + 1));
  const nameOf = (target: string) => view.nodes.find((one) => one.id === target)?.name ?? target;
  /** The slots `target` has no line in yet. */
  const open = (target: string) => slots.filter((slot) => !lines.some((link) => link.to === target && slotOf(link) === slot.id));
  const taken = (slot: string) => lines.some((link) => slotOf(link) === slot);
  /** The only slot there is, free for `target`: nothing to ask. */
  const only = (target: string) => (slots.length === 1 && open(target).length === 1 ? slots[0]!.id : undefined);
  const fill = (target: string, slot: string, mode: "replace" | "share") => {
    onChoose({ op: "link_event_channel", channel: id, revision, slot, to: target.startsWith("unit:") ? { unit: target.slice(5) } : { bot: target.slice(4) }, mode });
    onClose();
  };
  const choose = (target: string, slot: string) => (taken(slot) ? setStep({ ask: "how", to: target, slot }) : fill(target, slot, "replace"));
  const pick = (target: string) => {
    const slot = only(target);
    if (slot === undefined) setStep({ ask: "slot", to: target });
    else choose(target, slot);
  };

  const [step, setStep] = useState<Step>(() => {
    if (pulled === undefined) return { ask: "who" };
    const slot = only(pulled);
    return slot !== undefined && taken(slot) ? { ask: "how", to: pulled, slot } : { ask: "slot", to: pulled };
  });
  const direct = pulled === undefined ? undefined : only(pulled), sure = direct !== undefined && !taken(direct), sent = useRef(false);
  useEffect(() => {
    if (!sure || sent.current) return;
    sent.current = true;
    fill(pulled!, direct, "replace");
  }, [sure]);
  if (sure) return null;

  const button = (key: string, label: string, onClick: () => void) => <li key={key} className="py-1"><button type="button" className="ui-button w-full touch:min-h-10" onClick={onClick}>{label}</button></li>;
  const who: ModalStep = { title: t("studio.channels.event.link"), body: <ul>{eventLinkTargets(view, `event-channel:${id}`).map(({ node }) => button(node, nameOf(node), () => pick(node)))}</ul> };
  const which = step.ask === "who" ? [] : [{ title: t("studio.channels.event.which"), body: <>
    <ul>{open(step.to).map((slot) => button(slot.id, slot.name, () => choose(step.to, slot.id)))}</ul>
    {!open(step.to).length && <p className="text-ink-secondary">{t("studio.channels.event.noSlot")}</p>}
  </> }];
  const how = step.ask !== "how" ? [] : [{ title: t("studio.channels.event.taken"),
    body: <p>{t("studio.channels.event.takenBody", { slot: slots.find((slot) => slot.id === step.slot)?.name ?? step.slot, who: lines.filter((link) => slotOf(link) === step.slot).map((link) => nameOf(link.to)).join(", ") })}</p>,
    foot: <>
      <button type="button" className="ui-button" onClick={() => fill(step.to, step.slot, "replace")}>{t("studio.channels.event.replace")}</button>
      {/* A group fills a slot alone. */}
      {step.to.startsWith("bot:") && !lines.some((link) => slotOf(link) === step.slot && link.to.startsWith("unit:")) && <button type="button" className="ui-button ui-button-primary" onClick={() => fill(step.to, step.slot, "share")}>{t("studio.channels.event.share")}</button>}
    </> }];
  const back = step.ask === "how" ? () => setStep({ ask: "slot", to: step.to }) : () => setStep({ ask: "who" });
  return <NodeModal steps={[...(pulled === undefined ? [who] : []), ...which, ...how]} onBack={back} onClose={onClose} />;
}

/** The same, for who only has the channel and where the line landed: it reads the revision and the slots itself. Security:
 * nothing is asked of the server for who the reading says may not link. */
export function EventChannelPull({ id, view, to, onChoose, onClose }: Pick<EventChannelSlotProps, "id" | "view" | "to" | "onChoose" | "onClose">) {
  const node = view.nodes.find((one) => one.id === `event-channel:${id}`);
  const may = node?.can.some((one) => one.op === "link_event_channel" && one.allowed) ?? false;
  const bots = useStoreSelector((state) => state.bots);
  const [read, setRead] = useState<{ detail: ChannelDetail; catalog: ChannelCatalog } | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    if (!may) return;
    let left = false;
    setFailed(false);
    Promise.all([api<ChannelDetail>(`/api/event-channels/${id}`), api<ChannelCatalog>("/api/event-channels/catalog")])
      .then(([detail, catalog]) => { if (!left) setRead({ detail, catalog }); }, () => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [id, may, tries]);
  if (!node || !may) return null;
  if (!read) return <NodeModal steps={[{ title: t("studio.channels.event.changing", { channel: node.name }), body: failed ? <LoadFailed onRetry={() => setTries((now) => now + 1)} /> : <Loading /> }]} onBack={onClose} onClose={onClose} />;
  return <EventChannelSlot id={id} view={view} to={to} revision={read.detail.channel.revision} slots={slotsOf(read.catalog, read.detail.flow, slotWho(view, read.detail, bots))} onChoose={onChoose} onClose={onClose} />;
}
