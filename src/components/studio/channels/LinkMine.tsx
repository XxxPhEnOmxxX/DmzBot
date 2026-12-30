import { useCallback, useEffect, useRef, useState } from "react";
import { identityDelete, identityGet, identityPost, type Refusal, type Result } from "@/identity/identity-api";
import { LinkLine } from "@/identity/LinkLine";
import { useReauth } from "@/identity/ReauthDialog";
import { t } from "@/lib/i18n";
import { codeUntil } from "@/lib/pairing-time";
import { LoadFailed, Loading } from "../../LoadFailed";
import { TextField } from "../../TextField";

/** As `GET /api/me/messengers` answers. */
interface Waiting {
  id: string; channel: string; name: string | null; until: number; how: "code" | "invite" | "again"; by?: string;
  /** Who sent it; null while nobody has. */
  from: { name: string | null; phoneEnd: string | null } | null;
}
interface Offered { id: string; name: string; linked: boolean; again?: true; /** Asked for when the person was invited to the server. */ asked?: true }
interface Mine { codes: Waiting[]; channels: Offered[] }
interface Issued { id: string; code: string; link: string | null; until: number }

const BASE = "/api/me/messengers";
const NOTE = "text-[13px] leading-[18px] text-ink-secondary";
/** 44 px to touch (the Chefe, on the pairing captures). */
const BUTTON = "ui-button ui-button-sm touch:min-h-11";

/** A person's own accounts on the channels: asking for a code, and the yes or no to who sent one. `channel`: of that one alone.
 * `embedded`: inside something else, where it takes no room while there is nothing to offer. */
export function LinkMine({ channel, embedded }: { channel?: string; embedded?: boolean }) {
  const { ask, dialog } = useReauth();
  const [mine, setMine] = useState<Mine | null>(null), [failed, setFailed] = useState(false), [refused, setRefused] = useState<string | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null), [proving, setProving] = useState<string | null>(null), [emailCode, setEmailCode] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false), asked = useRef(0);

  const load = useCallback(async () => {
    const turn = (asked.current += 1), read = await identityGet<Mine>(BASE);
    if (turn !== asked.current) return;
    setFailed(!read.ok);
    if (read.ok) setMine(read.data);
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Nothing tells of a code sent from the phone: it is read again on coming back, and when one runs out.
  useEffect(() => {
    const again = () => void load();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [load]);
  useEffect(() => {
    const ends = mine?.codes.map((one) => one.until) ?? [];
    if (!ends.length) return;
    const timer = window.setTimeout(() => void load(), Math.max(1_000, Math.min(...ends) - Date.now() + 500));
    return () => window.clearTimeout(timer);
  }, [mine, load]);

  async function act<T>(run: () => Promise<Result<T>>, done?: (data: T) => void, failure?: (refusal: Refusal) => boolean): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true); setRefused(null);
    const result = await ask(run);
    if (result.ok) done?.(result.data);
    else if (!failure?.(result.refusal) && result.refusal.code !== "reauth_required") setRefused(result.refusal.message);
    await load();
    running.current = false;
    setBusy(false);
  }
  const confirm = (id: string) => act(
    () => identityPost(`${BASE}/codes/${id}/confirm`, proving === id ? { emailCode: emailCode.trim() } : {}),
    () => { setProving(null); setEmailCode(""); },
    (refusal) => {
      if (refusal.errorKey !== "serverError.messengers.emailFirst") return false;
      setProving(id); setEmailCode("");
      return true;
    },
  );
  const giveUp = (id: string) => act(() => identityDelete(`${BASE}/codes/${id}`), () => setProving(null));
  const link = (of: string) => act(() => identityPost<Issued>(`${BASE}/codes`, { channel: of }), setIssued);

  if (!mine) return failed ? <LoadFailed onRetry={() => void load()} className="p-3" /> : embedded ? null : <Loading className="p-3" />;
  const mineOf = (of: string) => channel === undefined || of === channel;
  const codes = mine.codes.filter((one) => mineOf(one.channel)), offered = mine.channels.filter((one) => mineOf(one.id)).toSorted((one, other) => Number(Boolean(other.asked)) - Number(Boolean(one.asked)));
  const shown = issued && codes.some((one) => one.id === issued.id && !one.from) ? issued : null;

  if (embedded && !failed && !refused && codes.length === 0 && offered.length === 0) return null;
  return <div className={`flex flex-col gap-3 p-3${embedded ? " border-t border-hairline" : ""}`}>
    {failed && <LoadFailed onRetry={() => void load()} />}
    {refused && <p role="alert" className="text-[13px] text-danger">{refused}</p>}
    {codes.length > 0 && <ul className="flex flex-col gap-3">{codes.map((one) => <li key={one.id} data-waiting={one.id} className="flex flex-col gap-2 rounded-lg bg-inset p-3">
      <p className="text-[13px] font-medium"><bdi>{one.name}</bdi></p>
      {one.from
        ? <p className="break-words text-[13px] leading-[18px]">{t(one.from.phoneEnd ? "studio.linkMine.fromPhone" : "studio.linkMine.from", { name: one.from.name ?? t("studio.linkMine.unnamed"), phone: one.from.phoneEnd ?? "" })}</p>
        : <p className={NOTE}>{t("studio.linkMine.notSent")}</p>}
      {one.by !== undefined && <p className={NOTE}>{t("studio.linkMine.invitedBy", { name: one.by })}</p>}
      {shown?.id === one.id && <div className="flex flex-col gap-2">
        <p className={NOTE}>{t("studio.linkMine.send")}</p>
        <code className="select-all text-[20px] tracking-wider" dir="ltr">{shown.code}</code>
        {shown.link && <LinkLine link={shown.link} label={t("studio.linkMine.open")} />}
      </div>}
      <p className={NOTE}>{t("studio.linkMine.passes")}</p>
      <p className={NOTE}>{codeUntil(one.until)}</p>
      {proving === one.id && <TextField label={t("studio.linkMine.emailCode")} variant="code" autoComplete="one-time-code" value={emailCode} onChange={setEmailCode} />}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BUTTON} disabled={busy} onClick={() => void giveUp(one.id)}>{t(one.from ? "studio.linkMine.refuse" : "studio.linkMine.giveUp")}</button>
        {one.from && <button type="button" className={`${BUTTON} ui-button-primary`} disabled={busy || (proving === one.id && !emailCode.trim())} onClick={() => void confirm(one.id)}>{t("studio.linkMine.confirm")}</button>}
      </div>
    </li>)}</ul>}
    {offered.length > 0 && <ul className="divide-y divide-hairline">{offered.map((one) => <li key={one.id} className="flex flex-wrap items-center gap-2 py-2">
      <span className="min-w-0 flex-1 truncate text-[13px]"><bdi>{one.name}</bdi></span>
      {one.linked && <span className={NOTE}>{t(one.again ? "studio.linkMine.again" : "studio.linkMine.linked")}</span>}
      {(!one.linked || one.again) && <button type="button" className={BUTTON} disabled={busy} onClick={() => void link(one.id)}>{t(one.asked ? "studio.linkMine.linkNow" : "studio.linkMine.link")}</button>}
    </li>)}</ul>}
    {codes.length === 0 && offered.length === 0 && <p className={NOTE}>{t("studio.linkMine.none")}</p>}
    {dialog}
  </div>;
}
