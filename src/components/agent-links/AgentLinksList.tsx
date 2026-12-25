// The links between agents, to read (2026-12-13-14, L5a). No action changes one: that is said to one's own agent.
import { DataList } from "@/components/DataList";
import { endName, linkFactsLine, standingWords } from "@/lib/agent-links";
import { t } from "@/lib/i18n";
import type { LinkView } from "../../../shared/agent-link-view";

export type LinkConversation = NonNullable<LinkView["conversation"]>;

function Rows({ label, links, onOpen }: { label: string; links: LinkView[]; onOpen: (at: LinkConversation) => void }) {
  return (
    <DataList label={label} flush rows={links.map((link) => {
      const at = link.conversation;
      return {
        id: link.id,
        title: `${endName(link.from)} → ${endName(link.to)}`,
        meta: linkFactsLine(link),
        badge: <span data-link-standing={link.standing.status} className="ui-chip">{standingWords(link)}</span>,
        ...(at ? { actions: <button type="button" className="ui-button ui-button-sm" onClick={() => onOpen(at)}>{t("agentLinks.open")}</button> } : {}),
      };
    })} />
  );
}

export function AgentLinksList({ links, onOpen }: { links: readonly LinkView[]; onOpen: (at: LinkConversation) => void }) {
  if (links.length === 0) return <p data-links-empty className="px-4 py-3 text-[13px] text-ink-secondary">{t("agentLinks.empty")}</p>;
  const mine = links.filter((link) => link.side === "mine"), others = links.filter((link) => link.side === "network");
  if (others.length === 0) return <Rows label={t("agentLinks.title")} links={mine} onOpen={onOpen} />;
  return (
    <div className="flex flex-col gap-4">
      {([["agentLinks.yours", mine], ["agentLinks.others", others]] as const).map(([label, shown]) => shown.length > 0 && (
        <section key={label}>
          <h3 className="px-4 pb-1 text-[12px] text-ink-tertiary">{t(label)}</h3>
          <Rows label={t(label)} links={shown} onOpen={onOpen} />
        </section>
      ))}
    </div>
  );
}
