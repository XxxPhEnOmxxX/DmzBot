// Where the list of links is shown: a bot panel's popup and the team map's dialog (2026-12-13-14, L5a).
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { useModalDialog } from "@/hooks/use-modal-dialog";
import { linksOfBot, useAgentLinks, type AgentLinksState } from "@/lib/agent-links";
import { useViewerEmail, someoneElsesDefaultBot } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { useOrgChanges } from "@/lib/org-events";
import { api } from "@/state/api";
import { useStoreDispatch } from "@/state/store-select";
import type { Bot } from "@/state/store";
import type { LinkLimit, LinkWebAction } from "../../../shared/agent-link-view";
import { AgentLinksList, OutsideEntries, type LinkConversation } from "./AgentLinksList";
import { BotAskers } from "./BotAskers";

/** The links of this bot's panel; none until read, so the row that opens them only appears when there are some. */
export function useBotLinks(bot: Bot, wanted = true): AgentLinksState {
  const viewer = useViewerEmail();
  const ownAgent = Boolean(bot.defaultBot) && !someoneElsesDefaultBot(bot, viewer);
  const all = useAgentLinks(wanted);
  useOrgChanges(() => { if (wanted) void all.refresh(); });
  return { ...all, links: linksOfBot(all.links, bot, ownAgent), outside: all.outside?.filter((entry) => entry.botId === bot.id) };
}

/** Goes to the conversation that answers a link. */
export function useOpenLinkConversation(): (at: LinkConversation) => void {
  const dispatch = useStoreDispatch();
  return ({ botId, threadId }) => {
    dispatch({ type: "select", id: botId });
    dispatch({ type: "switchTask", botId, threadId });
    dispatch({ type: "revealThread", threadId });
  };
}

export function LinksBody({ state, onOpened, empty, noted }: {
  state: AgentLinksState;
  onOpened?: () => void;
  /** What to say when there is none, and whether the page already says what a group link does. */
  empty?: string;
  noted?: boolean;
}) {
  const go = useOpenLinkConversation();
  const [failed, setFailed] = useState(false);
  const act = (linkId: string, action: LinkWebAction, change?: LinkLimit) => {
    setFailed(false);
    void api(`/api/agent-links/${linkId}/${action}`, { method: "POST", ...(change ? { body: JSON.stringify(change) } : {}) })
      .catch(() => setFailed(true)).finally(() => void state.refresh());
  };
  const open = (at: LinkConversation) => { go(at); onOpened?.(); };
  if (state.status === "loading") return <p role="status" className="px-4 py-3 text-[13px] text-ink-secondary">{t("common.checking")}</p>;
  if (state.status === "failed") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13px] text-danger">
        <span className="min-w-0 flex-1">{t("agentLinks.loadFailed")}</span>
        <button type="button" className="ui-button ui-button-sm" onClick={state.reload}>{t("common.tryAgain")}</button>
      </div>
    );
  }
  return (
    <>
      {failed && <p role="alert" className="px-4 py-2 text-[12px] text-danger">{t("agentLinks.actionFailed")}</p>}
      <AgentLinksList links={state.links} onOpen={open} onAct={act} empty={empty} noted={noted} />
      <OutsideEntries entries={state.outside ?? []} />
    </>
  );
}

export function BotLinksPage({ bot }: { bot: Bot }) {
  const state = useBotLinks(bot);
  return (
    <div data-panel-links className="-mx-4 flex flex-col gap-2">
      <p className="px-4 text-[12px] text-ink-secondary">{t("agentLinks.note")}</p>
      <LinksBody state={state} />
      {!bot.defaultBot && state.status === "ready" && <BotAskers botId={bot.id} onAdded={state.refresh} />}
    </div>
  );
}

export function AgentLinksDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const state = useAgentLinks();
  useModalDialog(ref, onClose);
  return createPortal(
    <div className="ui-scrim fixed inset-0 z-[60] flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className="ui-modal flex max-h-full w-full max-w-[640px] flex-col text-ink shadow-2xl outline-none animate-pop-in motion-reduce:animate-none">
        <header className="flex items-start gap-3 px-5 pb-2 pt-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-[17px] font-semibold">{t("agentLinks.title")}</h2>
            <p className="mt-1 text-[12px] text-ink-secondary">{t("agentLinks.note")}</p>
          </div>
          <button type="button" className="ui-icon-button" aria-label={t("common.close")} title={t("common.close")} onClick={onClose}><X size={16} aria-hidden="true" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4"><LinksBody state={state} onOpened={onClose} /></div>
      </div>
    </div>,
    document.body,
  );
}
