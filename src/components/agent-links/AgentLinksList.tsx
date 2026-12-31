// The links between agents (2026-12-13-14, L5 and L10b). A row offers only what the server says this person may do:
// between people's agents nothing, that is said to one's own agent; on a link that asks a shared bot, who manages it
// pauses, resumes and undoes; between two groups' bots, also accepts, approves, limits and reads what was exchanged.
import { useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DataList } from "@/components/DataList";
import { endName, linkFactsLine, standingWords } from "@/lib/agent-links";
import { t } from "@/lib/i18n";
import type { LinkLimit, LinkView, LinkWebAction, OutsideEntry } from "../../../shared/agent-link-view";
import { ExchangeDialog, FilesDialog, HistoryDialog, LimitDialog } from "./LinkDialogs";

export type LinkConversation = NonNullable<LinkView["conversation"]>;

type Act = (linkId: string, action: LinkWebAction, change?: LinkLimit) => void;
const ACTION = {
  accept: "agentLinks.accept", approve: "agentLinks.approve", limit: "agentLinks.limit",
  pause: "agentLinks.pause", resume: "agentLinks.resume", end: "agentLinks.undo",
} as const;
/** On one of the administration, accepting is taking it over from who lost the permission. */
const actionName = (link: LinkView, action: LinkWebAction) => (link.administration && action === "accept" ? "agentLinks.takeOver" : ACTION[action]);

const DAY = 86_400_000;
const canWords = (can: LinkView["can"]) => can.map((ability) => t(`agentLinks.can.${ability}` as const)).join(", ");

interface Confirming { title: string; body: string; label: string; run: () => void }

/** What a change of one of the administration gives that was not given; null where it only narrows. */
function widening(link: LinkView, { can, rounds, days }: LinkLimit): string | null {
  const more = can?.some((one) => !link.can.includes(one)) === true, higher = rounds !== undefined && rounds > link.rounds;
  const longer = days !== undefined && link.expiresAt !== null && Date.now() + days * DAY > link.expiresAt;
  if (!more && !higher && !longer) return null;
  return [
    t("agentLinks.widen.body", { from: endName(link.from), to: endName(link.to), can: canWords(can ?? link.can) }),
    ...(higher ? [t("agentLinks.widen.rounds", { rounds })] : []),
    ...(longer ? [days === 1 ? t("agentLinks.widen.days.one") : t("agentLinks.widen.days.other", { days })] : []),
  ].join(" ");
}

interface RowsProps {
  label: string;
  links: LinkView[];
  onOpen: (at: LinkConversation) => void;
  onRead: (link: LinkView) => void;
  onFiles: (link: LinkView) => void;
  onHistory: (link: LinkView) => void;
  onAct: Act;
}

function Rows({ label, links, onOpen, onRead, onFiles, onHistory, onAct }: RowsProps) {
  return (
    <DataList label={label} flush rows={links.map((link) => {
      const at = link.conversation, actions = link.actions ?? [];
      return {
        id: link.id,
        title: `${endName(link.from)} → ${endName(link.to)}`,
        meta: linkFactsLine(link),
        ...(link.noReader ? { note: t("agentLinks.noReader", { to: link.to.name }) } : {}),
        badge: <span data-link-standing={link.standing.status} className="ui-chip">{standingWords(link)}</span>,
        stacked: actions.length + (at ? 1 : 0) + (link.exchange ? 1 : 0) + (link.files ? 1 : 0) + (link.history ? 1 : 0) > 2,
        ...(at || actions.length || link.exchange || link.history ? {
          actions: (
            <>
              {at && <button type="button" className="ui-button ui-button-sm" onClick={() => onOpen(at)}>{t("agentLinks.open")}</button>}
              {link.files && <button type="button" className="ui-button ui-button-sm" onClick={() => onFiles(link)}>{t("agentLinks.files")}</button>}
              {link.exchange && <button type="button" className="ui-button ui-button-sm" onClick={() => onRead(link)}>{t("agentLinks.exchange")}</button>}
              {link.history && <button type="button" className="ui-button ui-button-sm" onClick={() => onHistory(link)}>{t("agentLinks.history")}</button>}
              {/* One button for pause and resume, so the keyboard stays on it when one turns into the other. */}
              {actions.map((action) => (
                <button key={action === "resume" ? "pause" : action} type="button" className="ui-button ui-button-sm" onClick={() => onAct(link.id, action)}>{t(actionName(link, action))}</button>
              ))}
            </>
          ),
        } : {}),
      };
    })} />
  );
}

/** A link between two groups' bots, as the web names its ends. */
const betweenGroups = ({ from, to }: LinkView) => from.kind === "group" && from.scope !== "people" && to.kind === "group" && to.scope !== "people";

export function AgentLinksList({ links, onOpen, onAct, empty, noted }: {
  links: readonly LinkView[];
  onOpen: (at: LinkConversation) => void;
  onAct: Act;
  empty?: string;
  noted?: boolean;
}) {
  const [ending, setEnding] = useState<LinkView | null>(null);
  const [limiting, setLimiting] = useState<LinkView | null>(null);
  const [reading, setReading] = useState<LinkView | null>(null);
  const [filing, setFiling] = useState<LinkView | null>(null);
  const [following, setFollowing] = useState<LinkView | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  if (links.length === 0) return <p data-links-empty className="px-4 py-3 text-[13px] text-ink-secondary">{empty ?? t("agentLinks.empty")}</p>;
  // Undoing cannot be taken back, so it asks first; limiting asks for the new numbers.
  const act: Act = (linkId, action) => {
    const link = links.find((one) => one.id === linkId) ?? null;
    if (action === "end") setEnding(link);
    else if (action === "limit") setLimiting(link);
    else if (link?.administration && (action === "accept" || action === "resume")) {
      const actions = link.actions ?? [], words = { from: endName(link.from), to: endName(link.to), can: canWords(link.can) };
      // Taking over lifts nobody's pause by hand, which the row's "resume" tells apart.
      const paused = actions.includes("resume"), reader = link.nextReader && (link.nextReader.name ?? t("agentLinks.takeOver.responsible", { to: link.to.name }));
      setConfirming(action === "accept"
        // Where somebody else starts reading with the yes, the confirmation says who.
        ? { title: t("agentLinks.takeOver.title"), body: reader ? t(paused ? "agentLinks.takeOver.bodyPausedReader" : "agentLinks.takeOver.bodyReader", { ...words, reader }) : t(paused ? "agentLinks.takeOver.bodyPaused" : "agentLinks.takeOver.body", words), label: t("agentLinks.takeOver"), run: () => onAct(linkId, action) }
        : { title: t("agentLinks.resume.title"), body: t(actions.includes("accept") ? "agentLinks.resume.bodyAwaitingTakeOver" : link.noReader ? "agentLinks.resume.bodyNoReader" : "agentLinks.resume.body", words), label: t("agentLinks.resume"), run: () => onAct(linkId, action) });
    } else onAct(linkId, action);
  };
  const rows = { onOpen, onRead: setReading, onFiles: setFiling, onHistory: setFollowing, onAct: act };
  const mine = links.filter((link) => link.side === "mine"), others = links.filter((link) => link.side === "network");
  return (
    <div className="flex flex-col gap-4">
      {others.length === 0 ? <Rows label={t("agentLinks.title")} links={mine} {...rows} /> : (
        ([["agentLinks.yours", mine], ["agentLinks.others", others]] as const).map(([label, shown]) => shown.length > 0 && (
          <section key={label}>
            <h3 className="px-4 pb-1 text-[12px] text-ink-tertiary">{t(label)}</h3>
            <Rows label={t(label)} links={shown} {...rows} />
          </section>
        ))
      )}
      {!noted && links.some(betweenGroups) && <p data-links-group-note className="px-4 text-[12px] text-ink-secondary">{`${t("agentLinks.groupReaders")} ${t("agentLinks.groupNeedsPerson")}`}</p>}
      {limiting && <LimitDialog link={limiting} onClose={() => setLimiting(null)} onSave={(change) => {
        const link = limiting, gains = link.administration ? widening(link, change) : null, run = () => onAct(link.id, "limit", change);
        setLimiting(null);
        if (gains === null) run();
        else setConfirming({ title: t("agentLinks.widen.title"), body: gains, label: t("agentLinks.widen"), run });
      }} />}
      {filing && <FilesDialog link={filing} onClose={() => setFiling(null)} onDrop={(dropFile) => { setFiling(null); onAct(filing.id, "limit", { dropFile }); }} />}
      {reading && <ExchangeDialog link={reading} onClose={() => setReading(null)} />}
      {following && <HistoryDialog link={following} onClose={() => setFollowing(null)} />}
      <ConfirmDialog open={confirming !== null} layer="z-[70]" tone="neutral" title={confirming?.title ?? ""} body={confirming?.body ?? ""} confirmLabel={confirming?.label ?? ""}
        onCancel={() => setConfirming(null)} onConfirm={() => { const asked = confirming; setConfirming(null); asked?.run(); }} />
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

