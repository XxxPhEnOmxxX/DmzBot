import { useState } from "react";
import { BOT_PROFILE_LIMITS } from "../../../../shared/bot-profile";
import { useAdvancedMode } from "@/lib/interface-mode";
import { t } from "@/lib/i18n";
import { PackageProvenance } from "../../bot-settings/PackageProvenance";
import { PromptPreview } from "../../bot-settings/PromptPreview";
import { useBotOverview } from "../../bot-settings/useBotOverview";
import { Select } from "../../Select";
import { NodeModal } from "../open/NodeModal";
import { CardBlock, CardRow, TextRow } from "./CardRow";
import { InstructionsModal } from "./InstructionsModal";
import { useCard } from "./card-hold";

export function WhoBlock({ instructions, onInstructions }: { instructions: boolean; onInstructions: (open: boolean) => void }) {
  const { bot, who, save } = useCard(), advanced = useAdvancedMode(), [prompt, setPrompt] = useState(false);
  const style = bot.replyStyle ?? "default", named = { default: t("botSettings.replyStyle.default"), conversational: t("botSettings.replyStyle.conversational") };
  const none = <span className="text-ink-tertiary">{t("studio.card.none")}</span>;
  return <>
    <CardBlock id="who" title={t("studio.card.who")} rows={[
      <TextRow key="description" id="description" label={t("studio.card.description")} value={bot.description} limit={BOT_PROFILE_LIMITS.description} long />,
      who.edits && <CardRow key="instructions" id="instructions" label={t("studio.card.instructions")} value={bot.soul?.trim() || none} mark={who.setsUp && bot.soulDrift ? t("studio.card.instructions.outside") : undefined} proposed onEdit={() => onInstructions(true)} />,
      <CardRow key="style" id="style" label={t("botSettings.replyStyle.title")} value={named[style]}>
        {who.edits ? <Select size="sm" className="mt-1 max-w-full" aria-label={t("botSettings.replyStyle.title")} title={t(`botSettings.replyStyle.${style}Hint`)} value={style}
          onChange={({ target }) => void save({ replyStyle: target.value as typeof style }, { at: "style", said: t("common.saved"), absent: { replyStyle: "default" } })}>
          <option value="default">{named.default}</option><option value="conversational">{named.conversational}</option>
        </Select> : undefined}
      </CardRow>,
      bot.installedPackage && <div key="package" data-card-row="package" className="px-3 py-1"><PackageProvenance bot={bot} /></div>,
      advanced && who.setsUp && <CardRow key="prompt" id="prompt" label={t("studio.card.prompt")} value={t("studio.card.prompt.hint")} onRead={() => setPrompt(true)} />,
    ]} />
    {instructions && who.edits && <InstructionsModal onClose={() => onInstructions(false)} />}
    {prompt && <PromptModal onClose={() => setPrompt(false)} />}
  </>;
}

function PromptModal({ onClose }: { onClose: () => void }) {
  const { prompt, promptError } = useBotOverview(useCard().bot, { overview: false, prompt: true });
  return <NodeModal onClose={onClose} steps={[{ title: t("studio.card.prompt"), body: <PromptPreview data={prompt} error={promptError} open /> }]} />;
}
