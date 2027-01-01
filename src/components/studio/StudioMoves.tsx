import { useCallback, useMemo, useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import type { Drop } from "@/lib/studio/drag";
import { namesIn } from "@/lib/studio/tree";
import { fetchLinkTargets, isEventSource, type LinkOperation } from "@/lib/studio/link-drag";
import type { GroupRequest } from "@/lib/open-group";
import { nodeId, parseNodeId, type StudioView } from "../../../shared/studio";
import { EventChannelPull, eventLinkTargets } from "./channels/EventChannelSlot";
import { AssemblyNote } from "./AssemblyNote";
import { LinkPreview } from "./LinkPreview";
import { MovePreview } from "./MovePreview";
import { itemName } from "./open/item-words";
import { UndoNotice } from "./UndoNotice";
import { useStudioChanges } from "./use-studio-changes";

/** What the tree needs for its nodes to be put elsewhere. */
export interface StudioMoves {
  /** What was asked of a node, by its id. */
  onDrop: (node: string, drop: Drop) => void;
  /** Where a line pulled from this node may land; null where it could not be read. */
  targets: typeof fetchLinkTargets;
  /** A line pulled to where it may land. An entry channel's brings no operation: its slot is asked first. */
  onLink: (from: string, to: string, operation?: LinkOperation, mayAsk?: true) => void;
  /** The link that waits for a yes, by the ids of its ends. */
  linking: { from: string; to: string } | null;
  /** Keeps the reading still during the gesture. */
  hold: () => () => void;
  /** The move that waits for a yes: the node, and the unit it would go to. */
  landing: { node: string; unit: string | null } | null;
  /** What activates a unit being put together, by its node's id; nothing for one this person may not. */
  activating: (node: string) => (() => void) | undefined;
  /** The question, for the foot of the map: over the bar of messages where there is one. */
  question: ReactNode;
  /** Over the map: what was done. */
  over: ReactNode;
  /** A question or a notice of what the person did is on the screen. */
  speaking: boolean;
}

/** Arranging and moving on the map, whole: what it returns goes to StudioTreeView. */
export function useStudioMoves({ view, hold, onGroup, onResource }: { view: StudioView; hold: () => () => void; /** Opens a unit where what it lacks is put right. */ onGroup?: (unit: string, block: GroupRequest["block"]) => void; /** Opens the group's node, by its node id: its resource bot is chosen there. */ onResource?: (node: string) => void }): StudioMoves {
  const { asking, notice, drop, link, revise, activate, apply, cancel, undo, dismiss, change } = useStudioChanges({ hold });
  const [picking, setPicking] = useState<{ from: string; to: string } | null>(null);
  const activating = useCallback((id: string) => {
    const node = view.nodes.find((one) => one.id === id);
    return node?.can.some(({ op, allowed }) => op === "activate_unit" && allowed) ? () => activate(id, node.name) : undefined;
  }, [view, activate]);
  return useMemo(() => {
    const name = (id: string) => {
      const item = view.items.find((one) => one.id === id);
      return view.nodes.find((one) => one.id === id)?.name ?? (item ? itemName(item) : namesIn(view).find((one) => one.id === id)?.name) ?? "";
    };
    return {
      onDrop: drop, hold, activating, speaking: Boolean(picking || asking || notice),
      targets: async (from) => (isEventSource(from) ? eventLinkTargets(view, from) : fetchLinkTargets(from)),
      onLink: (from, to, operation, mayAsk) => {
        if (isEventSource(from)) setPicking({ from, to });
        else if (operation) link(from, to, operation, mayAsk);
      },
      linking: picking ?? (asking?.link ? { from: asking.node, to: asking.link.to } : null),
      landing: asking && asking.activated === undefined && !asking.link && !isEventSource(asking.node) ? { node: asking.node, unit: asking.unit } : null,
      question: picking
        ? <EventChannelPull id={parseNodeId(picking.from)!.id} view={view} to={picking.to} onClose={() => setPicking(null)} onChoose={(operation) => change(operation, { node: picking.from, text: t("studio.channels.saved") })} />
        : asking && (asking.link
        ? <LinkPreview from={name(asking.node)} to={name(asking.link.to)} operation={asking.link.operation} mayAsk={asking.link.mayAsk} preview={asking.preview} error={asking.error} sending={asking.sending} onTerms={revise} onApply={apply} onCancel={cancel} />
        : isEventSource(asking.node)
        ? <MovePreview title={t("studio.channels.event.changing", { channel: name(asking.node) })} name={name(asking.node)} to={null} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel} />
        : asking.activated !== undefined
        ? <MovePreview title={t("studio.assembly.ask", { name: name(asking.node) })} applyLabel={t("studio.assembly.activate")} name={name(asking.node)} to={null} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel}>
          {onGroup && <AssemblyNote told missing={asking.preview?.warnings?.map(({ code }) => code) ?? []} unconnected={asking.preview?.warnings?.flatMap(({ bot }) => (bot ? [{ id: bot, name: name(nodeId("bot", bot)) }] : [])) ?? []} onGo={(block) => { cancel(); onGroup(parseNodeId(asking.node)!.id, block); }} onResource={onResource && (() => { cancel(); onResource(asking.node); })} />}
        </MovePreview>
        : <MovePreview title={asking.release && (asking.unit === null ? t("studio.release.askAll", { name: name(asking.node) }) : t("studio.release.ask", { name: name(asking.node), unit: name(asking.unit) }))} name={name(asking.node)} to={asking.unit === null ? null : name(asking.unit)} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel} />),
      over: !asking && notice && <UndoNotice key={notice.key} text={notice.text} node={notice.node} change={notice.change} failed={notice.failed} stays={notice.stays} sending={notice.sending} onUndo={undo} onDone={dismiss} />,
    };
  }, [view, hold, activating, onGroup, onResource, picking, change, asking, notice, drop, link, revise, apply, cancel, undo, dismiss]);
}

/** What letting go here would do, in words; nothing for an order, which the map shows. */
export const dropText = (drop: Drop | null, name: (unit: string) => string): string | null =>
  drop?.kind !== "move" ? null : drop.release ? (drop.unit === null ? t("studio.release.toAll") : t("studio.release.to", { unit: name(drop.unit) })) : drop.unit === null ? t("studio.drag.out") : t("studio.drag.to", { unit: name(drop.unit) });
