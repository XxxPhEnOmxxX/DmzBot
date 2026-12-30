import { useEffect, useState } from "react";

import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { fetchLayerHistory, revertLayerChange, tidyLayer } from "@/lib/memory";
import { localizedRelativeTime } from "@/lib/relative-time";
import { localizedTidySummary, MemoryJournalList } from "../bot-settings/MemoryJournalList";
import { buttonCls, Card } from "./rows";

/** The changes to one memory layer, with undo and tidy-up for whoever may change it: a person's own, or a room's.
 * `onChanged` reloads what is shown of the notes themselves. */
export function MemoryHistory({ base, botName, label, canChange, why = "memory.history.readOnly", tidyName, onChanged }: { base: string; botName: string; label: string; canChange: boolean; why?: LocaleKey; /** Where another tidy-up is on the same screen, this one's name for who does not see it. */ tidyName?: string; onChanged?: () => void }) {
  const [history, setHistory] = useState<(Awaited<ReturnType<typeof fetchLayerHistory>> & { base: string }) | null>(null);
  const [reverting, setReverting] = useState<string | null>(null);
  const [tidying, setTidying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () => fetchLayerHistory(base).then((next) => setHistory({ ...next, base }));
  const fail = (cause: unknown) => setError(cause instanceof Error ? cause.message : t("botPanel.library.memoryError"));
  useEffect(() => {
    setError(null);
    setNotice(null);
    void load().catch(fail);
  }, [base]);

  const change = async (run: () => Promise<string>) => {
    setError(null);
    setNotice(null);
    try {
      const said = await run();
      await load();
      setNotice(said);
      onChanged?.();
    } catch (cause) {
      fail(cause);
    }
  };
  const shown = history?.base === base ? history : null;
  const last = shown?.upkeep.lastTidy;

  return (
    <Card label={label}>
      <div data-memory-history="" className="flex flex-col gap-3 px-3.5 py-3">
        {canChange && shown?.upkeep.enabled && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={buttonCls} disabled={tidying} aria-label={tidyName} onClick={() => {
              setTidying(true);
              void change(async () => {
                const { report } = await tidyLayer(base);
                return `${localizedTidySummary(report)}.${report.note ? ` ${report.note}` : ""}`;
              }).finally(() => setTidying(false));
            }}>
              {tidying ? t("memory.upkeep.tidying") : t("memory.upkeep.tidyNow")}
            </button>
            <span className="text-[13px] text-ink-secondary">
              {last ? t("memory.upkeep.lastTidy", { time: localizedRelativeTime(last.at, activeLocale()), summary: localizedTidySummary(last).toLowerCase() }) : t("memory.upkeep.notTidied")}
            </span>
          </div>
        )}
        {notice && <p role="status" className="text-[13px] text-ink-secondary">{notice}</p>}
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        {!canChange && <p className="text-[13px] text-ink-secondary">{t(why)}</p>}
        {(shown || !error) && (
          <MemoryJournalList rows={shown?.rows ?? null} botName={botName} reverting={reverting} onRevert={canChange ? (row) => {
            setReverting(row.id);
            void change(async () => {
              await revertLayerChange(base, row.id);
              return t("memory.restored", { path: row.path });
            }).finally(() => setReverting(null));
          } : undefined} />
        )}
      </div>
    </Card>
  );
}
