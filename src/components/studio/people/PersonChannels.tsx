import { useCallback, useEffect, useState, type ReactNode } from "react";
import { identityDelete, identityGet, identityPost, type Result } from "@/identity/identity-api";
import { useReauth } from "@/identity/ReauthDialog";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import type { MessengerView } from "../../../../shared/messengers";
import type { StudioItem } from "../../../../shared/studio";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal, type ModalStep } from "../open/NodeModal";
import { NodeRow } from "../open/NodeRow";

const SMALL = "ui-button ui-button-sm touch:min-h-11";
/** The part of one reading of the app's own routes, kept until it is asked again. */
function useRead<T>(path: string | null) {
  const [data, setData] = useState<T>(), [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (path === null) return;
    setFailed(false);
    const read = await identityGet<T>(path);
    if (read.ok) setData(read.data); else setFailed(true);
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  return { data, failed, load };
}

/** Sends a change, with the password asked again where the server wants it, and keeps what it refused. */
function useSend() {
  const { ask, dialog } = useReauth();
  const [refused, setRefused] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const send = async <T,>(run: () => Promise<Result<T>>, done: (data: T) => void) => {
    if (busy) return;
    setBusy(true); setRefused(null);
    const result = await ask(run);
    setBusy(false);
    if (result.ok) done(result.data);
    else if (result.refusal.code !== "reauth_required") setRefused(result.refusal.message);
  };
  return { send, busy, refused, clear: () => setRefused(null), dialog };
}

function Question({ title, body, yes, busy, refused, onYes, onClose }: { title: string; body: ReactNode; yes: string; busy: boolean; refused: string | null; onYes: () => void; onClose: () => void }) {
  return <NodeModal onClose={onClose} steps={[{ title, body: <><p>{body}</p><Refused words={refused} /></>,
    foot: <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={onYes}>{yes}</button> }]} />;
}

function Refused({ words }: { words: string | null }) {
  return words && <p role="alert" className="mt-3 text-[13px] text-danger">{words}</p>;
}

export function Said({ words }: { words: string }) {
  return <p role="status" className="px-3 py-1 text-[12px] leading-4 text-ink-secondary empty:hidden">{words}</p>;
}

export function Group({ label, children }: { label: string; children: ReactNode }) {
  return <div className="border-b border-hairline py-1 last:border-b-0">
    <h3 className="px-3 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">{label}</h3>
    {children}
  </div>;
}

/** To who administers channels: the links it may undo on them, and an invitation to one. */
export function Administered({ person, items, invite }: { person: string; items: readonly StudioItem[]; invite: boolean }) {
  const links = items.filter((one) => one.can.some(({ op, allowed }) => op === "unlink_from_channel" && allowed));
  const { data, failed, load } = useRead<{ channels: MessengerView[] }>(invite || links.length ? "/api/messengers" : null);
  const { send, busy, refused, clear, dialog } = useSend(), locale = useActiveLocale();
  const [undone, setUndone] = useState<ReadonlySet<string>>(new Set()), [said, setSaid] = useState("");
  const [undoing, setUndoing] = useState<{ channel: string; name: string } | null>(null);
  const [inviting, setInviting] = useState<{ to?: MessengerView; sent?: number } | null>(null);
  if (!invite && !links.length) return null;
  if (!data) return failed ? <LoadFailed onRetry={() => void load()} className="p-3" /> : <Loading className="p-3" />;

  const managed = invite ? data.channels.filter((one) => one.on && one.manages && !one.own) : [];
  const rows = links.map((one) => ({ channel: one.id.slice(one.id.lastIndexOf("/") + 1), name: one.name })).filter(({ channel }) => !undone.has(channel));
  const close = () => { setUndoing(null); setInviting(null); clear(); };
  const undo = ({ channel, name }: { channel: string; name: string }) => void send(
    () => identityDelete(`/api/messengers/${encodeURIComponent(channel)}/people/${encodeURIComponent(person)}`),
    () => { setUndone((before) => new Set(before).add(channel)); setSaid(t("studio.personOpen.undone", { channel: name })); close(); });
  const steps: ModalStep[] = [{ title: t("studio.personOpen.invite"), body: <ul>{managed.map((one) => <li key={one.id} className="py-1">
    <button type="button" className="ui-button w-full" onClick={() => { clear(); setInviting({ to: one }); }}><bdi>{one.name}</bdi></button></li>)}</ul> }];
  const to = inviting?.to;
  if (to) {
    steps.push({ title: to.name, body: <><p>{t("studio.personOpen.replaces")}</p>
      {inviting?.sent !== undefined && <p role="status" className="mt-3">{t("studio.personOpen.sent", { when: new Date(inviting.sent).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) })}</p>}<Refused words={refused} /></>,
      foot: inviting?.sent === undefined ? <button type="button" className="ui-button ui-button-primary" disabled={busy}
        onClick={() => void send(() => identityPost<{ until: number }>(`/api/messengers/${encodeURIComponent(to.id)}/invites`, { person }), ({ until }) => setInviting({ to, sent: until }))}>{t("studio.personOpen.send")}</button> : undefined });
  }

  if (!rows.length && !managed.length && !said) return null;
  return <>
    <Group label={t("studio.personOpen.channels")}>
      <ul className="divide-y divide-hairline">{rows.map((row) => <NodeRow key={row.channel} name={row.name} note={t("studio.personOpen.linked")}
        menu={<button type="button" className={SMALL} aria-label={t("studio.personOpen.undoOn", { channel: row.name })} onClick={() => { clear(); setUndoing(row); }}>{t("studio.personOpen.undo")}</button>} />)}</ul>
      {managed.length > 0 && <p className="px-3 py-2"><button type="button" className={SMALL} onClick={() => { clear(); setInviting({}); }}>{t("studio.personOpen.invite")}</button></p>}
      <Said words={said} />
    </Group>
    {undoing && <Question title={t("studio.personOpen.undoTitle", { channel: undoing.name })} yes={t("studio.personOpen.undo")} busy={busy} refused={refused}
      body={t(data.channels.find((one) => one.id === undoing.channel)?.kind === "telegram" ? "studio.personOpen.telegram" : "studio.personOpen.oneChannel")}
      onYes={() => undo(undoing)} onClose={close} />}
    {inviting && <NodeModal steps={steps} onBack={() => { clear(); setInviting({}); }} onClose={close} />}
    {dialog}
  </>;
}

/** As `GET /api/me/messengers` answers, of what is used here. */
interface Mine { linked: { id: string; name: string | null; channels: string[]; stopped?: string[] }[]; channels: { id: string; name: string; kind: string }[] }

/** The person's own channels, in one block: what still waits, the accounts that are linked, one a line with the channels it
 * serves (undone, or taking messages again where they asked to stop), and the web. `pending` is given how to have them read again. */
export function MyAccounts({ pending, web, onChanged }: { pending: (reload: () => void) => ReactNode; web: ReactNode; onChanged: () => void }) {
  const { data, failed, load } = useRead<Mine>("/api/me/messengers");
  const { send, busy, refused, clear, dialog } = useSend();
  const [said, setSaid] = useState(""), [undoing, setUndoing] = useState<Mine["linked"][number] | null>(null);
  // An account says the channels it is of by name; where it asked to stop is said by id.
  const named = (id: string) => data?.channels.find((one) => one.id === id)?.name ?? "";
  const telegram = (names: readonly string[]) => data?.channels.some((one) => one.kind === "telegram" && names.includes(one.name));
  const nameOf = (one: Mine["linked"][number]) => one.name ?? t("studio.personOpen.unnamed");
  const changed = (words: string) => { setSaid(words); setUndoing(null); void load(); onChanged(); };
  return <>
    <Group label={t("studio.personOpen.mine")}>
      {pending(() => void load())}
      {!data && failed && <LoadFailed onRetry={() => void load()} className="p-3" />}
      <ul className="divide-y divide-hairline">{data?.linked.map((one) => <NodeRow key={one.id} name={one.channels.join(", ") || nameOf(one)} note={one.channels.length ? nameOf(one) : undefined}
        menu={<button type="button" className={SMALL} aria-label={t("studio.personOpen.undoAccount", { name: nameOf(one) })} onClick={() => { clear(); setUndoing(one); }}>{t("studio.personOpen.undo")}</button>}
        below={one.stopped?.map((id) => <p key={id} className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[12px] leading-4 text-ink-secondary">
          <span>{t("studio.personOpen.stopped", { channel: named(id) })}</span>
          <button type="button" className={SMALL} disabled={busy} aria-label={t("studio.personOpen.again", { channel: named(id) })}
            onClick={() => void send(() => identityPost(`/api/me/messengers/${encodeURIComponent(one.id)}/return`, { channel: id }), () => changed(t("studio.personOpen.back")))}>{t("studio.personOpen.againShort")}</button>
        </p>)} />)}</ul>
      {!undoing && <div className="px-3"><Refused words={refused} /></div>}
      <Said words={said} />
      {web}
    </Group>
    {undoing && <Question title={t("studio.personOpen.undoAccountTitle", { name: nameOf(undoing) })} yes={t("studio.personOpen.undo")} busy={busy} refused={refused}
      body={t(telegram(undoing.channels) ? "studio.personOpen.telegramMine" : "studio.personOpen.oneChannel")}
      onYes={() => void send(() => identityDelete(`/api/me/messengers/${encodeURIComponent(undoing.id)}`), () => changed(t("studio.personOpen.undoneAccount", { name: nameOf(undoing) })))}
      onClose={() => { setUndoing(null); clear(); }} />}
    {dialog}
  </>;
}
