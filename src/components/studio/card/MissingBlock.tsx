import type { ReactNode } from "react";
import { ChevronRight, Sparkles } from "lucide-react";
import type { BotOverview, SetupStep } from "@/lib/bot-overview-types";
import { t } from "@/lib/i18n";
import type { Family } from "@/lib/studio/config/open-nodes";
import { useShowThreads } from "@/lib/thread-preferences";
import { openBotRow } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { CardBlock } from "./CardRow";
import { useCard } from "./card-hold";
import { ConnectionRequestRows, useHasRequests } from "./connections";

/** Where each step that is missing is done: a node, or a field of the card. */
const NODE: Partial<Record<SetupStep["id"], Family>> = { folder: "folders", apps: "tools", schedule: "routines" };

export function MissingBlock({ waiting, overview, onField }: { waiting: boolean; overview: BotOverview | null; onField: (field: "description" | "instructions") => void }) {
  const { bot, node, config, who } = useCard(), dispatch = useStoreDispatch(), threads = useShowThreads();
  const requests = useHasRequests();
  const coordinates = useStoreSelector((state) => state.instances.find(({ instanceId }) => instanceId === bot.modelSelection.instanceId)?.capabilities?.agentsMcp === true);
  const missing = overview?.setup?.filter(({ done }) => !done) ?? [];
  const go = ({ id }: SetupStep) => {
    const family = NODE[id];
    if (family) config.nodes.open(node, family); else onField(id === "soul" ? "instructions" : "description");
  };
  return <CardBlock id="missing" title={t("studio.card.missing")} rows={[
    requests && <ConnectionRequestRows key="requests" />,
    waiting && who.talks && <ul key="waiting" data-card-row="waiting" className="px-1.5 py-1"><Step onClick={() => openBotRow(dispatch, bot, threads, false)}>{t("studio.card.waiting")}</Step></ul>,
    missing.length > 0 && <div key="missing" data-card-row="missing" className="px-1.5 py-1">
      <ul>{missing.map((step) => <Step key={step.id} onClick={() => go(step)}>{t(`botOverview.setup.${step.id}`)}</Step>)}</ul>
    </div>,
    // The bot asks and sets itself up: only while something is missing, for who can hear what is.
    missing.length > 0 && coordinates && !bot.busy && who.talks && <div key="setup" data-card-row="setup" className="px-3 py-1.5">
      <button type="button" onClick={() => dispatch({ type: "send", botId: bot.id, text: "/setup", threadId: bot.threadId })} className="ui-button ui-button-sm gap-1.5"><Sparkles size={14} aria-hidden />{t("botSetup.withBot")}</button>
    </div>,
  ]} />;
}

function Step({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <li><button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-start text-[13px] leading-[18px] hover:bg-ink/[0.06] touch:py-2.5">
    <span className="min-w-0 flex-1">{children}</span><ChevronRight size={14} aria-hidden className="shrink-0 text-ink-secondary rtl:-scale-x-100" />
  </button></li>;
}
