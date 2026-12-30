import { useState } from "react";
import type { StudioView } from "../../../../shared/studio";
import { heldOf, useBotState } from "@/lib/studio/bot-state";
import type { Bot } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { useBotOverview } from "../../bot-settings/useBotOverview";
import { TryAsking } from "../../bot-panel/TryAsking";
import type { StudioConfig } from "../open/studio-config";
import { AloneBlock } from "./AloneBlock";
import { CardHolder, useCard, useCardDraft } from "./card-hold";
import { CardTop } from "./CardTop";
import { ConnectionNotice, ConnectionsHolder } from "./connections";
import { DoneBlock } from "./DoneBlock";
import { FamiliesLine } from "./FamiliesLine";
import { HowBlock } from "./HowBlock";
import { MissingBlock } from "./MissingBlock";
import { OutsideBlock } from "./OutsideBlock";
import { VoiceBlock } from "./VoiceBlock";
import { WhereBlock } from "./WhereBlock";
import { WhoBlock } from "./WhoBlock";
import { WhoUsesBlock } from "./WhoUsesBlock";

/** Everything about one bot, on one page. What a person may not see of it is not drawn, and not asked for either. */
export function BotCard({ node, view, config, hold }: { node: string; view: StudioView; config: StudioConfig; /** Keeps the reading still meanwhile. */ hold: () => () => void }) {
  const id = node.slice("bot:".length), bot = useStoreSelector((state) => state.bots.find((one) => one.id === id));
  return bot ? <CardHolder key={id} bot={bot} node={node} config={config}><ConnectionsHolder bot={bot} hold={hold}><Blocks bot={bot} view={view} hold={hold} /></ConnectionsHolder></CardHolder> : null;
}

function Blocks({ bot, view, hold }: { bot: Bot; view: StudioView; hold: () => () => void }) {
  const { node, who } = useCard(), { overview } = useBotOverview(bot, { overview: who.setsUp, prompt: false });
  const [instructions, setInstructions] = useState(false), description = useCardDraft("description");
  const { state } = useBotState(bot, heldOf(view.nodes.find((one) => one.id === node)?.state));
  return <div data-bot-card={bot.id}>
    <CardTop state={state} />
    <ConnectionNotice />
    <TryAsking bot={bot} />
    <FamiliesLine view={view} />
    <MissingBlock waiting={state === "needs-you"} overview={overview} onField={(field) => { if (field === "instructions") setInstructions(true); else description.type(description.draft?.text ?? bot.description, bot.description); }} />
    <WhoBlock instructions={instructions} onInstructions={setInstructions} />
    <HowBlock />
    <WhereBlock />
    <AloneBlock overview={overview} />
    <VoiceBlock />
    <WhoUsesBlock view={view} hold={hold} />
    <OutsideBlock />
    <DoneBlock overview={overview} />
  </div>;
}
