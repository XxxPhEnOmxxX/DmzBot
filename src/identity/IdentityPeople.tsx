// Settings → People in server mode: invite by email, see each person's state, and open a person's panel.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Lock } from "lucide-react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DataList, type DataListRow } from "@/components/DataList";
import { Select } from "@/components/Select";
import { SettingsGroup, SettingsRows } from "@/components/SettingsPrimitives";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { TextField } from "@/components/TextField";
import { useCopyFeedback } from "@/lib/copy-text";
import { activeLocale, t } from "@/lib/i18n";
import { profileInitials } from "@/lib/profile-name";
import { localizedRelativeTime } from "@/lib/relative-time";
import type { MfaException, PersonInfo, ProfileInfo } from "../../shared/identity/types";
import { identityDelete, identityGet, identityPatch, identityPost, type Result } from "./identity-api";
import { Panel } from "./Panel";
import { codeLocked } from "./profile-draft";
import { profileLabel } from "./profile-label";
import { useReauth } from "./ReauthDialog";
import { reloadIdentity } from "./use-identity";

const smallButton = "ui-button ui-button-md rounded-full";
/** From this many people on, the list can be searched. */
const SEARCH_FROM = 10;

function stateLabel(person: PersonInfo): string {
  if (person.state === "invited") return t("identity.people.invited");
  if (person.state === "disabled") return t("identity.people.disabled");
  return person.locked ? t("identity.people.locked") : t("identity.people.active");
}

/** Anything but an active person is named; for an active one, when they were last here says more. */
function PersonStatus({ person }: { person: PersonInfo }) {
  const quiet = person.state === "active" && !person.locked && person.lastSignInAt !== null;
  return (
    <span data-person-state={person.state} className={person.state === "active" && person.locked ? "text-warning" : undefined}>
      {quiet ? localizedRelativeTime(person.lastSignInAt!, activeLocale()) : stateLabel(person)}
    </span>
  );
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
  const [choice, setChoice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"disable" | "signOut" | "requireChange" | null>(null);
  const owner = person.profile?.kind === "owner";
  const changeable = !owner && !self && person.manageable;
  const current = profiles.find((profile) => profile.id === person.profile?.id);
  const next = profiles.find((profile) => profile.id === (choice ?? person.profile?.id));
  const changed = choice !== null && choice !== person.profile?.id;
  const byProfile = next ? codeLocked(next.permissions) : false;
  const asksCode = byProfile || person.mfaException === "always" || (Boolean(next?.requiresCode) && person.mfaException !== "never");
  async function act<T>(run: () => Promise<Result<T>>, said: string | ((data: T) => string), then?: (data: T) => void) {
    setError(null); setDone(null);
    const result = await ask(run);
    if (!result.ok) {
      setError(result.refusal.message);
      // A refusal for a permission means ours changed: the page follows what /me now says.
      if (result.refusal.status === 403) void reloadIdentity();
      return;
    }
    setDone(typeof said === "string" ? said : said(result.data));
    then?.(result.data);
    onChanged();
  }
  const base = `/api/identity/people/${encodeURIComponent(person.id)}`;
  const saveProfile = () => void act(() => identityPatch(base, { profileId: choice }), t("identity.people.saved"), () => setChoice(null));
  const editable = changeable && person.state !== "invited";
  const setState = (state: "active" | "disabled") => void act(() => identityPatch(base, { state }), t("identity.people.saved"));
  const name = person.name || person.email;
  const questions = {
    disable: { title: t("identity.people.disableTitle", { name }), body: t("identity.people.disableBody"), label: t("identity.people.disable"), run: () => setState("disabled") },
    signOut: { title: t("identity.people.signOutTitle", { name }), body: t("identity.people.signOutBody"), label: t("identity.people.signOut"), run: () => void act(() => identityPost(`${base}/sign-out`), t("identity.people.signedOut")) },
    requireChange: { title: t("identity.people.requireChangeTitle", { name }), body: t("identity.people.requireChangeBody"), label: t("identity.people.requireChange"), run: () => void act(() => identityPost(`${base}/require-password-change`), t("identity.people.willChange")) },
  };
  const question = confirming ? questions[confirming] : null;
  return (
    <SettingsDialog title={person.name || person.email} onClose={onClose} footer={editable
      ? <><button type="button" className={`${smallButton} ui-button-ghost`} onClick={onClose}>{t("common.cancel")}</button><button type="button" className={`${smallButton} ui-button-primary`} disabled={!changed} onClick={saveProfile}>{t("identity.people.saveProfile")}</button></>
      : <button type="button" className={`${smallButton} ui-button-primary`} onClick={onClose}>{t("common.close")}</button>}>
      <p className="break-all text-[13px] text-ink-secondary" dir="auto">{person.email}{person.locked && <> · <span className="text-warning">{t("identity.people.locked")}</span></>}</p>
      {!editable && (
        <p className="text-[13px] text-ink">{t("identity.people.profile")}: <span dir="auto">{profileLabel(current ?? person.profile)}</span></p>
      )}
      {!changeable && (
        <p className="text-[12px] text-ink-secondary">{owner ? t("identity.people.ownerNote") : self ? t("identity.people.selfNote") : t("identity.people.readOnly")}</p>
      )}
      {editable && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="person-profile" className="text-[12px] font-medium text-ink-secondary">{t("identity.people.profile")}</label>
            <Select id="person-profile" data-person-profile="" value={choice ?? person.profile?.id ?? ""} aria-describedby={changed ? "person-profile-effect" : undefined}
              onChange={(event) => { setDone(null); setChoice(event.target.value); }}>
              {!person.profile && <option value="" disabled>{profileLabel(null)}</option>}
              {profiles.filter((profile) => profile.assignable || profile.id === person.profile?.id).map((profile) => <option key={profile.id} value={profile.id}>{profileLabel(profile)}</option>)}
            </Select>
            {changed && <p id="person-profile-effect" className="text-[12px] text-ink-secondary">{t(asksCode ? "identity.people.effectCode" : "identity.people.effect", { name: person.name || person.email })}</p>}
          </div>
          {byProfile && next ? (
            <div className="flex flex-col gap-1">
              <span className="text-[12px] font-medium text-ink-secondary">{t("identity.people.codeRule")}</span>
              <p className="flex items-center gap-1 text-[13px] text-ink"><Lock size={12} aria-hidden="true" />{t("identity.people.codeByProfile", { profile: profileLabel(next) })}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <label htmlFor="person-mfa" className="text-[12px] font-medium text-ink-secondary">{t("identity.people.codeRule")}</label>
              <Select id="person-mfa" value={person.mfaException} onChange={(event) => void act(() => identityPatch(base, { mfaException: event.target.value as MfaException }), t("identity.people.saved"))}>
                <option value="follow">{t("identity.people.codeFollow")}</option>
                <option value="always">{t("identity.people.codeAlways")}</option>
                <option value="never">{t("identity.people.codeNever")}</option>
              </Select>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {person.locked && <button type="button" className={smallButton} onClick={() => void act(() => identityPost(`${base}/unlock`), t("identity.people.unlocked"))}>{t("identity.people.unlock")}</button>}
            <button type="button" className={smallButton} onClick={() => setConfirming("requireChange")}>{t("identity.people.requireChange")}</button>
            <button type="button" className={smallButton} onClick={() => void act(() => identityPost<{ link?: string }>(`${base}/reset-link`), (data) => data.link ? t("identity.people.resetMade") : t("identity.people.resetSent", { email: person.email }), (data) => setLink(data.link ?? null))}>{t("identity.people.resetLink")}</button>
            <button type="button" className={smallButton} onClick={() => setConfirming("signOut")}>{t("identity.people.signOut")}</button>
            <button type="button" data-danger="" className={`${smallButton} !text-danger`} onClick={() => person.state === "disabled" ? setState("active") : setConfirming("disable")}>
              {person.state === "disabled" ? t("identity.people.enable") : t("identity.people.disable")}
            </button>
          </div>
        </div>
      )}
      {link && <LinkLine link={link} label={t("identity.people.resetUnsent")} />}
      {done && <p role="status" className="text-[12px] text-ink-secondary">{done}</p>}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      <ConfirmDialog open={question !== null} title={question?.title ?? ""} body={question?.body} confirmLabel={question?.label ?? ""}
        onCancel={() => setConfirming(null)} onConfirm={() => { setConfirming(null); question?.run(); }} />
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
  const [cancelling, setCancelling] = useState<PersonInfo | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const load = useCallback(async () => {
    setFailed(null);
    const result = await identityGet<{ people: PersonInfo[] }>("/api/identity/people");
    if (result.ok) setPeople(result.data.people); else setFailed(result.refusal.message);
    const given = await identityGet<{ profiles: ProfileInfo[] }>("/api/identity/profiles");
    if (given.ok) setProfiles(given.data.profiles);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const assignable = profiles.filter((profile) => profile.assignable);
  // Member is the default, unless whoever invites cannot give it.
  const invited = assignable.some((profile) => profile.id === profileId) ? profileId : assignable[0]?.id ?? profileId;
  const searchable = (people?.length ?? 0) >= SEARCH_FROM;
  const wanted = searchable ? search.trim().toLocaleLowerCase() : "";
  const shown = people?.filter((person) => !wanted || `${person.name} ${person.email}`.toLocaleLowerCase().includes(wanted));
  async function invite(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    setInviteError(null); setLink(null);
    const result = await ask(() => identityPost<{ id: string; link: string }>("/api/identity/invites", { email: email.trim(), profileId: invited }));
    if (!result.ok) { setInviteError(result.refusal.message); return; }
    setEmail("");
    setLink(result.data.link);
    await load();
  }
  const resend = async (id: string) => {
    const result = await ask(() => identityPost<{ id: string; link: string }>(`/api/identity/invites/${encodeURIComponent(id)}/resend`));
    if (result.ok) setLink(result.data.link); else setInviteError(result.refusal.message);
  };
  const cancel = async (id: string) => {
    setCancelError(null);
    const result = await identityDelete(`/api/identity/invites/${encodeURIComponent(id)}`);
    if (!result.ok) setCancelError(result.refusal.message);
    await load();
  };

  const rows: DataListRow[] | undefined = shown?.map((person) => ({
    id: person.id,
    title: person.name || person.email,
    meta: person.name ? person.email : undefined,
    leading: profileInitials(person),
    badge: person.id === selfId ? <span className="rounded-full bg-inset px-2 text-[11px] text-ink-secondary">{t("identity.people.you")}</span> : undefined,
    columns: [profileLabel(person.profile), <PersonStatus person={person} />],
    ...(person.state === "invited"
      ? { actions: <><button type="button" className={smallButton} onClick={() => void resend(person.id)}>{t("identity.people.resend")}</button><button type="button" className={smallButton} onClick={() => setCancelling(person)}>{t("identity.people.cancelInvite")}</button></> }
      : { onOpen: () => setOpenId(person.id) }),
  }));
  const opened = people?.find((person) => person.id === openId) ?? null;
  return <>
    <SettingsGroup label={t("identity.people.invite")} block="invite">
      <Panel>
      <form onSubmit={(event) => void invite(event)} className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-2" noValidate>
        <TextField label={t("identity.field.email")} variant="email" value={email} onChange={setEmail} autoComplete="off" error={inviteError} className="min-w-0 sm:flex-1" />
        <div className="flex flex-col gap-1 sm:w-44">
          <label htmlFor="invite-role" className="text-[12px] font-medium text-ink-secondary">{t("identity.people.profile")}</label>
          <Select id="invite-role" value={invited} onChange={(event) => setProfileId(event.target.value)}>
            {assignable.map((profile) => <option key={profile.id} value={profile.id}>{profileLabel(profile)}</option>)}
          </Select>
        </div>
        <button type="submit" disabled={!email.trim()} className={`${smallButton} ui-button-primary min-h-11 sm:mt-[22px] sm:min-h-9`}>{t("identity.people.sendInvite")}</button>
      </form>
      {link && <LinkLine link={link} label={t("identity.people.inviteHelp")} />}
      </Panel>
    </SettingsGroup>
    <SettingsGroup label={t("settings.people.members")} block="members" footnote={t("identity.people.footnote")} actions={searchable
      ? <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t("identity.people.search")} placeholder={t("identity.people.search")} autoComplete="off" spellCheck={false} dir="auto"
          className="min-h-11 w-[min(240px,60vw)] rounded-md border border-ink/50 bg-inset px-3 text-[13px] text-ink outline-none focus:border-accent-border sm:min-h-8" />
      : undefined}>
      <SettingsRows>
        <DataList flush label={t("settings.people.members")} rows={rows} loading={!people && !failed} empty={wanted ? t("identity.people.noMatch") : t("identity.people.none")} />
        {cancelError && <p role="alert" className="px-4 py-3 text-[13px] text-danger">{cancelError}</p>}
        {failed && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <p role="alert" className="text-[13px] text-danger">{failed}</p>
            <button type="button" className={smallButton} onClick={() => void load()}>{t("common.tryAgain")}</button>
          </div>
        )}
      </SettingsRows>
    </SettingsGroup>
    {opened && <PersonPanel person={opened} profiles={profiles} self={opened.id === selfId} ask={ask} onClose={() => setOpenId(null)} onChanged={() => void load()} />}
    <ConfirmDialog open={cancelling !== null} title={t("identity.people.cancelInviteTitle", { name: cancelling?.name || cancelling?.email || "" })} body={t("identity.people.cancelInviteBody")}
      confirmLabel={t("identity.people.cancelInvite")} cancelLabel={t("identity.people.keepInvite")}
      onCancel={() => setCancelling(null)} onConfirm={() => { setCancelling(null); if (cancelling) void cancel(cancelling.id); }} />
    {dialog}
  </>;
}
