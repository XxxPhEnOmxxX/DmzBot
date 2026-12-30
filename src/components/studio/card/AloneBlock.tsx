import { useState } from "react";
import type { BotOverview } from "@/lib/bot-overview-types";
import { useAdvancedMode } from "@/lib/interface-mode";
import { t } from "@/lib/i18n";
import { useCan, useServerGrants } from "@/lib/use-permission";
import { useStoreSelector } from "@/state/store-select";
import { BotNetworkAllow, useBotNetwork } from "../../bot-settings/BotNetworkAllow";
import { CapabilitiesCard, capabilitiesOffCount } from "../../bot-settings/CapabilitiesCard";
import { ToolSelectionCard } from "../../bot-settings/ToolSelectionCard";
import { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { CommandAllowlistDialog } from "../../CommandAllowlistDialog";
import { NodeModal } from "../open/NodeModal";
import { ApprovalRow, SendsRow } from "./ApprovalRows";
import { CardBlock, CardRow, CardSwitch } from "./CardRow";
import { ConnectionRows } from "./connections";
import { useCard } from "./card-hold";
import { VaultRow } from "./VaultRow";

type Opened = "always" | "commands" | "capabilities" | "network";

export function AloneBlock({ overview }: { overview: BotOverview | null }) {
  const { bot, who, save, below } = useCard(), derived = useBotSettingsDerived(bot), advanced = useAdvancedMode(), [opened, setOpened] = useState<Opened | null>(null);
  const trusted = useServerGrants("bots.trust"), everyBot = useServerGrants("bots.manage"), networks = useCan("agents.network") === true, team = useStoreSelector((state) => Boolean(state.config?.team));
  const network = useBotNetwork(bot.id, who.setsUp || networks), shared = !bot.defaultBot, always = bot.alwaysAllow ?? [], driver = derived.engine?.driverKind;
  const none = <span className="text-ink-tertiary">{t("studio.card.none")}</span>, close = () => setOpened(null), off = capabilitiesOffCount(bot, [], driver);
  return <>
    <CardBlock id="alone" title={t("studio.card.alone")} rows={[
      (who.edits || who.setsUp) && <ConnectionRows key="connections" />,
      <ApprovalRow key="approval" />,
      <SendsRow key="sends" />,
      trusted && <CardRow key="commands" id="commands" label={t("commandAllowlist.title")} value={t("studio.card.commands")} {...(who.edits ? { onEdit: () => setOpened("commands") } : { onRead: () => setOpened("commands") })} />,
      shared && who.edits && <CardRow key="always" id="always" label={t("botAccess.always.title")} value={always.length ? always.join(", ") : none} proposed
        {...(who.manages ? { onEdit: () => setOpened("always") } : { onRead: () => setOpened("always") })} />,
      who.edits ? <CardRow key="capabilities" id="capabilities" label={t("botAccess.capabilities.title")} onEdit={() => setOpened("capabilities")} value={off === 0 ? t("studio.card.capabilities.all") : t(off === 1 ? "botPanel.capabilities.off.one" : "botPanel.capabilities.off", { count: off })} />
        : shared && <CardRow key="research" id="research" label={t("botAccess.capabilities.research")} value={t(bot.xResearch === false ? "botPanel.off" : "botPanel.on")} />,
      shared && team && (everyBot ? <CardSwitch key="team-files" id="team-files" label={t("botAccess.teamFiles.title")} help={t(bot.teamFilesEdit ? "botAccess.teamFiles.on" : "botAccess.teamFiles.off")} checked={bot.teamFilesEdit === true}
        onChange={(teamFilesEdit) => void save({ teamFilesEdit }, { at: "team-files", said: t("common.saved"), absent: { teamFilesEdit: false } })} />
        : <CardRow key="team-files" id="team-files" label={t("botAccess.teamFiles.title")} value={t(bot.teamFilesEdit ? "botAccess.teamFiles.on" : "botAccess.teamFiles.off")} />),
      network && <CardRow key="network" id="network" label={t("botSettings.networkAllow.title")} onEdit={"restricted" in network ? undefined : () => setOpened("network")}
        value={"restricted" in network ? t("botSettings.networkAllow.restricted") : "failed" in network ? t("common.loadFailed") : network.list.length === 0 ? t("botSettings.networkAllow.none") : t(network.list.length === 1 ? "studio.card.network.one" : "studio.card.network", { count: network.list.length })} />,
      <VaultRow key="vault" />,
      Boolean(overview?.wont.length) && <CardRow key="wont" id="wont" label={t("botOverview.wont")} value={overview!.wont.join("\n")} />,
    ]} />
    {opened === "commands" && <CommandAllowlistDialog botId={bot.id} botName={bot.name} onClose={close} />}
    {opened === "always" && <NodeModal onClose={close} steps={[{ title: t("botAccess.always.title"), body: <>
      <p className="text-[13px] text-ink-secondary">{t("botAccess.always.description")}</p>
      {always.length === 0 ? <p className="mt-3 text-[13px] text-ink-secondary">{t("botAccess.always.empty")}</p> : <ul className="mt-3 divide-y divide-hairline">
        {always.map((entry) => <li key={entry} className="flex min-h-10 items-center gap-3 py-1.5">
          <bdi className="min-w-0 flex-1 break-words font-mono text-[13px]">{entry}</bdi>
          {who.manages && <button type="button" className="ui-button ui-button-sm" aria-label={t("botAccess.always.remove", { entry })}
            onClick={() => void save({ alwaysAllow: always.filter((one) => one !== entry) }, { at: "always", said: t("common.saved"), absent: { alwaysAllow: [] }, final: !trusted })}>{t("botAccess.always.removeButton")}</button>}
        </li>)}
      </ul>}
      {below("always")}
    </> }]} />}
    {opened === "capabilities" && <NodeModal onClose={close} steps={[{ title: t("botAccess.capabilities.title"), body: <div className="space-y-5 [&_.bg-card:not([data-studio-inline-preview])]:bg-transparent [&_.bg-card:not([data-studio-inline-preview])]:p-0">
      <CapabilitiesCard bot={bot} patch={derived.patch} bare counted={who.setsUp} previews />
      {below("capabilities")}
      {advanced && shared && (who.manages ? <ToolSelectionCard bot={bot} engineKind={driver} />
        : <section><h3 className="text-[13px] font-medium">{t("botAccess.tools.title")}</h3><p className="mt-0.5 text-[13px] text-ink-secondary">{t(bot.toolScope === undefined ? "botAccess.tools.all" : "botAccess.tools.customSaved")}</p></section>)}
    </div> }]} />}
    {opened === "network" && network && <NodeModal onClose={close} steps={[{ title: t("botSettings.networkAllow.title"), body: <BotNetworkAllow bot={bot} network={network} titled={false} /> }]} />}
  </>;
}
