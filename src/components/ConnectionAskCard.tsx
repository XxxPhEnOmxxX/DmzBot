// What a bot asked to have connected (2026-12-27-89). The row names the bot and the item alone: everything else is what
// the server tells this reader now, and the yes or no is theirs, from their own session.
import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api, ApiError, type Message } from "@/state/store";
import type { ConnectionAskView } from "../../shared/connection-ask";

/** Where nobody waits any more. */
const DONE: Record<Exclude<ConnectionAskView["state"], "open">, LocaleKey> = { connected: "connectionAsk.connected", refused: "connectionAsk.refused", closed: "connectionAsk.closed" };

export function ConnectionAskCard({ message }: { message: Message }) {
  const { botId, item } = message.connectionAsk!;
  const path = `/api/bots/${botId}/connection-requests/${encodeURIComponent(item)}`;
  const [view, setView] = useState<ConnectionAskView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let current = true;
    void api<ConnectionAskView>(path).then((next) => { if (current) setView(next); }).catch(() => {});
    return () => { current = false; };
  }, [path]);

  async function answer(body: { answer: "connect"; mark?: string } | { answer: "later" }): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      setView(await api<ConnectionAskView>(path, { method: "POST", body: JSON.stringify(body) }));
    } catch (failure) {
      const refused = failure instanceof ApiError ? failure.body : undefined;
      // What was shown changed: the server says what there is to answer now.
      if (refused?.view) setView(refused.view as ConnectionAskView);
      // The card's own refusals carry a sentence already in the reader's language.
      setError(failure instanceof ApiError && typeof refused?.code === "string" ? failure.message : t("connectionAsk.failed"));
    } finally {
      setBusy(false);
    }
  }

  if (!view) return <p dir="auto" className="max-w-[600px] text-[15px] leading-relaxed text-ink">{message.text}</p>;
  return (
    <section aria-label={view.title} className="w-full max-w-[600px] space-y-1.5 rounded-2xl border border-hairline/45 bg-card px-3.5 py-3 shadow-sm">
      <h3 dir="auto" className="text-[14px] font-semibold text-ink">{view.title}</h3>
      {view.lines.map((line, at) => (
        <p key={at} dir="auto" data-line={line.kind} className={cn("break-words text-[13px]", line.kind === "outside" ? "text-danger" : "text-ink-secondary")}>{line.text}</p>
      ))}
      {view.state !== "open" && <p role="status" className="text-[13px] font-medium text-ink">{t(DONE[view.state])}</p>}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      {view.state === "open" && view.may && (
        <div className="flex flex-wrap gap-1.5 pt-1.5">
          <button type="button" disabled={busy} onClick={() => { void answer({ answer: "connect", mark: view.mark }); }} className="ui-button ui-button-primary ui-button-sm">{t("connectionAsk.connect")}</button>
          <button type="button" disabled={busy} onClick={() => { void answer({ answer: "later" }); }} className="ui-button ui-button-sm">{t("connectionAsk.later")}</button>
        </div>
      )}
    </section>
  );
}
