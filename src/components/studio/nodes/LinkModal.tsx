import { useState } from "react";
import { endName, linkFactsLine, standingWords } from "@/lib/agent-links";
import { t } from "@/lib/i18n";
import type { LinkLimit, LinkView, LinkWebAction } from "../../../../shared/agent-link-view";
import { ExchangeList, FilesList, HistoryList, LimitForm } from "../../agent-links/LinkDialogs";
import { NodeModal, type ModalStep } from "../open/NodeModal";

export const linkName = (link: LinkView): string => `${endName(link.from)} → ${endName(link.to)}`;
type Step = "limit" | "files" | "exchange" | "history" | "end";

/** All of one link, in one window: what it lets, and each thing to read or to change as a step. It offers only what the
 * server sent with the link. `act` says whether it was done. */
export function LinkModal({ link, act, onConversation, onClose }: { link: LinkView; act: (action: LinkWebAction, change?: LinkLimit) => Promise<boolean>; onConversation?: () => void; onClose: () => void }) {
  const [step, setStep] = useState<Step | null>(null), [sending, setSending] = useState(false), [failed, setFailed] = useState(false);
  const go = (to: Step | null) => { setFailed(false); setStep(to); };
  const send = async (action: LinkWebAction, change?: LinkLimit) => {
    if (sending) return;
    setSending(true); setFailed(false);
    const done = await act(action, change);
    setSending(false);
    if (done) setStep(null); else setFailed(true);
  };
  const may = (action: LinkWebAction) => link.actions?.includes(action) ?? false;
  const said = failed && <p role="alert" className="mb-3 text-[13px] leading-[18px] text-danger">{t("agentLinks.actionFailed")}</p>;
  const note = (text: string) => <p className="mb-3 text-[13px] leading-[18px] text-ink-secondary">{text}</p>;
  const button = (to: Step, label: string) => <button key={to} type="button" className="ui-button" onClick={() => go(to)}>{label}</button>;
  const steps: Record<Step, () => ModalStep> = {
    limit: () => ({ title: t("agentLinks.limit"), body: <>{said}<LimitForm link={link} onClose={() => go(null)} onSave={(change) => void send("limit", change)} /></> }),
    files: () => ({ title: t("agentLinks.files"), body: <>{said}{note(t("agentLinks.filesNote"))}<FilesList link={link} onDrop={(dropFile) => void send("limit", { dropFile })} /></> }),
    exchange: () => ({ title: t("agentLinks.exchange"), body: <>{note(t("agentLinks.groupReaders"))}<ExchangeList link={link} /></> }),
    history: () => ({ title: t("agentLinks.history"), body: <>{note(t("agentLinks.historyNote"))}<HistoryList link={link} /></> }),
    end: () => ({
      title: t("agentLinks.undoTitle"), body: <>{said}<p>{t("agentLinks.undoBody", { from: endName(link.from), to: endName(link.to) })}</p></>,
      foot: <button type="button" className="ui-button ui-button-primary" disabled={sending} onClick={() => void send("end")}>{t("agentLinks.undoConfirm")}</button>,
    }),
  };
  const whole: ModalStep = {
    title: linkName(link),
    body: <>
      <p className="font-medium">{standingWords(link)}</p>
      <p className="mt-1 break-words text-[13px] leading-[18px] text-ink-secondary">{linkFactsLine(link)}</p>
      <div className="mt-4 flex flex-wrap gap-2 empty:hidden">
        {onConversation && <button type="button" className="ui-button" onClick={onConversation}>{t("agentLinks.open")}</button>}
        {link.files && button("files", t("agentLinks.files"))}
        {link.exchange && button("exchange", t("agentLinks.exchange"))}
        {link.history && button("history", t("agentLinks.history"))}
        {may("limit") && button("limit", t("agentLinks.limit"))}
      </div>
    </>,
    ...(may("end") && { foot: button("end", t("agentLinks.undo")) }),
  };
  return <NodeModal steps={step ? [whole, steps[step]()] : [whole]} onBack={() => go(null)} onClose={onClose} />;
}
