import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { fetchMemoryJournal, revertMemoryChange, type MemoryJournalRow } from "@/lib/memory";
import type { Bot } from "@/state/store";
import { LoadFailed } from "../../LoadFailed";
import { MemoryJournalList } from "../../bot-settings/MemoryJournalList";
import { NodeModal } from "../open/NodeModal";

/** Every change to the bot's memory, and taking one back. */
export function MemoryChanges({ bot, onChanged, onClose }: { bot: Bot; onChanged: () => void; onClose: () => void }) {
  const [rows, setRows] = useState<MemoryJournalRow[] | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  const [reverting, setReverting] = useState<string | null>(null), [said, setSaid] = useState<{ text: string; failed?: boolean } | null>(null);
  useEffect(() => {
    let left = false;
    setFailed(false);
    fetchMemoryJournal(bot.id).then((read) => { if (!left) setRows(read); }, () => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [bot.id, tries]);
  const revert = async ({ id, path }: MemoryJournalRow) => {
    setReverting(id); setSaid(null);
    try {
      await revertMemoryChange(bot.id, id);
      setSaid({ text: t("memory.restored", { path }) });
      setTries((now) => now + 1);
      onChanged();
    } catch (cause) { setSaid({ text: cause instanceof Error ? cause.message : String(cause), failed: true }); } finally { setReverting(null); }
  };
  return <NodeModal onClose={onClose} steps={[{ title: t("memory.changes"), body: <div className="space-y-3">
    <p className="text-[13px] leading-[18px] text-ink-secondary">{t("memory.changesHelp")}</p>
    {said && <p role={said.failed ? "alert" : "status"} className={said.failed ? "text-[13px] text-danger" : "text-[13px] text-ink-secondary"}>{said.text}</p>}
    {failed && <LoadFailed onRetry={() => setTries((now) => now + 1)} />}
    {(rows || !failed) && <MemoryJournalList rows={rows} botName={bot.name} reverting={reverting} onRevert={(row) => void revert(row)} />}
  </div> }]} />;
}
