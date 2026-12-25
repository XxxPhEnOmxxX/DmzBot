import { IdentityAccount } from "@/identity/IdentityAccount";
import { useIdentity } from "@/identity/use-identity";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { useState } from "react";
import { SignOutConfirm } from "../SignOutConfirm";
import { SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { useYou } from "../account-summary";
import { useSettingsShell } from "../settings-shell";

export function AccountPage() {
  const identity = useIdentity();
  const { ctx } = useSettingsShell();
  if (identity.status !== "server") return <UnreadAccountPage />;
  return <>
    <IdentityAccount me={identity.me} advanced={ctx.advanced} />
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
