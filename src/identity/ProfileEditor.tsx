// One profile, in the page itself: the list of permissions is too long for a dialog.
import { useId, useState } from "react";
import { ChevronLeft, Copy, Lock, MoreHorizontal, Trash2 } from "lucide-react";

import { SettingRow, SettingsGroup, SettingsRows, Switch } from "@/components/SettingsPrimitives";
import { SidebarPopoverMenu, type SidebarMenuItem } from "@/components/SidebarPopoverMenu";
import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { isAdministrative, PERMISSION_GROUPS, type Permission } from "../../shared/identity/permissions";
import type { ProfileInfo } from "../../shared/identity/types";
import { identityDelete, identityPatch, identityPost, type Refusal, type Result } from "./identity-api";
import { codeLocked, profileName, seedNewProfile, useProfileDraft } from "./profile-draft";
import type { useReauth } from "./ReauthDialog";
import { reloadIdentity } from "./use-identity";

const button = "ui-button ui-button-md rounded-full";
// The hit area reaches 44px around the 24px switch.
const touchSwitch = "after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-['']";

export interface ProfileEditorProps {
  /** null: a new profile. */
  profile: ProfileInfo | null;
  /** What whoever edits holds, as their own profile says it: nothing beyond this may be turned on or off. */
  held: ReadonlySet<Permission>;
  ask: ReturnType<typeof useReauth>["ask"];
  onBack: () => void;
  onDuplicate: () => void;
  onSaved: (id: string) => Promise<void>;
  onDeleted: () => Promise<void>;
  onReload: () => Promise<void>;
}

function PermissionRow({ permission, on, lacking, readOnly, onToggle }: { permission: Permission; on: boolean; lacking: boolean; readOnly: boolean; onToggle: () => void }) {
  const id = useId();
  return (
    <SettingRow titleId={id} title={t(`permission.${permission}.name` as LocaleKey)}
      subtitle={<span id={`${id}-help`}>{t(`permission.${permission}.help` as LocaleKey)}</span>}
      message={lacking ? <span id={`${id}-why`}>{t("identity.profiles.lacking")}</span> : undefined}>
      <Switch checked={on} disabled={readOnly || lacking} onClick={onToggle} aria-labelledby={id}
        aria-describedby={lacking ? `${id}-help ${id}-why` : `${id}-help`} className={touchSwitch} />
    </SettingRow>
  );
}

export function ProfileEditor({ profile, held, ask, onBack, onDuplicate, onSaved, onDeleted, onReload }: ProfileEditorProps) {
  const { draft, changed, setName, setRequiresCode, togglePermission, discard } = useProfileDraft(profile);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const codeId = useId();
  const readOnly = profile !== null && !profile.editable;
  const factory = profile !== null && profile.kind !== "custom";
  const locked = codeLocked(draft.permissions);
  const beyond = profile !== null && profile.permissions.some((permission) => !held.has(permission));
  const conflict = refusal?.code === "profile_changed";

  async function send<T>(run: () => Promise<Result<T>>, then: (data: T) => Promise<void>) {
    setBusy(true); setRefusal(null); setSaved(false);
    const result = await ask(run);
    setBusy(false);
    if (result.ok) return then(result.data);
    setRefusal(result.refusal);
    // A refusal for a permission means ours changed: the page follows what /me now says.
    if (result.refusal.status === 403) void reloadIdentity({ keepServer: true });
  }
  const save = () => {
    const body = { name: draft.name.trim(), requiresCode: locked || draft.requiresCode, permissions: draft.permissions };
    const path = "/api/identity/profiles";
    void send(
      () => profile ? identityPatch<{ profile: ProfileInfo }>(`${path}/${encodeURIComponent(profile.id)}`, { ...body, updatedAt: draft.updatedAt }) : identityPost<{ profile: ProfileInfo }>(path, body),
      async (data) => { await onSaved(data.profile.id); discard(); setSaved(true); },
    );
  };
  const reload = async () => { discard(); setRefusal(null); await onReload(); };

  const items: SidebarMenuItem[] = !profile ? [] : [
    { key: "duplicate", label: t("identity.profiles.duplicate"), icon: <Copy size={16} />, disabled: beyond, wrap: true,
      ...(beyond ? { subtitle: t("identity.profiles.readOnly") } : {}),
      onSelect: () => { seedNewProfile({ name: t("identity.profiles.copyName", { name: profileName(profile) }).slice(0, 40), requiresCode: profile.requiresCode, permissions: profile.permissions }); onDuplicate(); } },
    { key: "delete", label: t("identity.profiles.delete"), icon: <Trash2 size={16} />, disabled: factory || readOnly || profile.people > 0, wrap: true,
      ...(factory ? { subtitle: t("identity.profiles.factory") }
        : profile.people > 0 ? { subtitle: t(profile.people === 1 ? "identity.profiles.inUse.one" : "identity.profiles.inUse.other", { count: profile.people }) }
        : readOnly ? { subtitle: t("identity.profiles.readOnly") } : {}),
      onSelect: () => void send(() => identityDelete(`/api/identity/profiles/${encodeURIComponent(profile.id)}`), async () => { discard(); await onDeleted(); }) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 px-2">
        <button type="button" onClick={onBack} className="ui-button ui-button-md ui-button-ghost self-start rounded-full">
          <ChevronLeft size={16} aria-hidden="true" className="rtl:-scale-x-100" />{t("settings.page.profiles")}
        </button>
        <div className="flex items-center justify-between gap-2 px-2">
          <h3 dir="auto" className="min-w-0 truncate text-[17px] font-semibold text-ink">{profile ? profileName(profile) : t("identity.profiles.new")}</h3>
          {items.length > 0 && <SidebarPopoverMenu items={items} ariaLabel={t("identity.profiles.more")} triggerTitle={t("identity.profiles.more")} placement="below" align="end" width={272}
            triggerClassName="ui-icon-button shrink-0 rounded-full" renderTrigger={() => <MoreHorizontal size={16} aria-hidden="true" />} />}
        </div>
        {readOnly && <p className="px-2 text-[13px] text-ink-secondary">{t("identity.profiles.readOnly")}</p>}
      </div>

      <SettingsRows>
        <div className="px-4 py-3">
          <TextField label={t("identity.profiles.name")} value={factory ? profileName(profile) : draft.name} onChange={setName} maxLength={40}
            disabled={readOnly || factory} autoComplete="off" />
        </div>
        <SettingRow titleId={codeId} title={t("identity.profiles.requireCode")}
          subtitle={locked ? <span id={`${codeId}-help`}>{t("identity.profiles.codeLocked")}</span> : undefined}>
          <Switch checked={locked || draft.requiresCode} disabled={readOnly || locked} onClick={() => setRequiresCode(!draft.requiresCode)}
            aria-labelledby={codeId} aria-describedby={locked ? `${codeId}-help` : undefined} className={touchSwitch} />
        </SettingRow>
      </SettingsRows>

      {PERMISSION_GROUPS.map((group) => (
        <SettingsGroup key={group.id} label={t(`identity.profiles.group.${group.id}` as LocaleKey)}
          actions={group.permissions.some(isAdministrative)
            ? <span className="flex items-center gap-1 text-[12px] text-ink-secondary"><Lock size={12} aria-hidden="true" />{t("identity.profiles.needsCode")}</span>
            : undefined}>
          <SettingsRows>
            {group.permissions.map((permission) => (
              <PermissionRow key={permission} permission={permission} on={draft.permissions.includes(permission)} lacking={!held.has(permission)} readOnly={readOnly}
                onToggle={() => { setSaved(false); togglePermission(permission); }} />
            ))}
          </SettingsRows>
        </SettingsGroup>
      ))}
      <p className="px-4 text-[12px] leading-4 text-ink-secondary">{t("identity.profiles.footnote")}</p>

      {((changed && !readOnly) || refusal || saved) && (
        // What a save answers shows where Save was clicked: the list is far longer than the screen.
        <div data-save-bar="" className="sticky bottom-0 flex flex-col gap-2 border-t border-hairline/40 bg-app px-4 py-3">
          {refusal && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-[13px] text-danger">{conflict ? t("identity.profiles.changed") : refusal.message}</p>
              {conflict && <button type="button" className={button} onClick={() => void reload()}>{t("identity.profiles.reload")}</button>}
            </div>
          )}
          {saved && !changed && <p role="status" className="text-[13px] text-ink-secondary">{t("identity.people.saved")}</p>}
          {changed && !readOnly && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {profile && (
                <p role="status" className="me-auto text-[13px] text-ink-secondary">
                  {profile.people === 0 ? t("identity.profiles.unused")
                    : t(profile.people === 1 ? "identity.profiles.affected.one" : "identity.profiles.affected.other", { count: profile.people })}
                </p>
              )}
              <button type="button" className={`${button} ui-button-ghost`} onClick={() => (conflict ? void reload() : (discard(), setRefusal(null)))}>{t("common.cancel")}</button>
              <button type="button" className={`${button} ui-button-primary`} disabled={busy || (!factory && !draft.name.trim())} onClick={save}>
                {profile ? t("common.save") : t("identity.profiles.create")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
