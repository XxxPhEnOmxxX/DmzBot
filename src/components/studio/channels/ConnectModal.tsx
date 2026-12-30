import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { t } from "@/lib/i18n";
import { codeUntil } from "@/lib/pairing-time";
import type { LocaleKey } from "@/locales";
import { api } from "@/state/api";
import type { MessengerView } from "../../../../shared/messengers";
import { LoadFailed, Loading } from "../../LoadFailed";
import { TextField } from "../../TextField";
import { NodeModal } from "../open/NodeModal";
import { useKinds, type ChannelSetup } from "./use-channels";

/** As `GET /api/messengers/<id>/pairing` answers. */
interface Pairing { state: string; step: { show: "qr" | "code"; value: string; until: number } | null }

const NOTE = "text-[13px] leading-[18px] text-ink-secondary";
const BUTTON = "ui-button touch:min-h-11";
/** What is typed comes with a name for people; a field nobody named here shows its own. */
const LABELS: Readonly<Record<string, LocaleKey>> = {
  token: "studio.connect.field.token", appSecret: "studio.connect.field.appSecret", phone: "studio.connect.field.phone", phoneNumberId: "studio.connect.field.phoneNumberId",
  accountId: "studio.connect.field.accountId", pin: "studio.connect.field.pin", key: "studio.connect.field.key", waitSeconds: "studio.connect.field.waitSeconds",
  perHour: "studio.connect.field.perHour", newPerDay: "studio.connect.field.newPerDay", warmDays: "studio.connect.field.warmDays",
};
const ENDED: Readonly<Record<string, LocaleKey>> = {
  banned: "studio.connect.ended.banned", "signed-out": "studio.connect.ended.signedOut", credentials: "studio.connect.ended.credentials", "in-use": "studio.connect.ended.inUse", unpaired: "studio.connect.ended.unpaired",
};
const labelOf = (name: string) => (LABELS[name] ? t(LABELS[name]) : name);

/** Connects one channel: what its kind asks for, the pairing where there is one, and how it ended. A secret is only ever
 * typed: it is emptied as soon as it is sent. `every`: how often the pairing is read. */
export function ConnectModal({ channel, onClose, changed, every = 2_000 }: { channel: MessengerView; onClose: () => void; changed: () => void; every?: number }) {
  const { kinds, failed, again } = useKinds(channel.manages);
  const setup = kinds?.find((one) => one.kind === channel.kind)?.fields;
  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.connect.title", { channel: channel.name }),
    body: !channel.manages ? <p>{t("studio.connect.notYours")}</p>
      : !kinds ? failed ? <LoadFailed onRetry={again} /> : <Loading />
      : !setup ? <p>{t("studio.connect.unknownKind")}</p>
      : <Steps channel={channel} setup={setup} changed={changed} onClose={onClose} every={every} />,
  }]} />;
}

function Steps({ channel, setup, changed, onClose, every }: { channel: MessengerView; setup: readonly ChannelSetup[]; changed: () => void; onClose: () => void; every: number }) {
  const base = `/api/messengers/${channel.id}`;
  const [asking, setAsking] = useState(!channel.on), [revision, setRevision] = useState(channel.revision);
  const [typed, setTyped] = useState<Record<string, string>>(() => ({ ...channel.settings }));
  const [refused, setRefused] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [pairing, setPairing] = useState<Pairing | null>(null), [unread, setUnread] = useState(false), [tries, setTries] = useState(0);
  const shown = useRef<string | null>(null), [renewed, setRenewed] = useState(false), running = useRef(false);
  const told = useRef(changed);
  told.current = changed;

  useEffect(() => {
    if (asking) return;
    let left = false, timer = 0;
    const read = () => api<Pairing>(`${base}/pairing`, { background: true }).then((now) => {
      if (left) return;
      const value = now.step?.value ?? null;
      if (value && shown.current && value !== shown.current) setRenewed(true);
      shown.current = value;
      setPairing(now); setUnread(false);
      if (now.state === "on" || now.state === "refused" || now.state === "off") told.current();
      else timer = window.setTimeout(read, every);
    }, () => { if (!left) setUnread(true); });
    void read();
    return () => { left = true; window.clearTimeout(timer); };
  }, [asking, base, every, tries]);

  const send = useCallback(async (fields: Record<string, string>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true); setRefused(null);
    const secrets = setup.filter((field) => field.secret).map((field) => field.name);
    setTyped((held) => Object.fromEntries(Object.entries(held).filter(([name]) => !secrets.includes(name))));
    try {
      const now = await api<MessengerView>(`${base}/connect`, { method: "POST", body: JSON.stringify({ revision, fields }) });
      setRevision(now.revision);
      shown.current = null; setRenewed(false); setPairing(null); setUnread(false); setAsking(false); setTries((count) => count + 1);
      told.current();
    } catch (error) {
      setRefused((error as Error).message);
      setAsking(true);
    }
    running.current = false;
    setBusy(false);
  }, [base, revision, setup]);

  const alert = refused && <p role="alert" className="pb-3 text-[13px] text-danger">{refused}</p>;

  if (asking) {
    // A secret the channel already has may stay as it is.
    const kept = channel.on || channel.why !== undefined;
    const missing = setup.some((field) => !field.optional && !(typed[field.name] ?? "").trim() && !(field.secret && kept));
    const fields = () => Object.fromEntries(setup.flatMap(({ name, secret }) => {
      const value = (typed[name] ?? "").trim();
      return value || (!secret && channel.settings?.[name] !== undefined) ? [[name, value]] : [];
    }));
    return <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (!missing) void send(fields()); }}>
      {alert}
      {setup.map((field) => <TextField key={field.name} label={labelOf(field.name)} variant={field.secret ? "password" : "text"} autoComplete="off"
        help={field.secret && kept ? t("studio.connect.keeps") : field.optional ? t("studio.connect.optional") : undefined}
        value={typed[field.name] ?? ""} onChange={(value) => setTyped((held) => ({ ...held, [field.name]: value }))} />)}
      <div className="flex justify-end gap-2">
        <button type="submit" className={`${BUTTON} ui-button-primary`} disabled={busy || missing}>{t("studio.connect.connect")}</button>
      </div>
    </form>;
  }

  // The pairing says how the connection is doing; why it was refused comes with the channel, read again by then.
  const is = pairing?.state, step = is === "pairing" ? pairing!.step : null, why = channel.why;
  const spoken = unread ? "studio.connect.unread" : step ? (step.show === "qr" ? "studio.connect.spokenQr" : "studio.connect.spokenCode") : is === "on" ? "studio.connect.done" : is === "refused" ? (ENDED[why ?? ""] ?? "studio.connect.ended.other") : is === "down" ? "studio.channels.state.down" : "studio.connect.opening";
  const camera = setup.some((field) => field.name === "phone");

  return <div className="flex flex-col gap-3">
    {/* One region that stays, so that each change is read out; the QR itself is not. */}
    <p role="status" className="sr-only">{t(spoken)}{renewed && step?.show === "qr" ? ` ${t("studio.connect.renewed")}` : ""}</p>
    {alert}
    {unread ? <>
      <p>{t("studio.connect.unread")}</p>
      <div className="flex justify-end"><button type="button" className={BUTTON} onClick={() => { setUnread(false); setTries((count) => count + 1); }}>{t("common.tryAgain")}</button></div>
    </> : step ? <div className="flex flex-col items-center gap-3 text-center">
      <p>{t(channel.kind === "whatsapp-qr" ? "studio.connect.where.whatsapp" : "studio.connect.where.other")}</p>
      {step.show === "qr" ? <>
        {renewed && <p className="font-medium">{t("studio.connect.renewed")}</p>}
        {/* Black on white in every theme: a phone reads it that way. */}
        <div role="img" aria-label={t("studio.connect.qrLabel", { channel: channel.name })} className="rounded-lg bg-white p-4"><QRCodeSVG value={step.value} size={232} level="M" aria-hidden /></div>
      </> : <code dir="ltr" aria-label={t("studio.connect.codeLabel", { code: step.value.split("").join(" ") })} className="select-all text-[28px] tracking-[0.2em]">{step.value}</code>}
      <p className={NOTE}>{codeUntil(step.until)} {t(step.show === "qr" ? "studio.connect.keepQr" : "studio.connect.keepCode")}</p>
      {step.show === "qr" && camera && <button type="button" className={BUTTON} onClick={() => setAsking(true)}>{t("studio.connect.noCamera")}</button>}
    </div> : is === "on" ? <>
      <p className="py-6 text-center">{t("studio.connect.done")}</p>
      <div className="flex justify-end"><button type="button" className={`${BUTTON} ui-button-primary`} onClick={onClose}>{t("studio.connect.close")}</button></div>
    </> : is === "refused" || is === "off" ? <>
      <p>{t(is === "off" ? "studio.channels.state.off" : ENDED[why ?? ""] ?? "studio.connect.ended.other")}</p>
      {why !== "banned" && <div className="flex justify-end"><button type="button" className={`${BUTTON} ui-button-primary`} disabled={busy}
        onClick={() => (why === "credentials" || is === "off" ? setAsking(true) : void send({}))}>{t("studio.connect.startOver")}</button></div>}
    </> : <p className="py-10 text-center text-ink-secondary">{t(is === "down" ? "studio.channels.state.down" : "studio.connect.opening")}</p>}
  </div>;
}
