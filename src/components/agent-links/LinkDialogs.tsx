// The two dialogs of a link between two groups' bots (2026-12-13-14, L10b): its limits, and what was asked and answered
// over it, which the server gives only to the two groups' responsibles.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { TextField } from "@/components/TextField";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { endName } from "@/lib/agent-links";
import { intlLocale, t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { LinkExchange, LinkLimit, LinkView } from "../../../shared/agent-link-view";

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

export function LimitDialog({ link, onClose, onSave }: { link: LinkView; onClose: () => void; onSave: (change: LinkLimit) => void }) {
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
    <LinkDialog title={t("agentLinks.limit")} note={`${endName(link.from)} → ${endName(link.to)}`} onClose={onClose}>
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
    </LinkDialog>
  );
}

export function ExchangeDialog({ link, onClose }: { link: LinkView; onClose: () => void }) {
  const [entries, setEntries] = useState<LinkExchange[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    void api<{ entries: LinkExchange[] }>(`/api/agent-links/${link.id}/exchange`).then((got) => setEntries(got.entries), () => setFailed(true));
  }, [link.id]);
  useEffect(load, [load]);
  return (
    <LinkDialog title={t("agentLinks.exchange")} note={t("agentLinks.groupReaders")} onClose={onClose}>
      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-[13px] text-danger">
          <span className="min-w-0 flex-1">{t("agentLinks.exchangeFailed")}</span>
          <button type="button" className="ui-button ui-button-sm" onClick={load}>{t("common.tryAgain")}</button>
        </div>
      )}
      {!failed && !entries && <p role="status" className="text-[13px] text-ink-secondary">{t("common.checking")}</p>}
      {entries?.length === 0 && <p className="text-[13px] text-ink-secondary">{t("agentLinks.exchangeEmpty")}</p>}
      {entries && entries.length > 0 && (
        <ol className="flex flex-col gap-3">
          {entries.map((entry, index) => (
            <li key={index} className="flex flex-col gap-1 rounded-md border border-hairline/50 p-3 text-[13px]">
              <time className="text-[12px] text-ink-tertiary" dateTime={new Date(entry.at).toISOString()}>{new Date(entry.at).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" })}</time>
              <p className="text-[12px] font-medium text-ink-secondary">{t("agentLinks.exchangeRequest")}</p>
              <p className="whitespace-pre-wrap break-words" dir="auto">{entry.request}</p>
              <p className="mt-1 text-[12px] font-medium text-ink-secondary">{t("agentLinks.exchangeAnswer")}</p>
              <p className={entry.answer ? "whitespace-pre-wrap break-words" : "text-ink-tertiary"} dir="auto">{entry.answer ?? t("agentLinks.exchangeNone")}</p>
            </li>
          ))}
        </ol>
      )}
    </LinkDialog>
  );
}

/** The files a shared bot's link releases, to who manages the bot; releasing one is said to the bot. */
export function FilesDialog({ link, onClose, onDrop }: { link: LinkView; onClose: () => void; onDrop: (dropFile: { at: number; name: string }) => void }) {
  return (
    <LinkDialog title={t("agentLinks.files")} note={t("agentLinks.filesNote")} onClose={onClose}>
      <ul className="flex flex-col divide-y divide-hairline">
        {(link.files ?? []).map((name, at) => (
          <li key={`${at}:${name}`} className="flex min-h-[44px] items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[13px]" title={name}>{name}</span>
            <button type="button" className="ui-icon-button" aria-label={t("agentLinks.dropFile", { name })} title={t("agentLinks.dropFile", { name })} onClick={() => onDrop({ at, name })}><X size={16} aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
    </LinkDialog>
  );
}
