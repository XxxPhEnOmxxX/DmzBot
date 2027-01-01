// Where whoever took a line over writes to who it is with (2026-12-27-87). The server says who may and what is refused.
import type { Ref } from "react";
import { t } from "@/lib/i18n";
import { sendsMessage, useSendKey } from "@/lib/send-key";

export function LineReply({ words, onWords, pending, onSend, field }: { words: string; onWords: (words: string) => void; pending: boolean; onSend: () => void; field?: Ref<HTMLTextAreaElement> }) {
  const sendKey = useSendKey();
  return <form className="flex flex-col gap-1.5" onSubmit={(event) => { event.preventDefault(); onSend(); }}>
    <textarea ref={field} className="w-full rounded-lg border border-hairline bg-transparent px-2 py-1.5 text-[13px] text-ink" rows={2} maxLength={20_000} value={words}
      onChange={(event) => onWords(event.target.value)} aria-label={t("studio.operation.replyLabel")}
      onKeyDown={(event) => {
        if (!sendsMessage(event.nativeEvent, sendKey)) return;
        event.preventDefault();
        if (!pending && words.trim()) onSend();
      }} placeholder={t("studio.operation.replyLabel")} />
    <div><button type="submit" className="rounded-full border border-hairline px-3 py-1.5 text-[13px] text-ink hover:bg-ink/[0.06] disabled:opacity-50 touch:py-2.5" disabled={pending || !words.trim()}>{t("studio.operation.send")}</button></div>
  </form>;
}
