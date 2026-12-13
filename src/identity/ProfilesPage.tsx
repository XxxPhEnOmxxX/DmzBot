// Settings → Profiles in server mode: the company's profiles, and the editor that opens in the same page.
import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";

import { DataList, type DataListRow } from "@/components/DataList";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { PERMISSIONS } from "../../shared/identity/permissions";
import type { ProfileInfo } from "../../shared/identity/types";
import { identityGet } from "./identity-api";
import { profileName } from "./profile-draft";
import { ProfileEditor } from "./ProfileEditor";
import { useReauth } from "./ReauthDialog";
import { useIdentity } from "./use-identity";

/** The editor's `open` value for a profile that does not exist yet. */
const NEW = "new";

function summary(profile: ProfileInfo): string {
  const count = profile.permissions.length;
  return [
    count === PERMISSIONS.length ? t("identity.profiles.all") : t(count === 1 ? "identity.profiles.permissions.one" : "identity.profiles.permissions.other", { count }),
    t(profile.people === 1 ? "identity.profiles.people.one" : "identity.profiles.people.other", { count: profile.people }),
    profile.requiresCode ? t("identity.profiles.code") : null,
  ].filter(Boolean).join(" · ");
}

export function ProfilesPage() {
  const identity = useIdentity();
  const can = useCan("profiles.manage") === true && identity.status === "server";
  const { ask, dialog } = useReauth();
  const [profiles, setProfiles] = useState<ProfileInfo[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setFailed(null);
    const result = await identityGet<{ profiles: ProfileInfo[] }>("/api/identity/profiles");
    if (result.ok) setProfiles(result.data.profiles); else setFailed(result.refusal.message);
  }, []);
  useEffect(() => { if (can) void load(); }, [can, load]);

  if (identity.status !== "server") return <DataList label={t("settings.page.profiles")} loading />;
  if (!can) return <p role="alert" className="px-4 text-[13px] text-ink-secondary">{t("settings.noAccess")}</p>;

  const opened = profiles?.find((profile) => profile.id === open) ?? null;
  // The session's own list is the effective one; delegation is judged on what the profile itself holds.
  const own = profiles?.find((profile) => profile.id === identity.me.person.profile.id);
  const held = new Set(own?.permissions ?? identity.me.permissions);
  if (opened || open === NEW) {
    return <>
      <ProfileEditor key={open} profile={opened} held={held} ask={ask} onBack={() => setOpen(null)} onDuplicate={() => setOpen(NEW)}
        onSaved={async (id) => { await load(); setOpen(id); }} onDeleted={async () => { setOpen(null); await load(); }} onReload={load} />
      {dialog}
    </>;
  }
  const rows: DataListRow[] | undefined = profiles?.map((profile) => ({
    id: profile.id,
    title: profileName(profile),
    meta: summary(profile),
    // Nothing about the Owner can be changed, so its row goes nowhere; the chevron's room stays, to line up.
    ...(profile.kind === "owner" ? { columns: [] } : { onOpen: () => setOpen(profile.id) }),
  }));
  return <>
    <SettingsGroup block="profiles" actions={
      <button type="button" className="ui-button ui-button-md ui-button-primary rounded-full" onClick={() => setOpen(NEW)}>
        <Plus size={16} aria-hidden="true" />{t("identity.profiles.new")}
      </button>}>
      <SettingsRows>
        <DataList flush label={t("settings.page.profiles")} rows={rows} loading={!profiles && !failed} empty={t("identity.profiles.none")} />
        {failed && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <p role="alert" className="text-[13px] text-danger">{failed}</p>
            <button type="button" className="ui-button ui-button-md rounded-full" onClick={() => void load()}>{t("common.tryAgain")}</button>
          </div>
        )}
      </SettingsRows>
    </SettingsGroup>
    {dialog}
  </>;
}
