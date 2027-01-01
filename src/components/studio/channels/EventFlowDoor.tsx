// The flow of an event channel open over the Studio, at the step a filter is asked (2026-12-27-99, P18): the editor of
// Automations itself, so that the filter has no second place to live.
import { lazy, Suspense, useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useKeepFocusInside } from "@/hooks/use-modal-dialog";
import { nodeById, stepEntry, stepOf } from "@/lib/flow-links";
import { t } from "@/lib/i18n";
import { addPhoneWindow } from "@/lib/phone-layers";
import { useEventChannels } from "@/state/event-channels";
import { useStoreSelector } from "@/state/store-select";
import { wayRules, type ChannelCatalog, type FlowDocument } from "../../../../shared/event-channel";

const FlowEditor = lazy(() => import("../../event-channels/FlowEditor").then((module) => ({ default: module.FlowEditor })));

/** The nearest step before the one that wakes this slot which asks something on the way; the one that wakes it when none
 * does, as when the slot goes by the value of a field. */
export function filterStep(catalog: ChannelCatalog, flow: FlowDocument, slot: string): string | undefined {
  const wakes = flow.nodes.filter((node) => Array.isArray(node.to) && (node.to as { slot?: unknown }[]).some((one) => one?.slot === slot));
  const seen = new Set(wakes.map((node) => node.id));
  for (const id of seen) {
    for (const [from, to] of flow.links) {
      if (to !== id) continue;
      const before = stepOf(from), node = nodeById(flow, before);
      if (node && wayRules(stepEntry(catalog, node)?.ways, node, from.slice(before.length + 1)).length) return before;
      seen.add(before);
    }
  }
  return wakes[0]?.id;
}

export function EventFlowDoor({ channel, step, onClose, onSaved }: { channel: string; step?: string; onClose: () => void; onSaved: () => void }) {
  const bots = useStoreSelector((state) => state.bots), { groups } = useEventChannels(true);
  const own = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  useKeepFocusInside(own);
  // What is under it is out of reach, of the keyboard too, while the editor is over it.
  useEffect(() => {
    const under = document.getElementById("root"), before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const away = addPhoneWindow(() => close.current());
    under?.setAttribute("inert", "");
    own.current?.focus();
    return () => { away(); under?.removeAttribute("inert"); before?.focus(); };
  }, []);
  // A step's panel closes itself by Escape and says so; only an Escape nobody took leaves the editor.
  const keys = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); onClose(); }
  };
  return createPortal(
    <div ref={own} role="dialog" aria-modal="true" aria-label={t("eventChannels.edit.title")} tabIndex={-1} data-studio-modal onKeyDown={keys}
      onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} className="fixed inset-0 z-40 flex bg-app text-ink outline-none">
      <Suspense fallback={<p role="status" className="m-auto text-[13px] text-ink-secondary">{t("eventChannels.edit.loading")}</p>}>
        <FlowEditor channel={channel} step={step} bots={bots.filter((bot) => !bot.hidden).map(({ id, name, defaultBot }) => ({ id, name, ...(defaultBot?.person ? { personal: true } : {}) }))}
          groups={groups} onClose={onClose} onSaved={onSaved} />
      </Suspense>
    </div>,
    document.body,
  );
}
