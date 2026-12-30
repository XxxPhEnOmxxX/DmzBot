// The Studio's operation view (2026-12-27-87): each bot in focus with its lines of work, as the server lists them.
// Mounted only with `features.singleLine` on.
import { useCallback, useEffect, useState } from "react";

import type { LineCounts, LinesPage, LineView } from "../../../../shared/work-lines";
import { ShowMoreRow } from "@/components/bot-panel/rows";
import { intlLocale, t } from "@/lib/i18n";
import { readCounts, readLines } from "@/lib/studio/lines-view";
import { ApiError } from "@/state/api";

const REFRESH_MS = 10_000;
export interface OperatedBot { id: string; name: string }

export function OperationView({ bots, onOpen }: { bots: readonly OperatedBot[]; onOpen: (botId: string, lineId: string) => void }) {
  const [empty, setEmpty] = useState<ReadonlySet<string>>(new Set());
  const told = useCallback((botId: string, none: boolean) => setEmpty((held) => {
    if (held.has(botId) === none) return held;
    const next = new Set(held);
    if (none) next.add(botId); else next.delete(botId);
    return next;
  }), []);
  return <div data-operation-view className="flex size-full min-h-0 flex-col gap-4 overflow-y-auto p-3">
    {bots.every(({ id }) => empty.has(id)) && <p className="text-[13px] text-ink-secondary">{t("studio.operation.none")}</p>}
    {bots.map((bot) => <BotLines key={bot.id} bot={bot} onTold={told} onOpen={onOpen} />)}
  </div>;
}

function BotLines({ bot, onTold, onOpen }: { bot: OperatedBot; onTold: (botId: string, none: boolean) => void; onOpen: (botId: string, lineId: string) => void }) {
  const [pages, setPages] = useState(1), [page, setPage] = useState<LinesPage | null>(null), [failed, setFailed] = useState<string | null>(null);
  const [turn, setTurn] = useState(0), [counts, setCounts] = useState<LineCounts | null>(null);
  useEffect(() => {
    const left = new AbortController();
    void readCounts(bot.id, left.signal).then((next) => { if (!left.signal.aborted) setCounts(next); });
    return () => left.abort();
  }, [bot.id]);
  useEffect(() => {
    const timer = setInterval(() => setTurn((count) => count + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const left = new AbortController();
    readLines(bot.id, pages, left.signal).then((next) => {
      if (left.signal.aborted) return;
      setPage(next);
      setFailed(null);
      onTold(bot.id, next.total === 0);
    }, (error: unknown) => {
      if (left.signal.aborted) return;
      setPage(null);
      setFailed(error instanceof ApiError ? error.message : t("identity.error.unreachable"));
    });
    return () => left.abort();
  }, [bot.id, pages, turn, onTold]);
  if (!failed && !page?.lines.length) return null;
  return <section aria-label={bot.name} className="flex flex-col gap-1.5">
    <h2 className="text-[13px] font-medium text-ink-secondary">{bot.name}</h2>
    {counts?.total && <p data-line-counts className="text-[12px] text-ink-secondary">{t("studio.operation.counts", { open: counts.total.open, done: counts.total.done, failed: counts.total.failed })}</p>}
    {failed && <p role="alert" className="text-[13px] text-danger">{failed}</p>}
    <ul className="flex flex-col gap-1.5">{page?.lines.map((line) => <Row key={line.id} line={line} onOpen={() => onOpen(bot.id, line.id)} />)}</ul>
    {page && page.lines.length < page.total && <ShowMoreRow data-panel-page={bot.id} onClick={() => setPages((count) => count + 1)} />}
  </section>;
}

function Row({ line, onOpen }: { line: LineView; onOpen: () => void }) {
  const title = line.name ?? line.label ?? t(`studio.operation.origin.${line.origin}`);
  const facts = [
    t(`studio.operation.origin.${line.origin}`), line.label, line.status && t(`studio.line.status.${line.status}`),
    line.blocked && t(`studio.line.blocked.${line.blocked}`), line.paused && line.blocked !== "paused" && t("studio.line.blocked.paused"),
    line.taken && (line.taken.mine ? t("studio.operation.takenByYou") : t("studio.operation.takenBy", { name: line.taken.by })),
    new Date(line.since).toLocaleString(intlLocale()),
  ];
  return <li data-line={line.id} className="rounded-xl border border-hairline bg-surface">
    <button type="button" onClick={onOpen} className="flex w-full flex-col gap-0.5 rounded-xl p-2.5 text-start hover:bg-ink/[0.04]">
      <span className="break-words text-[13px] font-medium text-ink"><bdi>{title}</bdi></span>
      <span className="text-[12px] text-ink-secondary">{facts.filter(Boolean).join(" · ")}</span>
    </button>
  </li>;
}
