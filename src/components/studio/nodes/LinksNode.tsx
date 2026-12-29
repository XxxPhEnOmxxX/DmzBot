import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { linkFactsLine, standingWords } from "@/lib/agent-links";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { Bot } from "@/state/store";
import type { LinkLimit, LinkView, LinkWebAction } from "../../../../shared/agent-link-view";
import { useBotLinks, useOpenLinkConversation } from "../../agent-links/AgentLinks";
import { BotAskers } from "../../agent-links/BotAskers";
import { LoadFailed, Loading } from "../../LoadFailed";
import { useCardWho } from "../card/card-hold";
import { FieldNotice } from "../open/FieldNotice";
import { InlinePreview } from "../open/InlinePreview";
import { NodeModal } from "../open/NodeModal";
import { NodeRow } from "../open/NodeRow";
import { useNodeBot, type NodeBody } from "./body";
import { LinkModal, linkName } from "./LinkModal";

/** What lets the link be used, which is shown before it holds. */
const GIVES = {
  resume: { ask: "studio.links.resumeAsk", done: "studio.links.resumed" },
  accept: { ask: "studio.links.acceptAsk", done: "studio.links.accepted" },
  approve: { ask: "studio.links.approveAsk", done: "studio.links.approved" },
} as const;
type Gives = keyof typeof GIVES;
interface Said { key: number; id: string; text: string; failed?: boolean; undo?: () => void }

/** Who may ask a bot and whom it may ask, and what else comes in to it. */
export function LinksNode(props: NodeBody) {
  const bot = useNodeBot(props.bot);
  return bot ? <Links key={bot.id} {...props} own={bot} /> : <p className="p-3 text-[13px] text-ink-secondary">{t("studio.field.gone")}</p>;
}

function Links({ hold, own: bot }: NodeBody & { own: Bot }) {
  const { links, outside = [], status, reload, refresh } = useBotLinks(bot), { manages } = useCardWho(bot), converse = useOpenLinkConversation();
  const [asked, setAsked] = useState<{ id: string; action: Gives } | null>(null), [said, setSaid] = useState<Said | null>(null), [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null), [adding, setAdding] = useState(false), [tries, setTries] = useState(0);
  const running = useRef(false), keys = useRef(0), asking = asked !== null;
  useEffect(() => (asking ? hold() : undefined), [asking, hold]);

  /** Whether it was done. One at a time: a second press is not a second change. */
  const act = async (id: string, action: LinkWebAction, change?: LinkLimit): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(id); setSaid(null);
    try {
      await api(`/api/agent-links/${encodeURIComponent(id)}/${action}`, { method: "POST", ...(change && { body: JSON.stringify(change) }) });
      return true;
    } catch {
      return false;
    } finally {
      await refresh();
      running.current = false;
      setBusy(null);
    }
  };
  const tell = (link: LinkView, done: boolean, text: string, undo?: () => void) => setSaid({ key: ++keys.current, id: link.id, ...(done ? { text, undo } : { text: t("agentLinks.actionFailed"), failed: true }) });
  const give = async (link: LinkView, action: Gives) => {
    const done = await act(link.id, action);
    setAsked(null);
    tell(link, done, t(GIVES[action].done, { name: linkName(link) }));
  };
  const pause = async (link: LinkView) => tell(link, await act(link.id, "pause"), t("studio.links.paused", { name: linkName(link) }), () => void give(link, "resume"));

  const rowOf = (link: LinkView) => {
    const { id, actions = [] } = link, name = linkName(link), pauses = actions.includes("pause"), ask = asked?.id === id ? asked.action : null, told = said?.id === id ? said : null;
    return <NodeRow key={id} data-studio-row={id} name={name} out={link.standing.status !== "active"} note={<>{standingWords(link)} · {linkFactsLine(link)}</>} onOpen={() => setOpen(id)}
      toggle={pauses || actions.includes("resume") ? { on: pauses, busy: busy === id, label: t("studio.links.switch", { name }), onClick: () => { setSaid(null); if (pauses) void pause(link); else setAsked({ id, action: "resume" }); } } : undefined}
      menu={(["accept", "approve"] as const).filter((one) => actions.includes(one)).map((one) => <button key={one} type="button" className="ui-button ui-button-sm" onClick={() => { setSaid(null); setAsked({ id, action: one }); }}>{t(`agentLinks.${one}`)}</button>)}
      below={ask ? <InlinePreview title={t(GIVES[ask].ask, { name })} preview={{ mark: "", confirm: true, lines: [linkFactsLine(link)], shown: [], gains: [], losses: [], hidden: false, undoable: true }} sending={busy === id} onApply={() => void give(link, ask)} onCancel={() => setAsked(null)} />
        : told && <FieldNotice key={told.key} text={told.text} failed={told.failed} onUndo={told.undo} onDone={() => setSaid(null)} />} />;
  };

  const shown = links.find(({ id }) => id === open), at = shown?.conversation;
  return <>
    {status === "failed" && <LoadFailed text={t("agentLinks.loadFailed")} onRetry={reload} className="border-b border-hairline p-3" />}
    {status === "loading" && <Loading className="p-3" />}
    <ul className="divide-y divide-hairline">{links.map(rowOf)}</ul>
    {!links.length && (status === "ready" || status === "off") && <p className="p-3 text-[13px] text-ink-secondary">{t("studio.links.none")}</p>}
    {outside.length > 0 && <section data-studio-outside="" className="border-t border-hairline">
      <h3 className="px-3 pt-3 text-[12px] font-semibold leading-4 text-ink-secondary">{t("agentLinks.outside")}</h3>
      <p className="px-3 pt-1 text-[12px] leading-4 text-ink-secondary">{t("agentLinks.outsideNote")}</p>
      <ul className="divide-y divide-hairline">{outside.map((entry, index) => <NodeRow key={index} name={(entry.kind === "api" ? undefined : entry.name) ?? t("agentLinks.outsideApi")} out={entry.stopped}
        note={[...(entry.kind === "api" ? [] : [entry.responsible ? t("externalAgents.responsibleIs", { name: entry.responsible }) : t("externalAgents.nobody")]), ...(entry.stopped ? [t("agentLinks.outsideStopped")] : [])].join(" · ")} />)}</ul>
    </section>}
    {manages && !bot.defaultBot && status === "ready" && <div className="border-t border-hairline p-3">
      <h3 className="mb-2 text-[12px] font-semibold leading-4 text-ink-secondary">{t("agentLinks.askers")}</h3>
      <button type="button" className="ui-button ui-button-sm" onClick={() => setAdding(true)}><Plus size={14} aria-hidden />{t("studio.links.add")}</button>
    </div>}
    {shown && <LinkModal key={shown.id} link={shown} act={(action, change) => act(shown.id, action, change)} onConversation={at && (() => { setOpen(null); converse(at); })} onClose={() => setOpen(null)} />}
    {adding && <NodeModal onClose={() => setAdding(false)} steps={[{ title: t("agentLinks.askers"), body: <div className="-mx-4"><BotAskers key={tries} botId={bot.id} titled={false} onAdded={async () => { await refresh(); setAdding(false); }}
      waiting={<Loading className="px-4 py-3" />} missing={<LoadFailed text={t("studio.links.askersFailed")} onRetry={() => setTries((now) => now + 1)} className="px-4 py-3" />} /></div> }]} />}
  </>;
}
