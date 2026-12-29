import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { identityGet, identityPost, type Refusal } from "@/identity/identity-api";
import { LinkLine } from "@/identity/LinkLine";
import { profileLabel } from "@/identity/profile-label";
import { useReauth } from "@/identity/ReauthDialog";
import { t } from "@/lib/i18n";
import { useOrgView } from "@/lib/use-org-view";
import type { Arrival, ProfileInfo } from "../../../../shared/identity/types";
import type { MessengerView } from "../../../../shared/messengers";
import type { OrgUnitView } from "../../../../shared/org";
import { Select } from "../../Select";
import { TextField } from "../../TextField";
import { NodeModal, type ModalStep } from "../open/NodeModal";

type Field = "email" | "profile" | "unit" | "role" | "channels";
interface Refused { field: Field | null; message: string; exists?: true }

/** Which field a refusal is about; what is of none is said over the buttons. */
function refusedBy({ errorKey = "", reason, message }: Refusal): Refused {
  const code = errorKey.replace("serverError.identity.", "");
  if (code === "exists") return { field: "email", message, exists: true };
  if (code === "email" || code === "domain") return { field: "email", message };
  if (code === "grant" || code === "above" || code === "missing") return { field: "profile", message };
  return { field: code.startsWith("arrival") && (reason === "unit" || reason === "role" || reason === "channels") ? reason : null, message };
}

/** The groups in the order of the tree, each with how deep it is. */
function inOrder(units: readonly OrgUnitView[]): { unit: OrgUnitView; level: number }[] {
  const known = new Set(units.map(({ id }) => id));
  const under = (parent: string | null, level: number): { unit: OrgUnitView; level: number }[] =>
    units.filter((one) => (one.parentId !== null && known.has(one.parentId) ? one.parentId : null) === parent).flatMap((unit) => [{ unit, level }, ...under(unit.id, level + 1)]);
  return under(null, 0);
}

/** Invites somebody, with the group and the channels they come in to. It says all that will be done, since sending it is
 * the yes to that and nothing is asked when they arrive. It offers only what this person may give; the server says so
 * again. `unit`: the group it was opened from. `personOf`: goes to whoever has that e-mail, when they are on the map. */
export function NewPersonModal({ unit: from, personOf, onClose }: { unit?: string; personOf?: (email: string) => (() => void) | undefined; onClose: () => void }) {
  const org = useOrgView(), { ask, dialog } = useReauth(), id = useId();
  const [profiles, setProfiles] = useState<ProfileInfo[]>(), [channels, setChannels] = useState<MessengerView[]>(), [unread, setUnread] = useState<string | null>(null);
  const load = useCallback(async () => {
    setUnread(null);
    const [given, seen] = await Promise.all([identityGet<{ profiles: ProfileInfo[] }>("/api/identity/profiles"), identityGet<{ channels: MessengerView[] }>("/api/messengers")]);
    if (given.ok) setProfiles(given.data.profiles.filter((one) => one.assignable));
    if (seen.ok) setChannels(seen.data.channels.filter((one) => one.on && one.manages && !one.own));
    const failed = given.ok ? seen : given;
    if (!failed.ok) setUnread(failed.refusal.message);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const units = useMemo(() => inOrder(org?.units ?? []).filter(({ unit }) => unit.manages), [org]);
  const [email, setEmail] = useState(""), [profileId, setProfileId] = useState("member"), [picked, setPicked] = useState<string | null>(from ?? null);
  const [responsible, setResponsible] = useState(false), [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false), [refused, setRefused] = useState<Refused | null>(null), [mailed, setMailed] = useState<{ email: string; link?: string } | null>(null), [leaving, setLeaving] = useState(false);

  const profile = profiles?.find((one) => one.id === profileId) ?? profiles?.[0], group = units.find(({ unit }) => unit.id === picked)?.unit;
  const role = responsible && org?.structure ? "responsible" as const : "member" as const, chosen = channels?.filter((one) => asked.has(one.id)) ?? [];
  const typed = email.trim() !== "" || asked.size > 0 || responsible || picked !== (from ?? null) || profileId !== "member";
  const change = (field: Field, work: () => void) => { work(); setRefused((held) => (held?.field === field || held?.field === null ? null : held)); };
  const leave = () => { if (sending) return; if (typed && !mailed) setLeaving(true); else onClose(); };

  const ready = email.trim() !== "" && profile !== undefined && channels !== undefined && org !== null && !sending;
  const send = async () => {
    if (!ready) return;
    const to = email.trim();
    const arrival: Arrival | null = group || chosen.length ? { ...(group && { unit: group.id, role }), ...(chosen.length && { channels: chosen.map((one) => one.id) }) } : null;
    setSending(true); setRefused(null);
    const result = await ask(() => identityPost<{ id: string; link?: string }>("/api/identity/invites", { email: to, profileId: profile.id, arrival }));
    setSending(false);
    if (result.ok) setMailed({ email: to, link: result.data.link }); else setRefused(refusedBy(result.refusal));
  };

  const wrong = (field: Field) => (refused?.field === field ? refused.message : null);
  const alert = (field: Field) => { const text = wrong(field); return text && <p id={`${id}-${field}-error`} role="alert" className="text-[12px] text-danger">{text}</p>; };
  const select = (field: Field, label: string, value: string, onChange: (value: string) => void, options: ReactNode) => <div className="flex min-w-0 flex-1 flex-col gap-1">
    <label htmlFor={`${id}-${field}`} className="text-[12px] font-medium text-ink-secondary">{label}</label>
    <Select id={`${id}-${field}`} value={value} onChange={(event) => change(field, () => onChange(event.target.value))} aria-invalid={wrong(field) ? true : undefined} aria-describedby={wrong(field) ? `${id}-${field}-error` : undefined}>{options}</Select>
    {alert(field)}
  </div>;
  const note = (text: string) => <p className="text-[13px] leading-[18px] text-ink-secondary">{text}</p>;
  const roleName = t(role === "responsible" ? "org.role.responsible" : "org.role.member"), known = refused?.exists ? personOf?.(email.trim()) : undefined;

  const form: ModalStep = {
    title: t("studio.newPerson"),
    body: <form id={`${id}-form`} noValidate className="flex flex-col gap-4 pt-1" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {unread && <div className="flex flex-wrap items-center gap-2"><p role="alert" className="text-[13px] text-danger">{unread}</p><button type="button" className="ui-button ui-button-sm" onClick={() => void load()}>{t("common.tryAgain")}</button></div>}
      <div className="flex flex-col items-start gap-2">
        <TextField className="w-full" label={t("identity.field.email")} variant="email" autoComplete="off" value={email} onChange={(next) => change("email", () => setEmail(next))} error={wrong("email")} />
        {known && <button type="button" className="ui-button ui-button-sm" onClick={() => { onClose(); known(); }}>{t("studio.newPerson.open")}</button>}
      </div>
      {select("profile", t("identity.people.profile"), profile?.id ?? "", setProfileId, profiles?.map((one) => <option key={one.id} value={one.id}>{profileLabel(one)}</option>))}
      {units.length > 0 && <div className="flex flex-col gap-2">
        <div className="flex gap-3 max-sm:flex-col">
          {select("unit", t("studio.newPerson.group"), group?.id ?? "", (next) => setPicked(next || null), <>
            <option value="">{t("studio.noUnit")}</option>
            {units.map(({ unit, level }) => <option key={unit.id} value={unit.id}>{`${"\u00a0\u00a0".repeat(level)}${unit.name}`}</option>)}
          </>)}
          {group && select("role", t("studio.newPerson.role"), role, (next) => setResponsible(next === "responsible"), <>
            <option value="member">{t("org.role.member")}</option>
            {org?.structure && <option value="responsible">{t("org.role.responsible")}</option>}
          </>)}
        </div>
        {group && note(t("studio.newPerson.groupGives", { group: group.name }))}
      </div>}
      {channels && channels.length > 0 && <fieldset className="flex flex-col gap-2" aria-describedby={wrong("channels") ? `${id}-channels-error` : undefined}>
        <legend className="mb-2 text-[12px] font-medium text-ink-secondary">{t("studio.family.personChannel")}</legend>
        <label className="flex items-start gap-2 text-[14px]"><input type="checkbox" checked disabled className="mt-1" /><span>{t("studio.channel.web")}<span className="block text-[12px] leading-4 text-ink-secondary">{t("studio.newPerson.web")}</span></span></label>
        {channels.map((one) => <label key={one.id} className="flex items-start gap-2 text-[14px] touch:min-h-10"><input type="checkbox" className="mt-1" checked={asked.has(one.id)} onChange={() => change("channels", () => setAsked((held) => {
          const next = new Set(held);
          if (!next.delete(one.id)) next.add(one.id);
          return next;
        }))} /><bdi className="min-w-0 break-words">{one.name}</bdi></label>)}
        {alert("channels")}
      </fieldset>}
      {email.trim() && profile && <div data-new-person-summary className="flex flex-col gap-1 rounded-lg bg-inset p-3 text-[13px] leading-[18px]">
        <p className="break-words">{t("studio.newPerson.comes", { email: email.trim(), profile: profileLabel(profile) })}</p>
        {group && <p className="break-words">{t("studio.newPerson.joins", { group: group.name, role: roleName })}</p>}
        {chosen.length > 0 && <p className="break-words">{t("studio.newPerson.invited", { channels: chosen.map((one) => one.name).join(", ") })}</p>}
        <p className="text-ink-secondary">{t("studio.newPerson.yes")}</p>
      </div>}
      {refused?.field === null && <p role="alert" className="text-[13px] text-danger">{refused.message}</p>}
    </form>,
    foot: <button type="submit" form={`${id}-form`} className="ui-button ui-button-primary" disabled={!ready}>{t("identity.people.sendInvite")}</button>,
  };
  const done: ModalStep | null = mailed && {
    title: t("studio.newPerson"),
    body: mailed.link ? <LinkLine link={mailed.link} label={t("identity.people.inviteUnsent")} /> : <p role="status">{t("identity.people.inviteSent", { email: mailed.email })}</p>,
    foot: <button type="button" className="ui-button ui-button-primary" onClick={onClose}>{t("common.done")}</button>,
  };
  const discard: ModalStep = {
    title: t("studio.newPerson.leave"), body: <p>{t("studio.newPerson.leaveBody")}</p>,
    foot: <>
      <button type="button" className="ui-button" onClick={() => setLeaving(false)}>{t("studio.newPerson.stay")}</button>
      <button type="button" className="ui-button ui-button-primary" onClick={onClose}>{t("studio.newPerson.drop")}</button>
    </>,
  };
  return <>
    <NodeModal steps={done ? [done] : leaving ? [form, discard] : [form]} onBack={() => setLeaving(false)} onClose={leave} />
    {dialog}
  </>;
}
