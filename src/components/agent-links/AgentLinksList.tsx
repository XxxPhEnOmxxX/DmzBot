// The links between agents (2026-12-13-14, L5). A row offers only what the server says this person may do: between
// people's agents nothing, that is said to one's own agent; on a link that asks a shared bot, who manages it pauses,
// resumes and undoes.
import { useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DataList } from "@/components/DataList";
import { endName, linkFactsLine, standingWords } from "@/lib/agent-links";
import { t } from "@/lib/i18n";
import type { LinkView, LinkWebAction, OutsideEntry } from "../../../shared/agent-link-view";

export type LinkConversation = NonNullable<LinkView["conversation"]>;

type Act = (linkId: string, action: LinkWebAction) => void;
const ACTION = { pause: "agentLinks.pause", resume: "agentLinks.resume", end: "agentLinks.undo" } as const;

function Rows({ label, links, onOpen, onAct }: { label: string; links: LinkView[]; onOpen: (at: LinkConversation) => void; onAct: Act }) {
  return (
    <DataList label={label} flush rows={links.map((link) => {
      const at = link.conversation, actions = link.actions ?? [];
      return {
        id: link.id,
        title: `${endName(link.from)} → ${endName(link.to)}`,
        meta: linkFactsLine(link),
        badge: <span data-link-standing={link.standing.status} className="ui-chip">{standingWords(link)}</span>,
        ...(at || actions.length ? {
          actions: (
            <>
              {at && <button type="button" className="ui-button ui-button-sm" onClick={() => onOpen(at)}>{t("agentLinks.open")}</button>}
              {actions.map((action) => (
                <button key={action} type="button" className="ui-button ui-button-sm" onClick={() => onAct(link.id, action)}>{t(ACTION[action])}</button>
              ))}
            </>
          ),
        } : {}),
      };
    })} />
  );
}

export function AgentLinksList({ links, onOpen, onAct }: { links: readonly LinkView[]; onOpen: (at: LinkConversation) => void; onAct: Act }) {
  const [ending, setEnding] = useState<LinkView | null>(null);
  if (links.length === 0) return <p data-links-empty className="px-4 py-3 text-[13px] text-ink-secondary">{t("agentLinks.empty")}</p>;
  // Undoing cannot be taken back, so it alone asks first.
  const act: Act = (linkId, action) => (action === "end" ? setEnding(links.find((link) => link.id === linkId) ?? null) : onAct(linkId, action));
  const mine = links.filter((link) => link.side === "mine"), others = links.filter((link) => link.side === "network");
  return (
    <div className="flex flex-col gap-4">
      {others.length === 0 ? <Rows label={t("agentLinks.title")} links={mine} onOpen={onOpen} onAct={act} /> : (
        ([["agentLinks.yours", mine], ["agentLinks.others", others]] as const).map(([label, shown]) => shown.length > 0 && (
          <section key={label}>
            <h3 className="px-4 pb-1 text-[12px] text-ink-tertiary">{t(label)}</h3>
            <Rows label={t(label)} links={shown} onOpen={onOpen} onAct={act} />
          </section>
        ))
      )}
      <ConfirmDialog open={ending !== null} layer="z-[70]" title={t("agentLinks.undoTitle")}
        body={ending ? t("agentLinks.undoBody", { from: endName(ending.from), to: endName(ending.to) }) : ""}
        confirmLabel={t("agentLinks.undoConfirm")} onCancel={() => setEnding(null)}
        onConfirm={() => { const link = ending; setEnding(null); if (link) onAct(link.id, "end"); }} />
    </div>
  );
}

/** What enters from outside (Q866): only shown, with nothing to press. */
export function OutsideEntries({ entries }: { entries: readonly OutsideEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h3 className="px-4 pb-1 text-[12px] text-ink-tertiary">{t("agentLinks.outside")}</h3>
      <p className="px-4 pb-1 text-[12px] text-ink-secondary">{t("agentLinks.outsideNote")}</p>
      <DataList label={t("agentLinks.outside")} flush rows={entries.map((entry, index) => ({
        id: `${entry.kind}:${entry.botId}:${index}`,
        title: `${entry.kind === "api" ? t("agentLinks.outsideApi") : entry.name} → ${entry.bot}`,
        meta: entry.kind === "api" ? undefined : entry.responsible ? t("externalAgents.responsibleIs", { name: entry.responsible }) : t("externalAgents.nobody"),
        ...(entry.stopped ? { badge: <span className="ui-chip">{t("agentLinks.outsideStopped")}</span> } : {}),
      }))} />
    </section>
  );
}

