// The dialogs of a link (2026-12-13-14): the limits of one between two groups' bots, what was asked and answered over
// it (L10b), and, for any link, each request without its words (L12b). The server says who gets which.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { TextField } from "@/components/TextField";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { endName } from "@/lib/agent-links";
import { intlLocale, t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { LinkExchange, LinkLimit, LinkRequest, LinkView } from "../../../shared/agent-link-view";

function LinkDialog({ title, note, onClose, children }: { title: string; note: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalDialog(ref, onClose);
  // Above the team map's dialog of links, which sits at z-[60].
  return createPortal(
    <div className="ui-scrim fixed inset-0 z-[70] flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className="ui-modal flex max-h-full w-full max-w-[640px] flex-col text-ink shadow-2xl outline-none animate-pop-in motion-reduce:animate-none">
        <header className="flex items-start gap-3 px-5 pb-2 pt-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-[17px] font-semibold">{title}</h2>
            <p className="mt-1 text-[12px] text-ink-secondary">{note}</p>
          </div>
          <button type="button" className="ui-icon-button" aria-label={t("common.close")} title={t("common.close")} onClick={onClose}><X size={16} aria-hidden="true" /></button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

const ABILITIES = ["ask", "work", "notify"] as const;

/** The terms of a link between two groups' bots, to be changed. */
export function LimitForm({ link, onClose, onSave }: { link: LinkView; onClose: () => void; onSave: (change: LinkLimit) => void }) {
  const [can, setCan] = useState(link.can);
  const [rounds, setRounds] = useState("");
  const [days, setDays] = useState("");
  const whole = (value: string, most: number) => value === "" || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= most);
  const change: LinkLimit = {
    ...(can.length === link.can.length && can.every((one) => link.can.includes(one)) ? {} : { can }),
    ...(rounds === "" ? {} : { rounds: Number(rounds) }),
    ...(days === "" ? {} : { days: Number(days) }),
  };
  const ready = can.length > 0 && whole(rounds, 100) && whole(days, 3650) && Object.keys(change).length > 0;
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (ready) onSave(change); }}>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
        <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("agentLinks.limitCan")}</legend>
        {ABILITIES.map((ability) => (
          <label key={ability} className="flex min-h-[36px] items-center gap-2 text-[13px]">
            <input type="checkbox" checked={can.includes(ability)}
              onChange={() => setCan(can.includes(ability) ? can.filter((one) => one !== ability) : ABILITIES.filter((one) => one === ability || can.includes(one)))} />
            {t(`agentLinks.can.${ability}` as const)}
          </label>
        ))}
      </fieldset>
      <TextField label={t("agentLinks.limitRounds")} help={t("agentLinks.limitKeep")} value={rounds} onChange={setRounds} maxLength={3} />
      <TextField label={t("agentLinks.limitDays")} help={t("agentLinks.limitKeep")} value={days} onChange={setDays} maxLength={4} />
      <div className="flex justify-end gap-2">
        <button type="button" className="ui-button ui-button-md rounded-full" onClick={onClose}>{t("common.cancel")}</button>
        <button type="submit" className="ui-button ui-button-md ui-button-primary rounded-full" disabled={!ready}>{t("common.save")}</button>
      </div>
    </form>
  );
}

export function LimitDialog(props: { link: LinkView; onClose: () => void; onSave: (change: LinkLimit) => void }) {
  return <LinkDialog title={t("agentLinks.limit")} note={`${endName(props.link.from)} → ${endName(props.link.to)}`} onClose={props.onClose}><LimitForm {...props} /></LinkDialog>;
}

/** A list the server gives one reader of one link: read on opening, with its waiting, failed and empty states. */
function ReadList<T>({ link, path, field, empty, failedWords, row }: {
  link: LinkView; path: string; field: string; empty: string; failedWords: string; row: (entry: T) => ReactNode;
}) {
  const [entries, setEntries] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    void api<Record<string, T[]>>(`/api/agent-links/${link.id}/${path}`).then((got) => setEntries(got[field]!), () => setFailed(true));
  }, [link.id, path, field]);
  useEffect(load, [load]);
  return (
    <>
      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-[13px] text-danger">
          <span className="min-w-0 flex-1">{failedWords}</span>
          <button type="button" className="ui-button ui-button-sm" onClick={load}>{t("common.tryAgain")}</button>
        </div>
      )}
      {!failed && !entries && <p role="status" className="text-[13px] text-ink-secondary">{t("common.checking")}</p>}
      {entries?.length === 0 && <p className="text-[13px] text-ink-secondary">{empty}</p>}
      {entries && entries.length > 0 && (
        <ol className="flex flex-col gap-3">
          {entries.map((entry, index) => <li key={index} className="flex flex-col gap-1 rounded-md border border-hairline/50 p-3 text-[13px]">{row(entry)}</li>)}
        </ol>
      )}
    </>
  );
}

function When({ at }: { at: number }) {
  return <time className="text-[12px] text-ink-tertiary" dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" })}</time>;
}

export function ExchangeList({ link }: { link: LinkView }) {
  return (
    <ReadList<LinkExchange> link={link} path="exchange" field="entries" empty={t("agentLinks.exchangeEmpty")} failedWords={t("agentLinks.exchangeFailed")} row={(entry) => (
        <>
          <When at={entry.at} />
          <p className="text-[12px] font-medium text-ink-secondary">{t("agentLinks.exchangeRequest")}</p>
          <p className="whitespace-pre-wrap break-words" dir="auto">{entry.request}</p>
          <p className="mt-1 text-[12px] font-medium text-ink-secondary">{t("agentLinks.exchangeAnswer")}</p>
          <p className={entry.answer ? "whitespace-pre-wrap break-words" : "text-ink-tertiary"} dir="auto">{entry.answer ?? t("agentLinks.exchangeNone")}</p>
        </>
      )} />
  );
}

export function ExchangeDialog({ link, onClose }: { link: LinkView; onClose: () => void }) {
  return <LinkDialog title={t("agentLinks.exchange")} note={t("agentLinks.groupReaders")} onClose={onClose}><ExchangeList link={link} /></LinkDialog>;
}

const STATE = { running: "agentLinks.request.running", answered: "agentLinks.request.answered", unanswered: "agentLinks.request.unanswered" } as const;
const DID = { sent: ["agentLinks.did.sent.one", "agentLinks.did.sent.other"], drafted: ["agentLinks.did.drafted.one", "agentLinks.did.drafted.other"], events: ["agentLinks.did.events.one", "agentLinks.did.events.other"], refused: ["agentLinks.did.refused.one", "agentLinks.did.refused.other"] } as const;
const did = (entry: LinkRequest) => (["sent", "drafted", "events", "refused"] as const)
  .flatMap((what) => { const count = entry[what]; return count ? [count === 1 ? t(DID[what][0]) : t(DID[what][1], { count })] : []; }).join(" · ");

export function HistoryList({ link }: { link: LinkView }) {
  return (
    <ReadList<LinkRequest> link={link} path="requests" field="requests" empty={t("agentLinks.historyEmpty")} failedWords={t("agentLinks.historyFailed")} row={(entry) => (
        <>
          <When at={entry.at} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words font-medium" dir="auto">{entry.from}</span>
            <span className="ui-chip">{t(STATE[entry.state])}</span>
          </div>
          {did(entry) && <p className="text-[12px] text-ink-secondary">{did(entry)}</p>}
        </>
      )} />
  );
}

export function HistoryDialog({ link, onClose }: { link: LinkView; onClose: () => void }) {
  return <LinkDialog title={t("agentLinks.history")} note={t("agentLinks.historyNote")} onClose={onClose}><HistoryList link={link} /></LinkDialog>;
}

/** The files a shared bot's link releases, to who manages the bot; releasing one is said to the bot. */
export function FilesList({ link, onDrop }: { link: LinkView; onDrop: (dropFile: { at: number; name: string }) => void }) {
  return (
    <ul className="flex flex-col divide-y divide-hairline">
      {(link.files ?? []).map((name, at) => (
        <li key={`${at}:${name}`} className="flex min-h-[44px] items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px]" title={name}>{name}</span>
          <button type="button" className="ui-icon-button" aria-label={t("agentLinks.dropFile", { name })} title={t("agentLinks.dropFile", { name })} onClick={() => onDrop({ at, name })}><X size={16} aria-hidden="true" /></button>
        </li>
      ))}
    </ul>
  );
}

export function FilesDialog({ link, onClose, onDrop }: { link: LinkView; onClose: () => void; onDrop: (dropFile: { at: number; name: string }) => void }) {
  return <LinkDialog title={t("agentLinks.files")} note={t("agentLinks.filesNote")} onClose={onClose}><FilesList link={link} onDrop={onDrop} /></LinkDialog>;
}
