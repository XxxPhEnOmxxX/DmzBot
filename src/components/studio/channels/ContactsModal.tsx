import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { lastSeen } from "@/lib/pairing-time";
import { api } from "@/state/api";
import { TextField } from "../../TextField";
import { FieldNotice } from "../open/FieldNotice";
import { InlinePreview } from "../open/InlinePreview";
import { useStudioChanges } from "../use-studio-changes";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal, type ModalStep } from "../open/NodeModal";
import type { MessengerContactsPage, MessengerContactView } from "../../../../shared/messengers";

const NOTE = "text-[12px] leading-4 text-ink-secondary";
const BUTTON = "ui-button ui-button-sm touch:min-h-11";

/** As the server reads a number (server/messengers/operations.ts), which refuses it anyway: said here to mark the field. */
const fullPhone = (phone: string) => phone.trim().startsWith("+") && /^\+[1-9]\d{6,14}$/.test(`+${phone.replace(/[\s().-]/g, "").replace(/^\+/, "")}`);
const nothingHeld = () => () => {};

/** The people who wrote to a channel, and what who manages it may do with each. `registers`: its kind writes to a phone
 * that never wrote, so who manages it registers one (2026-12-27-98). */
export function ContactsModal({ channel, registers = false, onClose }: { channel: { id: string; name: string; manages: boolean }; registers?: boolean; onClose: () => void }) {
  const base = `/api/messengers/${channel.id}/contacts`;
  const [list, setList] = useState<MessengerContactsPage | null>(null), [failed, setFailed] = useState(false), [refused, setRefused] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<MessengerContactView | null>(null), [busy, setBusy] = useState(false);
  const running = useRef(false), turn = useRef(0);
  const [adding, setAdding] = useState(false), [name, setName] = useState(""), [phone, setPhone] = useState(""), [wrong, setWrong] = useState(false);
  const phoneField = useRef<HTMLInputElement>(null);
  const { asking, notice, change, apply, cancel, dismiss } = useStudioChanges({ hold: nothingHeld });

  /** `after`: the page that follows what is there; without it, from the start. */
  const load = useCallback(async (after?: string) => {
    const mine = (turn.current += 1);
    try {
      const read = await api<MessengerContactsPage>(after ? `${base}?after=${after}` : base);
      if (mine !== turn.current) return;
      setFailed(false);
      setList((held) => (after && held ? { contacts: [...held.contacts, ...read.contacts], next: read.next } : read));
    } catch {
      if (mine === turn.current) setFailed(true);
    }
  }, [base]);
  useEffect(() => { void load(); }, [load]);
  const registered = notice && !notice.failed ? notice.key : 0;
  useEffect(() => {
    if (!registered) return;
    setAdding(false); setName(""); setPhone("");
    void load();
  }, [registered, load]);
  const leaveForm = () => { cancel(); setAdding(false); setWrong(false); };
  /** A question is about what was typed: typing on gives it up. */
  const typed = (set: (value: string) => void) => (value: string) => { cancel(); dismiss(); setWrong(false); set(value); };
  const register = () => {
    if (!name.trim() || !phone.trim() || asking) return;
    if (!fullPhone(phone)) { dismiss(); setWrong(true); phoneField.current?.focus(); return; }
    change({ op: "add_contact", channel: channel.id, name: name.trim(), phone: phone.trim() }, { node: "add", text: t("studio.contacts.added") });
  };
  const said = notice && <FieldNotice key={notice.key} text={notice.text} failed={notice.failed} onDone={dismiss} />;

  /** These routes say why they refuse in `error`, already in the person's language. */
  async function act(method: "POST" | "DELETE", path: string, done?: () => void): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true); setRefused(null);
    try {
      await api(path, { method, ...(method === "POST" && { body: "{}" }) });
      done?.();
      await load();
    } catch (error) {
      setRefused((error as Error).message);
    }
    running.current = false;
    setBusy(false);
  }
  const nameOf = (one: MessengerContactView) => one.name ?? t("studio.contacts.unnamed");
  const alert = refused && <p role="alert" className="pb-2 text-[13px] text-danger">{refused}</p>;

  const row = (one: MessengerContactView) => {
    const admin = one.blocked.includes("admin");
    const about = [
      one.phoneEnd && t("studio.contacts.phone", { phone: one.phoneEnd }),
      one.person ? t("studio.contacts.linkedTo", { name: one.person.name }) : one.linked && t("studio.contacts.linked"),
      admin && t("studio.contacts.blocked"),
      one.blocked.includes("asked") && t("studio.contacts.asked"),
      one.barredBy && t("studio.contacts.byPhone"),
      one.nameSaid && t("studio.contacts.nameSaid"),
      one.lastAt === null ? t("studio.contacts.never") : lastSeen(one.lastAt),
    ].filter(Boolean).join(" · ");
    return <li key={one.id} data-contact={one.id} className="flex flex-wrap items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <span className="block truncate text-[13px]"><bdi>{nameOf(one)}</bdi></span>
        <span className={`block break-words ${NOTE}`}>{about}</span>
      </div>
      {channel.manages && <>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => void act("POST", `${base}/${one.id}/${admin ? "unblock" : "block"}`)}>{t(admin ? "studio.contacts.unblock" : "studio.contacts.block")}</button>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => { setRefused(null); setDeleting(one); }}>{t("studio.contacts.delete")}</button>
      </>}
    </li>;
  };

  const all: ModalStep = {
    title: t("studio.contacts.title", { channel: channel.name }),
    body: <>
      {alert}
      {channel.manages && registers && <button type="button" className={`${BUTTON} mb-2`} onClick={() => { dismiss(); setAdding(true); }}>{t("studio.contacts.add")}</button>}
      {!adding && said && <div className="pb-2">{said}</div>}
      {failed && <LoadFailed onRetry={() => void load()} className="pb-2" />}
      {!list ? !failed && <Loading /> : list.contacts.length === 0 ? <p className={NOTE}>{t("studio.contacts.none")}</p> : <ul className="divide-y divide-hairline">{list.contacts.map(row)}</ul>}
      {list?.next && <button type="button" className={`${BUTTON} mt-2`} onClick={() => void load(list.next!)}>{t("studio.contacts.more")}</button>}
    </>,
  };
  const confirm: ModalStep | null = deleting && {
    title: t("studio.contacts.deleteTitle", { name: nameOf(deleting) }),
    body: <>{alert}<p>{t("studio.contacts.deleteBody")}</p></>,
    foot: <>
      <button type="button" className={BUTTON} onClick={() => { setDeleting(null); setRefused(null); }}>{t("common.cancel")}</button>
      <button type="button" className={`${BUTTON} ui-button-primary`} disabled={busy} onClick={() => void act("DELETE", `${base}/${deleting.id}`, () => setDeleting(null))}>{t("studio.contacts.deleteYes")}</button>
    </>,
  };
  // A contact already there has nothing to say yes to. While there is a yes to give, its buttons are the only ones.
  const nothing = asking?.preview && !asking.preview.confirm, card = asking && !nothing;
  const form: ModalStep | null = adding && channel.manages ? {
    title: t("studio.contacts.add"),
    body: <form id="register-contact" noValidate className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); register(); }}>
      <TextField label={t("studio.contacts.name")} value={name} onChange={typed(setName)} maxLength={80} />
      <TextField ref={phoneField} label={t("studio.contacts.fullPhone")} help={t("studio.contacts.phoneExample")} value={phone} onChange={typed(setPhone)} maxLength={40} error={wrong ? t("server.messengers.refused.phone") : null} />
      {card && <InlinePreview title={t("studio.channels.changingChannel", { channel: channel.name })} preview={asking.preview} error={asking.error} sending={asking.sending} onApply={apply} onCancel={cancel} />}
      {nothing && <p role="status" className={NOTE}>{asking.preview!.lines.join(" ")}</p>}
      {said}
    </form>,
    foot: card ? undefined : <>
      <button type="button" className={BUTTON} onClick={leaveForm}>{t("common.cancel")}</button>
      <button type="submit" form="register-contact" className={`${BUTTON} ui-button-primary`} disabled={!name.trim() || !phone.trim() || Boolean(asking)}>{t("studio.contacts.addYes")}</button>
    </>,
  } : null;
  const over = confirm ?? form;
  return <NodeModal steps={over ? [all, over] : [all]} onBack={() => { setDeleting(null); setRefused(null); leaveForm(); }} onClose={onClose} />;
}
