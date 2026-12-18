import { IdentityAccount } from "@/identity/IdentityAccount";
import { useIdentity } from "@/identity/use-identity";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { useState } from "react";
import { InertRow, useSwitchToComputer } from "../inert";
import { PlaceBadge } from "../SettingsNav";
import { SignOutConfirm } from "../SignOutConfirm";
import { OrganizationSettings } from "../../OrganizationSettings";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows } from "../../SettingsPrimitives";
import { useYou } from "../account-summary";
import { useSettingsShell } from "../settings-shell";
import { SpentRow } from "../plan-parts";
import { profileLabel } from "@/lib/profile-name";

export function AccountPage() {
  const identity = useIdentity();
  const { ctx, place, go } = useSettingsShell();
  if (identity.status !== "server") return <LocalAccountPage />;
  return <>
    <IdentityAccount me={identity.me} advanced={ctx.advanced} />
    {ctx.desktop && <>
      <SettingsGroup block="about-you">
        <SettingsRows>
          <SettingsLinkRow title={t("settings.bots.aboutYou")} badge={<PlaceBadge place={place} size={14} />} value={identity.me.person.name} onClick={() => go("bots", "about-you")} data={{ "data-account-name-row": "" }} />
        </SettingsRows>
      </SettingsGroup>
      {ctx.organization && (
        <SettingsGroup label={t("settings.section.organization")} block="organization">
          <OrganizationSettings simple={!ctx.advanced} />
        </SettingsGroup>
      )}
      {/* The week's spend is read with usage.manage, and counts only the conversations this person may see. */}
      {!ctx.advanced && !ctx.client && (place.kind === "computer" || place.kind === "server") && ctx.can("usage.manage") && (
        <SettingsGroup block="spent">
          <SettingsRows><SpentRow place={place.name} /></SettingsRows>
        </SettingsGroup>
      )}
    </>}
  </>;
}

function LocalAccountPage() {
  const { ctx, place, go } = useSettingsShell();
  const { profile, session } = useYou();
  const computer = useSwitchToComputer();
  const [signingOut, setSigningOut] = useState(false);
  // A Cloud's page in the desktop window that isn't the app's home: the name lives on This computer. The same `home`
  // decides This app's rows, so the two never disagree.
  const elsewhere = ctx.desktop && !ctx.client && !ctx.here && !ctx.home;
  const computerBadge = <PlaceBadge place={{ kind: "computer", name: computer.name, color: null }} size={14} />;
  return <>
    <SettingsGroup block="you">
      <SettingsRows>
        {elsewhere && computer.open
          ? <SettingsLinkRow title={t("settings.account.nameRow")} badge={computerBadge} value={t("settings.account.onPlace", { place: computer.name })} external onClick={computer.open} data={{ "data-account-name-row": "" }} />
          : <SettingsLinkRow title={t("settings.account.nameRow")} badge={<PlaceBadge place={place} size={14} />} value={profileLabel(profile)} onClick={() => go("bots", "about-you")} data={{ "data-account-name-row": "" }} />}
      </SettingsRows>
    </SettingsGroup>
    {!ctx.desktop && (
      <SettingsGroup block="dmzbot-account">
        <SettingsRows>
          <SettingRow title={t("settings.account.signedInTo", { place: place.name })} subtitle={profile?.email}>{null}</SettingRow>
          {session?.kind === "session" && (
            <SettingRow title={t("settings.account.signOutBrowser")}>
              <button type="button" data-danger="" className="settings-quiet cursor-pointer" onClick={() => setSigningOut(true)}>{t("settings.account.signOutShort")}</button>
            </SettingRow>
          )}
        </SettingsRows>
        {signingOut && <SignOutConfirm browser here={place.name} onConfirm={() => api("/api/auth/logout", { method: "POST" }).finally(() => location.reload())} onClose={() => setSigningOut(false)} />}
      </SettingsGroup>
    )}
    {ctx.organization ? (
      <SettingsGroup label={t("settings.section.organization")} block="organization">
        <OrganizationSettings simple={!ctx.advanced} />
      </SettingsGroup>
    ) : elsewhere && ctx.advanced && (
      // The organization sign-in is This computer's: it stays in place on a Cloud's page, inert, with the way there.
      <SettingsGroup label={t("settings.section.organization")} block="organization">
        <SettingsRows><InertRow title={t("settings.account.orgSignIn")} control={<button type="button" className="ui-button" tabIndex={-1}>{t("settings.account.signIn")}</button>} /></SettingsRows>
      </SettingsGroup>
    )}
    {!ctx.advanced && !ctx.client && (place.kind === "computer" || place.kind === "server") && (
      <SettingsGroup block="spent">
        <SettingsRows><SpentRow place={place.name} /></SettingsRows>
      </SettingsGroup>
    )}
  </>;
}
