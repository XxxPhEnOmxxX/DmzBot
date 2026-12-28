import { X } from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { sendLine, type Send, type SendLine } from "@/lib/studio/send-summary";
import type { LocaleKey } from "@/locales";
import { useHasLiveReply } from "@/state/live-reply";
import type { Bot } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { useTurnLive } from "@/state/turn-status";

const WORDS: Record<Exclude<SendLine["state"], "answered">, LocaleKey> = { sent: "studio.sent.sent", queued: "studio.sent.queued", writing: "studio.state.writing", failed: "studio.state.failed" };
const NO_QUEUE: readonly { text: string }[] = [];

/** What became of a message sent from the map, bot by bot. */
export function SendSummary({ sends, bots, onAgain, onOpen, onClose }: {
  sends: readonly Send[];
  bots: readonly Bot[];
  onAgain: (sendId: string) => void;
  onOpen: (botId: string) => void;
  onClose: () => void;
}) {
  const lines = sends.flatMap((send) => { const bot = bots.find(({ id }) => id === send.botId); return bot ? [{ send, bot }] : []; });
  if (!lines.length) return null;
  return <section aria-label={t("studio.sent.label")} data-studio-summary className="popover-surface rounded-xl border border-hairline bg-menu py-1.5">
    <div className="flex items-center gap-2 ps-3.5 pe-1.5">
      <h2 className="min-w-0 flex-1 text-[13px] font-medium leading-[18px] text-ink">{t("studio.sent.label")}</h2>
      <button type="button" data-studio-summary-close aria-label={t("common.close")} title={t("common.close")} onClick={onClose}
        className="flex size-7 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10"><X size={14} aria-hidden /></button>
    </div>
    <ul aria-live="polite" className="max-h-[min(240px,40vh)] overflow-y-auto px-1.5">
      {lines.map(({ send, bot }) => <Line key={send.sendId} send={send} bot={bot} onAgain={onAgain} onOpen={onOpen} />)}
    </ul>
  </section>;
}

function Line({ send, bot, onAgain, onOpen }: { send: Send; bot: Bot; onAgain: (sendId: string) => void; onOpen: (botId: string) => void }) {
  const queue = useStoreSelector((state) => state.pendingQueued[send.threadId]) ?? NO_QUEUE;
  const turn = useTurnLive(send.threadId).status?.activity, reply = useHasLiveReply(send.threadId);
  const { state, line } = sendLine(send, bot, { queue, busy: Boolean(bot.busy), writing: turn === "reply" && reply });
  // One the server took and that ended in an error is in the conversation: sent again, it would be there twice.
  const refused = send.state === "failed";
  return <li data-studio-send-line={bot.id} data-state={state} className="flex items-center gap-1">
    <button type="button" onClick={() => onOpen(bot.id)} title={line} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-start hover:bg-menu-hover touch:py-2.5">
      <BotAvatar bot={bot} label="" size={24} rest />
      <span className="max-w-[45%] shrink-0 truncate text-[13px] font-medium leading-[18px] text-ink"><bdi>{bot.name}</bdi></span>
      <span className={cn("min-w-0 flex-1 truncate text-[13px] leading-[18px]", state === "failed" ? "text-danger" : "text-ink-secondary")}>
        {state === "answered" && line ? <bdi>{line}</bdi> : t(refused ? "studio.sent.notSent" : state === "answered" ? "studio.state.done" : WORDS[state])}
      </span>
    </button>
    {refused && <button type="button" data-studio-send-again onClick={() => onAgain(send.sendId)} aria-label={t("studio.retryFamily", { name: bot.name })} className="ui-button ui-button-sm shrink-0">{t("studio.retry")}</button>}
  </li>;
}
