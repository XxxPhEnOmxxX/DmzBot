import { skillsLibraryEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { useStoreSelector } from "@/state/store-select";
import { AdminOnly } from "../../AdminOnly";
import { ExperimentalFeaturesRow, NewBotEffortRow } from "../../AppSettingsRows";
import { AwayEmailsSetting } from "../../AwayEmailsSetting";
import { PausedBotsButton } from "../../AwakeBotsPicker";
import { CacheKeepWarmSettings } from "../../CacheKeepWarmSettings";
import { McpCallTimeoutSettings } from "../../McpCallTimeoutSettings";
import { DefaultBotSettings } from "../../NewBotDialog";
import { ProfileFields } from "../../ProfileSettings";
import { RemoteTeammatesSettings } from "../../RemoteTeammatesSettings";
import { RoomTurnTimeoutSettings } from "../../RoomTurnTimeoutSettings";
import { Card, SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { SkillsSection } from "../../SkillsSection";
import { TeammateSkillsSettings } from "../../TeammateSkillsSettings";
import { ThreadConcurrencySettings } from "../../ThreadConcurrencySettings";
import { AdvancedPagePart, AdvancedSection } from "../AdvancedSection";
import { CapabilityProfilesSettings } from "../CapabilityProfilesSettings";

export function BotsPage() {
  const config = useStoreSelector((state) => state.config);
  const paused = (config?.pausedBots?.length ?? 0) > 0;
  // Each row by the permission its setting takes (server/config-permissions.ts).
  const server = useCan("server.manage") === true, connectors = useCan("connectors.manage") === true, providers = useCan("providers.manage") === true;
  return <>
    {paused && <AdvancedPagePart anchor="awake"><SettingsGroup block="awake"><SettingsRows><SettingRow title={t("settings.bots.awakeTitle")} subtitle={t("settings.bots.awakeLine")}><PausedBotsButton /></SettingRow></SettingsRows></SettingsGroup></AdvancedPagePart>}
    <AdvancedPagePart anchor="about-you"><SettingsGroup label={t("settings.bots.aboutYou")} block="about-you">
      <div className="flex flex-col gap-2">
        <Card><ProfileFields /></Card>
        <SettingsRows><AwayEmailsSetting row /></SettingsRows>
      </div>
    </SettingsGroup></AdvancedPagePart>
    {server && <AdvancedPagePart anchor="new-bots"><SettingsGroup label={t("settings.bots.newBots")} block="new-bots">
      <SettingsRows><NewBotEffortRow /><DefaultBotSettings simple /></SettingsRows>
    </SettingsGroup></AdvancedPagePart>}
    <AdvancedPagePart anchor="capability-profiles"><CapabilityProfilesSettings /></AdvancedPagePart>
    {<AdvancedSection anchor="remote-teammates"><AdminOnly permission="connectors.manage"><RemoteTeammatesSettings /></AdminOnly></AdvancedSection>}
    {(server || connectors || providers) && <AdvancedSection anchor="limits" also={["parallel", "group-turns", "tool-time", "keep-warm", "teammate-skills"]}><SettingsGroup label={t("settings.simple.more.limits")} block="limits">
      <SettingsRows selectWidth={160}>
        {server && <div data-settings-block="group-turns" className="contents"><RoomTurnTimeoutSettings /></div>}
        {connectors && <div data-settings-block="tool-time" className="contents"><McpCallTimeoutSettings /></div>}
        {server && <ThreadConcurrencySettings />}
        {providers && <div data-settings-block="keep-warm" className="contents"><CacheKeepWarmSettings /></div>}
        <TeammateSkillsSettings />
      </SettingsRows>
    </SettingsGroup></AdvancedSection>}
    {server && skillsLibraryEnabled(config) && <AdvancedPagePart anchor="skills"><div data-settings-block="skills"><SkillsSection /></div></AdvancedPagePart>}
    {server && <AdvancedSection anchor="early"><div data-settings-block="early"><ExperimentalFeaturesRow /></div></AdvancedSection>}
  </>;
}
