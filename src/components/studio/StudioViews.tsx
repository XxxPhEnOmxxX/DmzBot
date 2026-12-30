// The Studio's work views (2026-12-27-87): demands and operation, in the map's place. With `features.singleLine` off
// neither is offered and none of their routes is asked.
import { useEffect, useState, type ReactNode } from "react";

import { singleLineEnabled } from "@/lib/feature-flags";
import { CHAT_WIDTH } from "@/lib/studio/panes";
import { isWorkLook, type StudioLook, type WorkLook } from "@/lib/studio/detail";
import { readLines } from "@/lib/studio/lines-view";
import type { StudioTree } from "@/lib/studio/tree";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { parseNodeId } from "../../../shared/studio";
import { DemandBoard } from "./demands/DemandBoard";
import { LinePane } from "./operation/LinePane";
import { OperationView } from "./operation/OperationView";

interface Named { id: string; name: string }

/** The bots under what is selected: that bot, those of that group, or all of them. */
export function botsInFocus(tree: StudioTree, selected: string | null, bots: readonly Named[]): readonly Named[] {
  const node = selected === null ? undefined : tree.nodes.get(selected);
  if (!node || (node.kind !== "bot" && node.kind !== "unit")) return bots;
  const under = new Set([...tree.nodes].filter(([key]) => key === selected || key.startsWith(`${selected}/`)).map(([, { id }]) => parseNodeId(id)).filter((one) => one?.kind === "bot").map((one) => one!.id));
  return bots.filter(({ id }) => under.has(id));
}


/** Whether some bot in focus gives this person a line: without one there is no operation view to offer. */
function useHasLines(wanted: boolean, bots: readonly Named[]): boolean {
  const [has, setHas] = useState(false), asked = bots.map(({ id }) => id).join(" ");
  useEffect(() => {
    if (!wanted) return;
    const left = new AbortController();
    void (async () => {
      for (const id of asked ? asked.split(" ") : []) {
        const { total } = await readLines(id, 1, left.signal);
        if (left.signal.aborted) return;
        if (total) return setHas(true);
      }
      setHas(false);
    })().catch(() => {});
    return () => left.abort();
  }, [wanted, asked]);
  return wanted && has;
}

export function workLooks(on: boolean, lines: boolean, look: StudioLook): readonly WorkLook[] {
  if (!on) return [];
  // The one being looked at stays, also once its focus has no line.
  return lines || look === "operation" ? ["demands", "operation"] : ["demands"];
}

export function useWorkViews({ shown, tree, look, bots, selected }: { shown: boolean; tree: StudioTree; look: StudioLook; bots: readonly Named[]; selected: string | null }) {
  const on = useStoreSelector((state) => singleLineEnabled(state.config));
  const inFocus = botsInFocus(tree, selected, bots), lines = useHasLines(on && shown, inFocus);
  const id = selected === null ? null : tree.nodes.get(selected)?.id ?? null;
  return { looks: workLooks(on, lines, look), work: on && isWorkLook(look) ? look : null, focus: id, bots, inFocus };
}

/** The map or the list, or the work view that takes their place. A line that is open stands where the chat would. */
export function WorkViews({ works: { work, focus, bots, inFocus }, chatOpen, children }: { works: ReturnType<typeof useWorkViews>; chatOpen: boolean; children: ReactNode }) {
  const dispatch = useStoreDispatch();
  const [line, setLine] = useState<{ botId: string; lineId: string } | null>(null);
  // A conversation opened meanwhile takes its place back, and a line is not kept open out of sight.
  useEffect(() => { if (chatOpen || work !== "operation") setLine(null); }, [chatOpen, work]);
  if (!work) return children;
  if (work === "demands") return <DemandBoard focus={focus} bots={bots} />;
  return <div className="flex size-full min-h-0">
    <div className={`min-w-0 flex-1${line ? " max-md:hidden" : ""}`}><OperationView bots={inFocus} onOpen={(botId, lineId) => { if (chatOpen) dispatch({ type: "showStudio" }); setLine({ botId, lineId }); }} /></div>
    {/* Narrower than this, what floats at the foot of the Studio would lie over the pane's actions. */}
    {line && <div className="h-full min-w-0 shrink-0 border-s border-hairline max-xl:pb-16 max-md:flex-1" style={{ width: `min(100%, ${CHAT_WIDTH}px)` }}><LinePane botId={line.botId} lineId={line.lineId} onClose={() => setLine(null)} /></div>}
  </div>;
}
