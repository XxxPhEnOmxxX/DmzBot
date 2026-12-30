import { useState } from "react";
import { askComputerPanelView } from "@/lib/computer-panel-focus";
import type { ComputerPanelView } from "@/lib/computer-panel-view";
import { useAdvancedMode } from "@/lib/interface-mode";
import { t } from "@/lib/i18n";
import { useCan, useServerGrants } from "@/lib/use-permission";
import { useStoreDispatch } from "@/state/store-select";
import { BrowserLogins } from "../../bot-panel/browser-logins";
import { usePlaceChoices, WhereChoice } from "../../bot-panel/ComputerTab";
import { AccessSection, CloudPreference, cloudPreferenceShown } from "../../bot-settings/AccessSection";
import { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { NodeModal } from "../open/NodeModal";
import { CardBlock, CardRow, CardSetting } from "./CardRow";
import { useCard } from "./card-hold";

/** `withheld`: the Folders node is closed to this person, so the card says the folder their copy of the bot carries. */
export function WhereBlock({ withheld }: { withheld: boolean }) {
  const { bot, who, below } = useCard(), derived = useBotSettingsDerived(bot), { options, current, usingNow } = usePlaceChoices(bot), dispatch = useStoreDispatch();
  const [opened, setOpened] = useState<"server" | "logins" | null>(null), advanced = useAdvancedMode(), trusted = useServerGrants("bots.trust"), logins = useCan("connectors.manage") === true;
  const places = who.manages && trusted, close = () => setOpened(null);
  const watch = (view: ComputerPanelView) => { close(); askComputerPanelView(bot.id, view); dispatch({ type: "toggleComputer", open: true, botId: bot.id }); };
  const cloud = t(bot.cloudBackend === "vps" ? "botAccess.cloud.selfHostedVps" : "botAccess.cloud.boat");
  return <>
    <CardBlock id="where" title={t("studio.card.where")} rows={[
      places ? <CardSetting key="where" id="where"><WhereChoice bot={bot} patch={derived.patch} /></CardSetting>
        : <CardRow key="where" id="where" label={t("computer.worksOn")} value={options.find(({ value }) => value === current)?.label} />,
      !bot.defaultBot && cloudPreferenceShown(bot) && <CardRow key="cloud" id="cloud" label={t("botAccess.cloud.provider")} onEdit={places ? () => setOpened("server") : undefined}
        value={[cloud, ...(bot.cloudBackend === "vps" && who.manages && bot.vpsAlias ? [bot.vpsAlias] : [])].join(" · ")} />,
      who.talks && <CardRow key="computer" id="computer" label={t("studio.card.screen")} onOpen={trusted ? () => watch("computer") : undefined}
        value={usingNow ? t("computer.simple.usingNow", { place: usingNow }) : t(bot.busy ? "mapComputer.state.working" : "mapComputer.state.asleep")} />,
      who.setsUp ? <CardSetting key="browser" id="browser"><AccessSection bot={bot} derived={derived} parts={["browser"]} /></CardSetting>
        : <CardRow key="browser" id="browser" label={t("botAccess.browser.title")} value={t(derived.browserEnabled && bot.computer !== "off" ? "botPanel.on" : "botPanel.off")} />,
      withheld && who.edits && <CardRow key="folder" id="folder" label={t("botAccess.folder.title")} value={bot.cwd ?? t("botAccess.folder.home")} />,
      !advanced && logins && <CardRow key="logins" id="logins" label={t("settings.sites.title")} onEdit={() => setOpened("logins")} />,
    ]} />
    {opened === "server" && <NodeModal onClose={close} steps={[{ title: t("botAccess.cloud.provider"), body: <>
      {bot.busy && <p className="text-[13px] text-ink-secondary">{t("botAccess.heldInTurn")}</p>}
      <fieldset disabled={Boolean(bot.busy)} className="disabled:opacity-60"><CloudPreference bot={bot} patch={derived.patch} /></fieldset>
      {below("cloud")}
    </> }]} />}
    {opened === "logins" && <NodeModal onClose={close} steps={[{ title: t("settings.sites.title"), body: <>
      {bot.busy && <p className="mb-3 text-[13px] text-ink-secondary">{t("botAccess.heldInTurn")}</p>}
      <BrowserLogins bot={bot} browserEnabled={derived.browserEnabled} onOpenBrowser={() => watch("browser")} />
    </> }]} />}
  </>;
}
