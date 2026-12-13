import { IdentityAudit } from "@/identity/IdentityAudit";
import { IdentityPeople } from "@/identity/IdentityPeople";
import { useIdentity } from "@/identity/use-identity";
import { t } from "@/lib/i18n";
import { ActivitySection } from "../../ActivitySection";
import { AttachmentStorageSettings } from "../../AttachmentStorageSettings";
import { AccessOverview } from "../../bot-access/AccessOverview";
import { PeopleSection } from "../../PeopleSection";
import { SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { ThreadCleanupSettings } from "../../ThreadCleanupSettings";
import { VaultSettings } from "../../VaultSettings";
import { WorkspacesSection } from "../../WorkspacesSection";
import { AdvancedPagePart } from "../AdvancedSection";
import { useSettingsShell } from "../settings-shell";

export function VaultPage() {
  return <div data-settings-block="saved" className="flex flex-col gap-6"><VaultSettings /></div>;
}

export function DataPage() {
  const { ctx } = useSettingsShell();
  const identity = useIdentity();
  return <>
    <AdvancedPagePart anchor="storage"><SettingsGroup label={t("settings.data.storage")} block="storage">
      <SettingsRows><AttachmentStorageSettings /></SettingsRows>
    </SettingsGroup></AdvancedPagePart>
    {ctx.advanced && <ThreadCleanupSettings />}
    {!ctx.desktop && ctx.admin && <AdvancedPagePart anchor="activity"><ActivitySection /></AdvancedPagePart>}
    {!ctx.desktop && ctx.admin && identity.status === "server" && <AdvancedPagePart anchor="activity"><IdentityAudit /></AdvancedPagePart>}
  </>;
}

export function PeoplePage() {
  const { ctx } = useSettingsShell();
  const identity = useIdentity();
  if (identity.status === "server") return <IdentityPeople selfId={identity.me.person.id} />;
  return <>
    {!ctx.desktop && !ctx.cloud && <SettingsGroup label={t("settings.people.members")} block="members"><PeopleSection /></SettingsGroup>}
    {ctx.team && <SettingsGroup label={t("settings.section.botAccess")} block="bot-access"
      footnote={!ctx.desktop ? t("settings.people.activityIn") : undefined}><AccessOverview /></SettingsGroup>}
  </>;
}

export function InstallationsPage() {
  return <WorkspacesSection />;
}
