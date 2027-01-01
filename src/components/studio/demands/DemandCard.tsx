// One demand on a board (2026-12-27-87): what the server sent this reader, and, once clicked, all they may have of it.
import { useEffect } from "react";

import type { DemandReply, DemandSeen } from "../../../../shared/demands";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { actOnDemand, openDemand } from "@/lib/studio/demands";
import { ApiError } from "@/state/api";
import { DemandActions, type Assignee } from "./DemandActions";

const said = (error: unknown) => (error instanceof ApiError ? error.message : t("identity.error.unreachable"));

/** What a card holds. The board keeps it by id: a card that changes column is mounted anew. */
export interface Held { open: boolean; reply: DemandReply | null; pending: boolean; refused: string | null; words: string }
export const UNTOUCHED: Held = { open: false, reply: null, pending: false, refused: null, words: "" };

export function DemandCard({ demand, bots, held, keep, onChanged }: { demand: DemandSeen; bots: readonly Assignee[]; held: Held; keep: (patch: Partial<Held>) => void; onChanged: () => void }) {
  const { open, pending, refused, words } = held;
  const setReply = (next: DemandReply | null) => keep({ reply: next }), setRefused = (next: string | null) => keep({ refused: next });
  // Security: all of it stays on screen only while the reader may have it. A reading that fails takes the last one
  // with it, and so does a board that now tells them only that the demand is there.
  const lost = demand.view === "outline" && !demand.opens && held.reply?.demand?.view === "all";
  const reply = lost ? null : held.reply;
  useEffect(() => { if (lost) setReply(null); }, [lost]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = () => openDemand(demand.id).then(setReply, (error: unknown) => keep({ reply: null, refused: said(error) }));
  // Security: reading someone else's is written down under the reader's name, so what is open is not read again by itself.
  const behind = open && reply?.demand != null && reply.demand.version < demand.version;
  const toggle = () => {
    keep({ open: !open, refused: null, ...(open ? { reply: null } : {}) });
    if (!open) void load();
  };
  const act = async (body: object) => {
    keep({ pending: true, refused: null });
    try {
      setReply(await actOnDemand(demand.id, body));
    } catch (error) {
      setRefused(said(error));
      // Never sent again: the person looks at how it stands now.
      await load();
    }
    keep({ pending: false });
    onChanged();
  };
  const full = reply?.demand?.view === "all" ? reply.demand : null;
  const row = full ?? (demand.view === "all" ? demand : null);
  const title = demand.view === "all" ? demand.title : demand.label || t("studio.demands.kind");
  return <li data-demand={demand.id} className="rounded-xl border border-hairline bg-card">
    <button type="button" aria-expanded={open} onClick={toggle} className="flex w-full flex-col gap-0.5 rounded-xl p-2.5 text-start hover:bg-ink/[0.04]">
      <span className="break-words text-[13px] font-medium text-ink">{title}</span>
      <span className="text-[12px] text-ink-secondary">{[t(`studio.demands.status.${demand.status}`), demand.owner?.name, demand.yours && t("studio.demands.yours")].filter(Boolean).join(" · ")}</span>
      {row?.reason === "asked-to-stop" && <span className="break-words text-[12px] text-ink-secondary">{demand.status === "stalled"
        ? row.who ? t("studio.demands.askedToStop", { who: row.who }) : t("studio.demands.askedToStopUnnamed")
        : row.who ? t("studio.demands.askedToStopClosed", { who: row.who }) : t("studio.demands.askedToStopClosedUnnamed")}</span>}
      {demand.view === "all" && demand.need && <span className="break-words text-[12px] text-ink-secondary">{demand.need}</span>}
      {demand.view === "all" && demand.urgent && <span className={cn("text-[12px] font-medium text-warning")}>{t("studio.demands.urgent")}</span>}
    </button>
    {open && <div className="flex flex-col gap-2 border-t border-hairline p-2.5">
      {full?.quote && <p className="break-words text-[13px] text-ink-secondary">“{full.quote}”</p>}
      {full?.evidence && <p className="break-words text-[13px] text-ink">{full.evidence}</p>}
      {behind && <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-[13px] text-ink-secondary">{t("studio.demands.changed")}</p>
        <button type="button" className="rounded-full border border-hairline px-3 py-1.5 text-[13px] text-ink hover:bg-ink/[0.06] touch:py-2.5" onClick={() => { setRefused(null); void load(); }}>{t("studio.operation.refresh")}</button>
      </div>}
      {refused && <p role="alert" className="text-[13px] text-danger">{refused}</p>}
      {reply?.demand && <DemandActions demand={reply.demand} can={reply.can} bots={bots.filter(({ id }) => id !== demand.owner?.id)} pending={pending} words={words} onWords={(next) => keep({ words: next })} onAct={(body) => void act(body)} />}
    </div>}
  </li>;
}
