import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { lastSeen } from "@/lib/pairing-time";
import { api } from "@/state/api";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal, type ModalStep } from "../open/NodeModal";

/** As `GET /api/messengers/<id>/contacts` answers: who wrote, never what. */
interface Contact { id: string; name: string | null; phoneEnd: string | null; lastAt: number | null; linked: boolean; person: { name: string } | null; blocked: ("admin" | "asked")[]; barredBy?: "phone" }
interface Page { contacts: Contact[]; next: string | null }

const NOTE = "text-[12px] leading-4 text-ink-secondary";
const BUTTON = "ui-button ui-button-sm touch:min-h-11";

/** The people who wrote to a channel, and what who manages it may do with each. */
export function ContactsModal({ channel, onClose }: { channel: { id: string; name: string; manages: boolean }; onClose: () => void }) {
  const base = `/api/messengers/${channel.id}/contacts`;
  const [list, setList] = useState<Page | null>(null), [failed, setFailed] = useState(false), [refused, setRefused] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Contact | null>(null), [busy, setBusy] = useState(false);
  const running = useRef(false), turn = useRef(0);

  /** `after`: the page that follows what is there; without it, from the start. */
  const load = useCallback(async (after?: string) => {
    const mine = (turn.current += 1);
    try {
      const read = await api<Page>(after ? `${base}?after=${after}` : base);
      if (mine !== turn.current) return;
      setFailed(false);
      setList((held) => (after && held ? { contacts: [...held.contacts, ...read.contacts], next: read.next } : read));
    } catch {
      if (mine === turn.current) setFailed(true);
    }
  }, [base]);
  useEffect(() => { void load(); }, [load]);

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
  const nameOf = (one: Contact) => one.name ?? t("studio.contacts.unnamed");
  const alert = refused && <p role="alert" className="pb-2 text-[13px] text-danger">{refused}</p>;

  const row = (one: Contact) => {
    const admin = one.blocked.includes("admin");
    const said = [
      one.phoneEnd && t("studio.contacts.phone", { phone: one.phoneEnd }),
      one.person ? t("studio.contacts.linkedTo", { name: one.person.name }) : one.linked && t("studio.contacts.linked"),
      admin && t("studio.contacts.blocked"),
      one.blocked.includes("asked") && t("studio.contacts.asked"),
      one.barredBy && t("studio.contacts.byPhone"),
      one.lastAt === null ? t("studio.contacts.never") : lastSeen(one.lastAt),
    ].filter(Boolean).join(" · ");
    return <li key={one.id} data-contact={one.id} className="flex flex-wrap items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <span className="block truncate text-[13px]"><bdi>{nameOf(one)}</bdi></span>
        <span className={`block break-words ${NOTE}`}>{said}</span>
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
  return <NodeModal steps={confirm ? [all, confirm] : [all]} onBack={() => { setDeleting(null); setRefused(null); }} onClose={onClose} />;
}
