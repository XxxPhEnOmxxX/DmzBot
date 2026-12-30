// The Studio's demand view (2026-12-27-87): the board of the node in focus, in columns of where each demand stands.
// Mounted only with `features.singleLine` on: off, none of its routes are asked.
import { useCallback, useEffect, useRef, useState } from "react";

import type { DemandsPage } from "../../../../shared/demands";
import { Segmented, ShowMoreRow } from "@/components/bot-panel/rows";
import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { boardPath, COLUMNS, readBoard, type Column } from "@/lib/studio/demands";
import { ApiError } from "@/state/api";
import type { Assignee } from "./DemandActions";
import { DemandCard, UNTOUCHED, type Held } from "./DemandCard";

/** The board of what `path` reads, again each time the server says demands changed. Null until read. */
function useBoard(path: string, pages: number, closed: boolean, wanted: boolean) {
  const [held, setHeld] = useState<{ of: string; page: DemandsPage } | null>(null), [failed, setFailed] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const again = useCallback(() => setTurn((count) => count + 1), []);
  const of = `${path} ${closed}`;
  useEffect(() => {
    if (!wanted) return;
    const left = new AbortController();
    readBoard(path, pages, closed, left.signal).then((page) => {
      if (!left.signal.aborted) { setHeld({ of, page }); setFailed(null); }
    }, (error: unknown) => {
      if (left.signal.aborted) return;
      setHeld(null);
      setFailed(error instanceof ApiError ? error.message : t("identity.error.unreachable"));
    });
    return () => left.abort();
  }, [path, pages, closed, wanted, turn, of]);
  return { board: held?.of === of ? held.page : null, failed, again };
}

export function DemandBoard({ focus, bots }: { focus: string | null; bots: readonly Assignee[] }) {
  const path = boardPath(focus);
  return <Board key={path} path={path} bots={bots} />;
}

function Board({ path, bots }: { path: string; bots: readonly Assignee[] }) {
  const [pages, setPages] = useState(1), [endedPages, setEndedPages] = useState(1), [ended, setEnded] = useState(false);
  const [shown, setShown] = useState<Column | null>(null);
  const open = useBoard(path, pages, false, true), closed = useBoard(path, endedPages, true, ended);
  const changed = useRef(() => {});
  changed.current = () => { open.again(); closed.again(); };
  useEffect(() => {
    const read = () => changed.current();
    return listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "demands") read(); }, onMissedFrames: read });
  }, []);
  const demands = open.board?.demands ?? [];
  const [held, setHeld] = useState<Record<string, Held>>({});
  const keep = (id: string) => (patch: Partial<Held>) => setHeld((all) => ({ ...all, [id]: { ...(all[id] ?? UNTOUCHED), ...patch } }));
  // The card last touched: a narrow screen goes where it goes, and a refusal of one that ended is still read.
  const [touched, setTouched] = useState<string | null>(null);
  const moved = demands.find(({ id }) => id === touched)?.status;
  const picked = COLUMNS.find((status) => status === moved) ?? shown ?? COLUMNS.find((status) => demands.some((one) => one.status === status)) ?? "active";
  const lost = open.board !== null && touched !== null && moved === undefined && Boolean(held[touched]?.refused);
  useEffect(() => { if (lost) setEnded(true); }, [lost]);
  const cards = (list: DemandsPage["demands"]) => list.map((demand) => <DemandCard key={demand.id} demand={demand} bots={bots} held={held[demand.id] ?? UNTOUCHED}
    keep={(patch) => {
      // Only what the person does moves what is followed: not a reading that arrives late.
      if (patch.open !== undefined || patch.words !== undefined || patch.pending) setTouched(patch.open === false ? null : demand.id);
      keep(demand.id)(patch);
    }} onChanged={() => changed.current()} />);
  return <div data-demand-board className="flex size-full min-h-0 flex-col gap-3 overflow-y-auto p-3">
    {open.failed && <p role="alert" className="text-[13px] text-danger">{open.failed}</p>}
    <div className="md:hidden">
      <Segmented label={t("studio.demands.column")} attr="data-demand-pick" value={picked} onChange={(status) => { setTouched(null); setShown(status); }}
        options={COLUMNS.map((status) => ({ value: status, label: t(`studio.demands.status.${status}`) }))} />
    </div>
    <div className="flex items-start gap-3 md:overflow-x-auto">
      {COLUMNS.map((status) => {
        const inIt = demands.filter((one) => one.status === status);
        return <section key={status} data-demand-column={status} aria-label={t(`studio.demands.status.${status}`)}
          className={`flex min-w-0 flex-1 flex-col gap-2 md:min-w-56${status === picked ? "" : " max-md:hidden"}`}>
          <h2 className="text-[13px] font-medium text-ink-secondary">{t(`studio.demands.status.${status}`)} · {inIt.length}</h2>
          <ul className="flex flex-col gap-2">{cards(inIt)}</ul>
        </section>;
      })}
    </div>
    {open.board && demands.length < open.board.total && <ShowMoreRow onClick={() => setPages((count) => count + 1)} />}
    <section className="flex flex-col gap-2">
      <button type="button" aria-expanded={ended} onClick={() => setEnded(!ended)} className="self-start rounded-lg px-2 py-1.5 text-[13px] text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:py-3">
        {t(ended ? "studio.demands.hideEnded" : "studio.demands.showEnded")}
      </button>
      {ended && closed.failed && <p role="alert" className="text-[13px] text-danger">{closed.failed}</p>}
      {ended && closed.board && <ul className="flex flex-col gap-2 md:max-w-md">{cards(closed.board.demands)}</ul>}
      {ended && closed.board && closed.board.demands.length < closed.board.total && <ShowMoreRow onClick={() => setEndedPages((count) => count + 1)} />}
    </section>
  </div>;
}
