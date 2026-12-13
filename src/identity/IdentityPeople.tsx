// Settings → People in server mode: invite by email, see each person's state, and open a person's panel.
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { DataList, type DataListRow } from "@/components/DataList";
import { Select } from "@/components/Select";
import { SettingsGroup } from "@/components/SettingsPrimitives";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { TextField } from "@/components/TextField";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import type { MfaException, PersonInfo, ProfileInfo } from "../../shared/identity/types";
import { identityDelete, identityGet, identityPatch, identityPost, type Result } from "./identity-api";
import { Panel } from "./Panel";
import { profileLabel } from "./profile-label";
import { useReauth } from "./ReauthDialog";

const smallButton = "ui-button ui-button-md rounded-full";

function stateLabel(person: PersonInfo): string {
  if (person.state === "invited") return t("identity.people.invited");
  if (person.state === "disabled") return t("identity.people.disabled");
  return person.locked ? t("identity.people.locked") : t("identity.people.active");
}

function LinkLine({ link, label }: { link: string; label: string }) {
  const { copy, state } = useCopyFeedback(link);
  return (
    <div role="status" data-mailed-link="" className="flex flex-col gap-2 rounded-lg bg-inset p-3">
      <p className="text-[12px] text-ink-secondary">{label}</p>
      <code className="break-all text-[12px] text-ink" dir="ltr">{link}</code>
      <div><button type="button" className={smallButton} onClick={copy}>{state === "copied" ? t("identity.field.copied") : t("common.copy")}</button></div>
    </div>
  );
}

function PersonPanel({ person, profiles, self, ask, onClose, onChanged }: { person: PersonInfo; profiles: ProfileInfo[]; self: boolean; ask: ReturnType<typeof useReauth>["ask"]; onClose: () => void; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const owner = person.profile?.kind === "owner";
  async function act<T>(run: () => Promise<Result<T>>, said: string, then?: (data: T) => void) {
    setError(null); setDone(null);
    const result = await ask(run);
    if (!result.ok) { setError(result.refusal.message); return; }
    setDone(said);
    then?.(result.data);
    onChanged();
  }
  const base = `/api/identity/people/${encodeURIComponent(person.id)}`;
  return (
    <SettingsDialog title={person.name || person.email} onClose={onClose} footer={<button type="button" className={`${smallButton} ui-button-primary`} onClick={onClose}>{t("common.close")}</button>}>
      <p className="break-all text-[13px] text-ink-secondary" dir="auto">{person.email}</p>
      {!owner && !self && person.state !== "invited" && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="person-role" className="text-[12px] font-medium text-ink-secondary">{t("identity.account.role")}</label>
            <Select id="person-role" value={person.profile?.id ?? ""} disabled={!person.manageable} onChange={(event) => void act(() => identityPatch(base, { profileId: event.target.value }), t("identity.people.saved"))}>
              {!person.profile && <option value="" disabled>{profileLabel(null)}</option>}
              {profiles.filter((profile) => profile.assignable || profile.id === person.profile?.id).map((profile) => <option key={profile.id} value={profile.id}>{profileLabel(profile)}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="person-mfa" className="text-[12px] font-medium text-ink-secondary">{t("identity.people.codeRule")}</label>
            <Select id="person-mfa" value={person.mfaException} onChange={(event) => void act(() => identityPatch(base, { mfaException: event.target.value as MfaException }), t("identity.people.saved"))}>
              <option value="follow">{t("identity.people.codeFollow")}</option>
              <option value="always">{t("identity.people.codeAlways")}</option>
              <option value="never">{t("identity.people.codeNever")}</option>
            </Select>
          </div>
        </div>
      )}
      {!owner && !self && person.manageable && person.state !== "invited" && (
        <div className="flex flex-wrap gap-2">
          {person.locked && <button type="button" className={smallButton} onClick={() => void act(() => identityPost(`${base}/unlock`), t("identity.people.unlocked"))}>{t("identity.people.unlock")}</button>}
          <button type="button" className={smallButton} onClick={() => void act(() => identityPost(`${base}/require-password-change`), t("identity.people.willChange"))}>{t("identity.people.requireChange")}</button>
          <button type="button" className={smallButton} onClick={() => void act(() => identityPost<{ link: string }>(`${base}/reset-link`), t("identity.people.resetMade"), (data) => setLink(data.link))}>{t("identity.people.resetLink")}</button>
          <button type="button" className={smallButton} onClick={() => void act(() => identityPost(`${base}/sign-out`), t("identity.people.signedOut"))}>{t("identity.people.signOut")}</button>
          <button type="button" data-danger="" className={smallButton} onClick={() => void act(() => identityPatch(base, { state: person.state === "disabled" ? "active" : "disabled" }), t("identity.people.saved"))}>
            {person.state === "disabled" ? t("identity.people.enable") : t("identity.people.disable")}
          </button>
        </div>
      )}
      {owner && <p className="text-[12px] text-ink-secondary">{t("identity.people.ownerNote")}</p>}
      {link && <LinkLine link={link} label={t("identity.people.resetHelp")} />}
      {done && <p role="status" className="text-[12px] text-ink-secondary">{done}</p>}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </SettingsDialog>
  );
}

export function IdentityPeople({ selfId }: { selfId: string }) {
  const { ask, dialog } = useReauth();
  const [people, setPeople] = useState<PersonInfo[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [profiles, setProfiles] = useState<ProfileInfo[]>([]);
  const [profileId, setProfileId] = useState("member");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await identityGet<{ people: PersonInfo[] }>("/api/identity/people");
    if (result.ok) setPeople(result.data.people); else setFailed(result.refusal.message);
    const given = await identityGet<{ profiles: ProfileInfo[] }>("/api/identity/profiles");
    if (given.ok) setProfiles(given.data.profiles);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function invite(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    setInviteError(null); setLink(null);
    const result = await ask(() => identityPost<{ id: string; link: string }>("/api/identity/invites", { email: email.trim(), profileId }));
    if (!result.ok) { setInviteError(result.refusal.message); return; }
    setEmail("");
    setLink(result.data.link);
    await load();
  }
  const resend = async (id: string) => {
    const result = await ask(() => identityPost<{ id: string; link: string }>(`/api/identity/invites/${encodeURIComponent(id)}/resend`));
    if (result.ok) setLink(result.data.link); else setInviteError(result.refusal.message);
  };
  const cancel = async (id: string) => { await identityDelete(`/api/identity/invites/${encodeURIComponent(id)}`); await load(); };

  const rows: DataListRow[] | undefined = people?.map((person) => ({
    id: person.id,
    title: person.name || person.email,
    meta: [person.name ? person.email : null, profileLabel(person.profile), person.lastSignInAt ? t("identity.account.lastSeen", { date: new Date(person.lastSignInAt).toLocaleDateString() }) : null].filter(Boolean).join(" · "),
    badge: <span data-person-state={person.state} className="text-[11px] text-ink-secondary">{stateLabel(person)}</span>,
    actions: person.state === "invited"
      ? <><button type="button" className={smallButton} onClick={() => void resend(person.id)}>{t("identity.people.resend")}</button><button type="button" className={smallButton} onClick={() => void cancel(person.id)}>{t("identity.people.cancelInvite")}</button></>
      : <button type="button" className={smallButton} onClick={() => setOpenId(person.id)}>{t("identity.people.open")}</button>,
  }));
  const opened = people?.find((person) => person.id === openId) ?? null;
  return <>
    <SettingsGroup label={t("identity.people.invite")} block="invite">
      <Panel>
      <form onSubmit={(event) => void invite(event)} className="flex flex-col gap-3" noValidate>
        <TextField label={t("identity.field.email")} variant="email" value={email} onChange={setEmail} autoComplete="off" error={inviteError} />
        <div className="flex flex-col gap-1">
          <label htmlFor="invite-role" className="text-[12px] font-medium text-ink-secondary">{t("identity.account.role")}</label>
          <Select id="invite-role" value={profileId} onChange={(event) => setProfileId(event.target.value)}>
            {profiles.filter((profile) => profile.assignable).map((profile) => <option key={profile.id} value={profile.id}>{profileLabel(profile)}</option>)}
          </Select>
        </div>
        <div><button type="submit" disabled={!email.trim()} className={`${smallButton} ui-button-primary`}>{t("identity.people.sendInvite")}</button></div>
      </form>
      {link && <LinkLine link={link} label={t("identity.people.inviteHelp")} />}
      </Panel>
    </SettingsGroup>
    <SettingsGroup label={t("settings.people.members")} block="members">
      <Panel>
        <DataList label={t("settings.people.members")} rows={rows} loading={!people && !failed} empty={t("identity.people.none")} />
        {failed && <p role="alert" className="text-[12px] text-danger">{failed}</p>}
      </Panel>
    </SettingsGroup>
    {opened && <PersonPanel person={opened} profiles={profiles} self={opened.id === selfId} ask={ask} onClose={() => setOpenId(null)} onChanged={() => void load()} />}
    {dialog}
  </>;
}
