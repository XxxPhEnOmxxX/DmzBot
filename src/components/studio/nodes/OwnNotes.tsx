import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { t } from "@/lib/i18n";
import { MEMORY_INDEX, ownMemoryHistory, saveMemoryDoc } from "@/lib/memory";
import type { Bot } from "@/state/store";
import { LoadFailed, Loading } from "../../LoadFailed";
import { MemoryHistory } from "../../bot-panel/MemoryHistory";
import { MemoryText } from "../../bot-panel/MemoryText";
import { useMemoryDoc } from "../../bot-panel/use-memory-doc";
import { useCardWho } from "../card/card-hold";

/** The person's own layer of the bot's memory, which only they read and write. Nothing is asked for until it is opened;
 * `alone`, where it is all the node has, it starts open. */
export function OwnNotes({ bot, alone = false }: { bot: Bot; alone?: boolean }) {
  const [open, setOpen] = useState(alone), Arrow = open ? ChevronDown : ChevronRight;
  return <div data-memory-part="mine" data-card-row="mine" className={alone ? undefined : "border-t border-hairline"}>
    <button type="button" aria-expanded={open} data-card-window={open ? undefined : ""} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-start text-[13px] leading-[18px] touch:py-3">
      <Arrow size={14} aria-hidden className={`shrink-0 text-ink-secondary ${open ? "" : "rtl:-scale-x-100"}`} />{t("studio.memory.yours")}
    </button>
    {open && <Notes bot={bot} />}
  </div>;
}

function Notes({ bot }: { bot: Bot }) {
  // The server refuses every write from who only sees the bot, their own notes included.
  const { uses } = useCardWho(bot), memory = useMemoryDoc(bot), index = memory.docs?.find((doc) => doc.path === MEMORY_INDEX);
  if (memory.error) return <LoadFailed onRetry={() => void memory.reload()} className="p-3" />;
  if (!index) return <Loading className="p-3" />;
  return <div className="flex flex-col gap-4 px-1 pb-3">
    {[index, ...memory.docs!.filter((doc) => doc !== index)].map((doc, at) => (
      // Several bots can be open on the map, and a topic's name may hold spaces: neither may reach the field's id.
      <MemoryText key={doc.path} attr={`mine-${bot.id}-${at}`} label={doc === index ? t("memoryPage.everywhere") : doc.path.replace(/^memory\//, "").replace(/\.md$/, "")} doc={doc} readOnly={!uses} placeholder={t("memoryPage.empty")}
        save={(text, hash) => saveMemoryDoc(bot.id, doc.path, text, hash, true)} />
    ))}
    <MemoryHistory base={ownMemoryHistory(bot.id)} botName={bot.name} label={t("studio.memory.yoursChanges")} tidyName={t("studio.memory.yoursTidy")} canChange={uses} why="studio.memory.yoursReadOnly" onChanged={() => void memory.reload()} />
  </div>;
}
