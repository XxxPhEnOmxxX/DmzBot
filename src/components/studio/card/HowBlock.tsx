import { useState } from "react";
import { offeredEffortLevels } from "../../../../shared/wire";
import { useAdvancedMode } from "@/lib/interface-mode";
import { t } from "@/lib/i18n";
import { modelName } from "@/lib/simple-model-menu";
import { useServerGrants } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { sameFields, useStoreSelector } from "@/state/store-select";
import { BackupAis } from "../../bot-panel/BackupAis";
import { CheckWorkSetting } from "../../bot-settings/CheckWorkSetting";
import { LightPeerTurnsSetting } from "../../bot-settings/LightPeerTurnsSetting";
import { ImageModelRow, KeepWarmRow } from "../../bot-settings/ModelSection";
import { effortLabel, EffortRow, ModelPicker } from "../../ModelPicker";
import { ThreadModelsLine } from "../../ThreadModelsLine";
import { NodeModal } from "../open/NodeModal";
import { CardBlock, CardRow, CardSetting } from "./CardRow";
import { useCard } from "./card-hold";

export function HowBlock() {
  const { bot, who, save, below } = useCard(), advanced = useAdvancedMode(), grants = useServerGrants("bots.manage"), [backups, setBackups] = useState(false);
  const { instances, warm } = useStoreSelector((state) => ({ instances: state.instances, warm: state.config?.cacheKeepWarm }), sameFields);
  const named = ({ instanceId, model, variant }: Bot["modelSelection"]) => modelName(instances.find((one) => one.instanceId === instanceId), model, variant);
  const { modelSelection: main, newThreadModel, imageModelSelection: image, fallback = [], checkWork, lightPeerTurns } = bot;
  const engine = instances.find(({ instanceId }) => instanceId === main.instanceId), reasons = engine?.capabilities?.modelVariants || offeredEffortLevels(engine, main.model)?.length;
  // Who edits by the workspace and has no access of their own is not offered it there either.
  const lights = bot.yourAccess === "edit" || grants;
  const word = (on: boolean) => t(on ? "botPanel.on" : "botPanel.off"), none = <span className="text-ink-tertiary">{t("studio.card.none")}</span>;
  // A person's own DmzBot has nobody to check it.
  const shared = !bot.defaultBot;
  return <>
    <CardBlock id="how" title={t("studio.card.how")} rows={[
      <CardRow key="model" id="model" label={t("model.section.default")} value={named(main)} proposed>
        {who.edits ? <><ModelPicker bot={bot} contained className="mt-1" />
          <ThreadModelsLine bot={bot} className="mt-1" />
          {newThreadModel && <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{t("model.section.newThreads", { model: named(newThreadModel) })}</p>}</> : undefined}
      </CardRow>,
      who.edits ? reasons && <CardSetting key="effort" id="effort"><EffortRow bot={bot} label={<span className="text-[12px] leading-4 text-ink-secondary">{t("model.simple.reasoning")}</span>} /></CardSetting>
        : main.effort && <CardRow key="effort" id="effort" label={t("model.simple.reasoning")} value={effortLabel(main.effort)} />,
      <CardRow key="fallback" id="fallback" label={t("model.fallback.title")} value={fallback.map(named).join(", ") || none} onEdit={who.edits ? () => setBackups(true) : undefined} />,
      shared && (who.manages ? <CardSetting key="image" id="image"><ImageModelRow bot={bot} /></CardSetting>
        : <CardRow key="image" id="image" label={t("model.imageRoute.title")} value={image ? named(image) : t("model.imageRoute.same")} />),
      shared && (who.manages ? <CardSetting key="check" id="check"><CheckWorkSetting bot={bot} /></CardSetting>
        : <CardRow key="check" id="check" label={t("botSettings.checkWork.title")} value={word(Boolean(checkWork))} />),
      lights && who.edits ? <CardSetting key="light" id="light"><LightPeerTurnsSetting bot={bot} /></CardSetting>
        : <CardRow key="light" id="light" label={t("botSettings.lightPeerTurns.title")} value={word(lightPeerTurns === true)} />,
      advanced && warm && (who.setsUp ? <CardSetting key="cache" id="cache"><KeepWarmRow bot={bot} workspaceOn={warm.enabled} onChange={(cacheKeepWarm) => void save({ cacheKeepWarm }, { at: "cache", said: t("common.saved") })} /></CardSetting>
        : <CardRow key="cache" id="cache" label={t("bot.keepWarm.title")} value={bot.cacheKeepWarm === undefined ? t("bot.keepWarm.follow", { state: t(warm.enabled ? "bot.keepWarm.on" : "bot.keepWarm.off") }) : t(bot.cacheKeepWarm ? "bot.keepWarm.on" : "bot.keepWarm.off")} />),
    ]} />
    {backups && <NodeModal onClose={() => setBackups(false)} steps={[{ title: t("model.fallback.title"), body: <><BackupAis bot={bot} onChange={(next) => void save({ fallback: next }, { at: "fallback", said: t("common.saved"), absent: { fallback: [] } })} />{below("fallback")}</> }]} />}
  </>;
}
