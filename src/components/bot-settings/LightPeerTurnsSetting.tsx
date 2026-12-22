import { t } from "@/lib/i18n";
import { modelName } from "@/lib/simple-model-menu";
import { useServerGrants } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { Switch } from "../SettingsPrimitives";

/** Whether the consults and notices this bot receives run on its account's light model (ADR 0018). */
export function LightPeerTurnsSetting({ bot }: { bot: Bot }) {
  const dispatch = useStoreDispatch();
  const instance = useStoreSelector((state) => state.instances.find((candidate) => candidate.instanceId === bot.modelSelection.instanceId));
  const managesBots = useServerGrants("bots.manage");
  if (!managesBots && bot.yourAccess !== "edit") return null;
  const on = bot.lightPeerTurns === true;
  const lightModel = instance?.lightModel;
  return (
    <div className="rounded-xl bg-card p-4" data-light-peer-turns>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[15px] font-medium text-ink">{t("botSettings.lightPeerTurns.title")}</div>
          <div className="mt-0.5 text-[13px] text-ink-secondary">
            {lightModel ? t("botSettings.lightPeerTurns.help", { model: modelName(instance, lightModel) }) : t("botSettings.lightPeerTurns.noModel")}
          </div>
        </div>
        <Switch checked={on} disabled={!lightModel && !on} aria-label={t("botSettings.lightPeerTurns.title")}
          onClick={() => dispatch({ type: "updateBot", botId: bot.id, patch: { lightPeerTurns: !on } })} />
      </div>
    </div>
  );
}
