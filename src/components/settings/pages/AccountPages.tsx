import { IdentityAccount } from "@/identity/IdentityAccount";
import { useIdentity } from "@/identity/use-identity";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { useState } from "react";
import { PlaceBadge } from "../SettingsNav";
import { SignOutConfirm } from "../SignOutConfirm";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows } from "../../SettingsPrimitives";
import { useYou } from "../account-summary";
import { useSettingsShell } from "../settings-shell";
import { SpentRow } from "../plan-parts";

export function AccountPage() {
  const identity = useIdentity();
  const { ctx, place, go } = useSettingsShell();
  if (identity.status !== "server") return <UnreadAccountPage />;
  return <>
    <IdentityAccount me={identity.me} advanced={ctx.advanced} />
    {ctx.desktop && <>
      <SettingsGroup block="about-you">
        <SettingsRows>
          <SettingsLinkRow title={t("settings.bots.aboutYou")} badge={<PlaceBadge place={place} size={14} />} value={identity.me.person.name} onClick={() => go("bots", "about-you")} data={{ "data-account-name-row": "" }} />
        </SettingsRows>
      </SettingsGroup>
      {/* The week's spend is read with usage.manage, and counts only the conversations this person may see. */}
      {!ctx.advanced && !ctx.client && (place.kind === "computer" || place.kind === "server") && ctx.can("usage.manage") && (
        <SettingsGroup block="spent">
          <SettingsRows><SpentRow place={place.name} /></SettingsRows>
        </SettingsGroup>
      )}
    </>}
  </>;
}

/** Before /me says who this is: only what the session itself answers for, which is leaving it. */
function UnreadAccountPage() {
  const { place } = useSettingsShell();
  const { profile, session } = useYou();
  const [signingOut, setSigningOut] = useState(false);
  return (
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
  );
}
