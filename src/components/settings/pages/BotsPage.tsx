import { skillsLibraryEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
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

export function BotsPage() {
  const config = useStoreSelector((state) => state.config);
  const paused = (config?.pausedBots?.length ?? 0) > 0;
  return <>
    {paused && <AdvancedPagePart anchor="awake"><SettingsGroup block="awake"><SettingsRows><SettingRow title={t("settings.bots.awakeTitle")} subtitle={t("settings.bots.awakeLine")}><PausedBotsButton /></SettingRow></SettingsRows></SettingsGroup></AdvancedPagePart>}
    <AdvancedPagePart anchor="about-you"><SettingsGroup label={t("settings.bots.aboutYou")} block="about-you">
      <div className="flex flex-col gap-2">
        <Card><ProfileFields /></Card>
        <SettingsRows><AwayEmailsSetting row /></SettingsRows>
      </div>
    </SettingsGroup></AdvancedPagePart>
    <AdvancedPagePart anchor="new-bots"><SettingsGroup label={t("settings.bots.newBots")} block="new-bots">
      <SettingsRows><NewBotEffortRow /><DefaultBotSettings simple /></SettingsRows>
    </SettingsGroup></AdvancedPagePart>
    {<AdvancedSection anchor="remote-teammates"><AdminOnly permission="connectors.manage"><RemoteTeammatesSettings /></AdminOnly></AdvancedSection>}
    {<AdvancedSection anchor="limits" also={["parallel", "group-turns", "tool-time", "keep-warm", "teammate-skills"]}><SettingsGroup label={t("settings.simple.more.limits")} block="limits">
      <SettingsRows selectWidth={160}>
        <div data-settings-block="group-turns" className="contents"><RoomTurnTimeoutSettings /></div>
        <div data-settings-block="tool-time" className="contents"><McpCallTimeoutSettings /></div>
        <ThreadConcurrencySettings />
        <div data-settings-block="keep-warm" className="contents"><CacheKeepWarmSettings /></div>
        <TeammateSkillsSettings />
      </SettingsRows>
    </SettingsGroup></AdvancedSection>}
    {skillsLibraryEnabled(config) && <AdvancedPagePart anchor="skills"><div data-settings-block="skills"><SkillsSection /></div></AdvancedPagePart>}
    <AdvancedSection anchor="early"><div data-settings-block="early"><ExperimentalFeaturesRow /></div></AdvancedSection>
  </>;
}
