import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { t } from "@/lib/i18n";
import { codeUntil } from "@/lib/pairing-time";
import type { LocaleKey } from "@/locales";
import { useCopyFeedback } from "@/lib/copy-text";
import { api } from "@/state/api";
import { MESSENGER_KIND, type MessengerKindView, type MessengerPairing, type MessengerView, type RefusedBecause } from "../../../../shared/messengers";
import { LoadFailed, Loading } from "../../LoadFailed";
import { TextField } from "../../TextField";
import { NodeModal } from "../open/NodeModal";
import { kindText } from "./channel-words";
import { useKinds, type ChannelSetup } from "./use-channels";

const NOTE = "text-[13px] leading-[18px] text-ink-secondary";
const BUTTON = "ui-button touch:min-h-11";
/** What is typed comes with a name for people; a field nobody named here shows its own. */
const LABELS: Readonly<Record<string, LocaleKey>> = {
  token: "studio.connect.field.token", appSecret: "studio.connect.field.appSecret", phone: "studio.connect.field.phone", phoneNumberId: "studio.connect.field.phoneNumberId",
  accountId: "studio.connect.field.accountId", pin: "studio.connect.field.pin", key: "studio.connect.field.key", waitSeconds: "studio.connect.field.waitSeconds",
  perHour: "studio.connect.field.perHour", newPerDay: "studio.connect.field.newPerDay", warmDays: "studio.connect.field.warmDays",
};
const ENDED: Readonly<Record<RefusedBecause, LocaleKey>> = {
  banned: "studio.connect.ended.banned", "signed-out": "studio.connect.ended.signedOut", credentials: "studio.connect.ended.credentials", "in-use": "studio.connect.ended.inUse", unpaired: "studio.connect.ended.unpaired",
};
const labelOf = (kind: string, name: string) => kindText(kind, `field.${name}`) ?? (LABELS[name] ? t(LABELS[name]) : name);
const takes = (value: string, least: number) => /^\d{1,6}$/.test(value) && Number(value) >= least;
/** What is typed in a limit is not one it takes. */
const wrong = ({ limit }: ChannelSetup, value: string) => Boolean(limit && value && !takes(value, limit.least));
const loosened = ({ limit }: ChannelSetup, value: string) => Boolean(limit && takes(value, limit.least) && (limit.looser === "under" ? Number(value) < limit.usual : Number(value) > limit.usual));

function Warned({ children }: { children: string }) {
  return <p role="status" className="flex items-start gap-2 text-[13px] leading-[18px]"><TriangleAlert size={16} aria-hidden className="mt-px shrink-0 text-warning" />{children}</p>;
}

/** A value to be pasted into the service's own dashboard. */
function Copyable({ label, value }: { label: string; value: string }) {
  const { state, copy } = useCopyFeedback(value);
  return <div className="flex flex-col gap-1">
    <span className={NOTE}>{label}</span>
    <code dir="ltr" className="select-all break-all rounded-lg bg-inset p-2 text-[12px]">{value}</code>
    <button type="button" aria-label={t("common.copy")} className={`${BUTTON} self-start`} onClick={copy}>{t(state === "copied" ? "studio.connect.copied" : state === "failed" ? "common.copyFailed" : "common.copy")}</button>
  </div>;
}

/** What is done in the service's dashboard before the credentials, for a kind that the service calls. */
function CallAddress({ base, said, onDone }: { base: string; said: string; onDone: () => void }) {
  const [call, setCall] = useState<{ url: string; token: string } | null>(null), [refused, setRefused] = useState<string | null>(null), [tries, setTries] = useState(0);
  useEffect(() => {
    let left = false;
    api<{ url: string; token: string }>(`${base}/call-address`).then((now) => { if (!left) { setCall(now); setRefused(null); } }, (error: Error) => { if (!left) setRefused(error.message); });
    return () => { left = true; };
  }, [base, tries]);
  if (refused) return <><p role="alert" className="pb-3 text-danger">{refused}</p><button type="button" className={BUTTON} onClick={() => setTries((count) => count + 1)}>{t("common.tryAgain")}</button></>;
  if (!call) return <Loading />;
  return <div className="flex flex-col gap-3">
    <p>{said}</p>
    <Copyable label={t("studio.connect.callAddress")} value={call.url} />
    <Copyable label={t("studio.connect.callToken")} value={call.token} />
    <div className="flex justify-end"><button type="button" className={`${BUTTON} ui-button-primary`} onClick={onDone}>{t("studio.connect.continue")}</button></div>
  </div>;
}

/** Connects one channel: what its kind asks for, the pairing where there is one, and how it ended. A secret is only ever
 * typed: it is emptied as soon as it is sent. `every`: how often the pairing is read. */
export function ConnectModal({ channel, onClose, changed, every = 2_000 }: { channel: MessengerView; onClose: () => void; changed: () => void; every?: number }) {
  const { kinds, failed, again } = useKinds(channel.manages);
  const kind = kinds?.find((one) => one.kind === channel.kind);
  return <NodeModal onClose={onClose} steps={[{
    title: t("studio.connect.title", { channel: channel.name }),
    body: !channel.manages ? <p>{t("studio.connect.notYours")}</p>
      : !kinds ? failed ? <LoadFailed onRetry={again} /> : <Loading />
      : !kind ? <p>{t("studio.connect.unknownKind")}</p>
      : <Steps channel={channel} kind={kind} changed={changed} onClose={onClose} every={every} />,
  }]} />;
}

function Steps({ channel, kind, changed, onClose, every }: { channel: MessengerView; kind: MessengerKindView; changed: () => void; onClose: () => void; every: number }) {
  const base = `/api/messengers/${channel.id}`, setup = kind.fields, risky = Boolean(kind.risky);
  const [asking, setAsking] = useState(!channel.on), [revision, setRevision] = useState(channel.revision);
  const [typed, setTyped] = useState<Record<string, string>>(() => ({ ...channel.settings }));
  const [refused, setRefused] = useState<string | null>(null), [busy, setBusy] = useState(false);
  // Accepted for one pairing, and asked again for the next.
  const [accepted, setAccepted] = useState(false), limitsId = useId();
  const [opened, setOpened] = useState(() => setup.some(({ name, limit }) => limit && channel.settings?.[name] !== undefined && channel.settings[name] !== String(limit.usual)));
  // As the channel reads once the connection settled: why it was refused, and what the account is called.
  const [read, setRead] = useState<MessengerView | null>(null);
  const [pairing, setPairing] = useState<MessengerPairing | null>(null), [unread, setUnread] = useState(false), [tries, setTries] = useState(0);
  const shown = useRef<string | null>(null), [renewed, setRenewed] = useState(false), running = useRef(false);
  // What comes before the credentials: to be read once, and the address until the channel is on.
  const before = kindText(channel.kind, "before"), callText = kindText(channel.kind, "address");
  const [stage, setStep] = useState<"before" | "address" | "fields">(() => (channel.on ? "fields" : before && channel.why === undefined ? "before" : callText ? "address" : "fields"));
  const told = useRef(changed);
  told.current = changed;

  useEffect(() => {
    if (asking) return;
    let left = false, timer = 0;
    const poll = () => api<MessengerPairing>(`${base}/pairing`, { background: true }).then((now) => {
      if (left) return;
      const value = now.step?.value ?? null;
      if (value && shown.current && value !== shown.current) setRenewed(true);
      shown.current = value;
      setPairing(now); setUnread(false);
      if (now.state === "on" || now.state === "refused" || now.state === "off") {
        told.current();
        api<MessengerView>(base, { background: true }).then((view) => { if (!left) setRead(view); }, () => {});
      } else timer = window.setTimeout(poll, every);
    }, () => { if (!left) setUnread(true); });
    void poll();
    return () => { left = true; window.clearTimeout(timer); };
  }, [asking, base, every, tries]);

  const send = useCallback(async (fields: Record<string, string>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true); setRefused(null);
    const secrets = setup.filter((field) => field.secret).map((field) => field.name);
    setTyped((held) => Object.fromEntries(Object.entries(held).filter(([name]) => !secrets.includes(name))));
    // Each request is a pairing of its own, and the next one is accepted again.
    setAccepted(false);
    try {
      const now = await api<MessengerView>(`${base}/connect`, { method: "POST", body: JSON.stringify({ revision, fields, ...(risky ? { accept: true } : {}) }) });
      setRevision(now.revision);
      shown.current = null; setRenewed(false); setPairing(null); setRead(null); setUnread(false); setAsking(false); setTries((count) => count + 1);
      told.current();
    } catch (error) {
      setRefused((error as Error).message);
      setAsking(true);
    }
    running.current = false;
    setBusy(false);
  }, [base, revision, risky, setup]);

  const alert = refused && <p role="alert" className="pb-3 text-[13px] text-danger">{refused}</p>;

  const ownBot = channel.links.some(({ to }) => "own" in to) ? kindText(channel.kind, "ownBot") : null;

  if (asking && stage === "before") return <div className="flex flex-col gap-3">
    <p>{before}</p>
    <div className="flex justify-end"><button type="button" className={`${BUTTON} ui-button-primary`} onClick={() => setStep(callText ? "address" : "fields")}>{t("studio.connect.continue")}</button></div>
  </div>;
  if (asking && stage === "address") return <CallAddress base={base} said={callText!} onDone={() => setStep("fields")} />;

  if (asking) {
    // A secret the channel already has may stay as it is.
    const kept = channel.on || channel.why !== undefined;
    const missing = setup.some((field) => !field.optional && !(typed[field.name] ?? "").trim() && !(field.secret && kept));
    const value = (name: string) => (typed[name] ?? "").trim();
    const invalid = setup.some((field) => wrong(field, value(field.name))), looser = setup.some((field) => loosened(field, value(field.name)));
    const fields = () => Object.fromEntries(setup.flatMap(({ name, secret }) => (value(name) || (!secret && channel.settings?.[name] !== undefined) ? [[name, value(name)]] : [])));
    const limits = setup.filter((field) => field.limit), how = kindText(channel.kind, "how"), note = kindText(channel.kind, "note"), risk = risky && kindText(channel.kind, "risk");
    const shown = opened || invalid, blocked = missing || invalid || (risky && !accepted);
    const input = (field: ChannelSetup) => <TextField key={field.name} label={labelOf(channel.kind, field.name)} variant={field.secret ? "password" : "text"} autoComplete="off"
      help={field.secret && kept && !field.forgotten ? t("studio.connect.keeps") : field.limit ? t("studio.connect.default", { value: field.limit.usual }) : kindText(channel.kind, `help.${field.name}`) ?? (field.optional ? t("studio.connect.optional") : undefined)}
      error={field.limit && wrong(field, value(field.name)) ? t("studio.connect.notANumber", { least: field.limit.least }) : null}
      value={typed[field.name] ?? ""} onChange={(next) => setTyped((held) => ({ ...held, [field.name]: next }))} />;
    return <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (!blocked) void send(fields()); }}>
      {alert}
      {how && <p>{how}</p>}
      {ownBot && <Warned>{ownBot}</Warned>}
      {risk && <Warned>{risk}</Warned>}
      {risky && <label className="flex items-start gap-2 text-[13px] leading-[18px] touch:items-center touch:min-h-11">
        <input type="checkbox" className="mt-0.5 shrink-0 accent-accent touch:mt-0" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />{kindText(channel.kind, "accept")}
      </label>}
      {setup.filter((field) => !field.limit).map(input)}
      {note && <p className={NOTE}>{note}</p>}
      {limits.length > 0 && <div className="flex flex-col gap-3">
        <button type="button" aria-expanded={shown} aria-controls={limitsId} onClick={() => setOpened(!shown)} className="flex items-center gap-1 self-start rounded-md text-[13px] text-ink-secondary hover:text-ink touch:min-h-11">
          <ChevronRight size={12} aria-hidden className={shown ? "rotate-90" : "rtl:-scale-x-100"} />{t("studio.connect.limits")}
        </button>
        <div id={limitsId} hidden={!shown} className={shown ? "flex flex-col gap-3" : undefined}>
          {limits.map((field) => <div key={field.name} className="flex flex-col gap-2">
            {input(field)}
            {loosened(field, value(field.name)) && <Warned>{kindText(channel.kind, "looser") ?? t("studio.connect.looser")}</Warned>}
          </div>)}
        </div>
      </div>}
      {!kind.simulated && <p className={NOTE}>{t("studio.connect.disk")}</p>}
      <div className="flex justify-end gap-2">
        <button type="submit" className={`${BUTTON} ui-button-primary`} disabled={busy || blocked}>{t(looser ? "studio.connect.anyway" : "studio.connect.connect")}</button>
      </div>
    </form>;
  }

  // The pairing says how the connection is doing; why it was refused comes with the channel, read again by then.
  const is = pairing?.state, step = is === "pairing" ? pairing!.step : null, why = read?.why ?? channel.why, address = read?.address ?? channel.address;
  const done = (address !== undefined && kindText(channel.kind, "connected", { address })) || t("studio.connect.done");
  const name = read?.accountName;
  const verified = name === undefined ? null : kindText(channel.kind, "verifiedName", { name }), number = address === undefined ? null : kindText(channel.kind, "number", { address });
  const ended = (why && (kindText(channel.kind, `refused.${why}`) ?? t(ENDED[why]))) || t("studio.connect.ended.other"), hint = why ? kindText(channel.kind, `hint.${why}`) : null;
  const again = () => { if (risky || why === "credentials" || is === "off") setAsking(true); else void send({}); };
  const spoken = unread ? t("studio.connect.unread") : step ? t(step.show === "qr" ? "studio.connect.spokenQr" : "studio.connect.spokenCode") : is === "on" ? done : is === "refused" ? ended : t(is === "down" ? "studio.channels.state.down" : "studio.connect.opening");
  const camera = setup.some((field) => field.name === "phone");

  return <div className="flex flex-col gap-3">
    {/* One region that stays, so that each change is read out; the QR itself is not. */}
    <p role="status" className="sr-only">{spoken}{renewed && step?.show === "qr" ? ` ${t("studio.connect.renewed")}` : ""}</p>
    {alert}
    {unread ? <>
      <p>{t("studio.connect.unread")}</p>
      <div className="flex justify-end"><button type="button" className={BUTTON} onClick={() => { setUnread(false); setTries((count) => count + 1); }}>{t("common.tryAgain")}</button></div>
    </> : step ? <div className="flex flex-col items-center gap-3 text-center">
      <p>{t(channel.kind === MESSENGER_KIND.whatsappQr ? "studio.connect.where.whatsapp" : "studio.connect.where.other")}</p>
      {step.show === "qr" ? <>
        {renewed && <p className="font-medium">{t("studio.connect.renewed")}</p>}
        {/* Black on white in every theme: a phone reads it that way. */}
        <div role="img" aria-label={t("studio.connect.qrLabel", { channel: channel.name })} className="rounded-lg bg-white p-4"><QRCodeSVG value={step.value} size={232} level="M" aria-hidden /></div>
      </> : <code dir="ltr" aria-label={t("studio.connect.codeLabel", { code: step.value.split("").join(" ") })} className="select-all text-[28px] tracking-[0.2em]">{step.value}</code>}
      <p className={NOTE}>{codeUntil(step.until)}. {t(step.show === "qr" ? "studio.connect.keepQr" : "studio.connect.keepCode")}</p>
      {step.show === "qr" && camera && <button type="button" className={BUTTON} onClick={() => setAsking(true)}>{t("studio.connect.noCamera")}</button>}
    </div> : is === "on" ? <>
      <div className="flex flex-col gap-1 py-6 text-center">
        <p>{done}</p>
        {verified && <p className="break-words">{verified}</p>}
        {number && <p className="whitespace-nowrap">{number}</p>}
      </div>
      <div className="flex justify-end"><button type="button" className={`${BUTTON} ui-button-primary`} onClick={onClose}>{t("studio.connect.close")}</button></div>
    </> : is === "refused" || is === "off" ? <>
      <p>{is === "off" ? t("studio.channels.state.off") : ended}</p>
      {is === "refused" && hint && <p className={NOTE}>{hint}</p>}
      {why !== "banned" && <div className="flex justify-end"><button type="button" className={`${BUTTON} ui-button-primary`} disabled={busy}
        onClick={again}>{t("studio.connect.startOver")}</button></div>}
    </> : <p className="py-10 text-center text-ink-secondary">{t(is === "down" ? "studio.channels.state.down" : "studio.connect.opening")}</p>}
  </div>;
}
