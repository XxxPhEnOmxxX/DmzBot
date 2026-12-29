// Which slot of an entry channel a new line fills, and whether it takes the slot or shares it (2026-12-27-99, P18). It
// only builds the operation: who asked previews and applies it, and the server checks it again.
import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import type { EventChannelOperation } from "@/lib/studio/change-api";
import type { StudioView } from "../../../../shared/studio";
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
