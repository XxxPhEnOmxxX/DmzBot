// What the server says the reader may do with a demand (2026-12-27-87). Nothing here works out a permission.
import { useState } from "react";

import type { DemandAction, DemandOpened } from "../../../../shared/demands";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Select } from "@/components/Select";
import { t } from "@/lib/i18n";

export interface Assignee { id: string; name: string }

const BUTTON = "rounded-full border border-hairline px-3 py-1.5 text-[13px] text-ink hover:bg-ink/[0.06] disabled:opacity-50 touch:py-2.5";
const FIELD = "w-full rounded-lg border border-hairline bg-transparent px-2 py-1.5 text-[13px] text-ink";

export function DemandActions({ demand, can, bots, pending, words, onWords, onAct }: {
  demand: DemandOpened;
  can: readonly DemandAction[];
  /** Whom it may be handed to: the server refuses one that cannot take it. */
  bots: readonly Assignee[];
  pending: boolean;
  /** The answer being typed. */
  words: string;
  onWords: (words: string) => void;
  onAct: (body: object) => void;
}) {
  const [cancelling, setCancelling] = useState(false);
  const may = (action: DemandAction) => can.includes(action);
  const act = (action: DemandAction, more: object = {}) => onAct({ action, version: demand.version, ...more });
  const button = (label: string, press: () => void, off = false) =>
    <button type="button" className={BUTTON} disabled={pending || off} onClick={press}>{label}</button>;
  return <div className="flex flex-col gap-2">
    {may("authorize") && demand.asks?.map((ask) => <div key={ask.id} className="flex flex-col gap-1.5 rounded-lg bg-ink/[0.04] p-2">
      <p className="break-words text-[13px] text-ink">{t("studio.demands.asks", { what: ask.target ? `${ask.tool} · ${ask.target}` : ask.tool })}</p>
      <div className="flex flex-wrap gap-1.5">
        {button(t("studio.demands.authorize"), () => act("authorize", { answer: "yes", ask: ask.id }))}
        {button(t("studio.demands.refuse"), () => act("authorize", { answer: "no", ask: ask.id }))}
      </div>
    </div>)}
    {may("answer") && <div className="flex flex-col gap-1.5">
      <textarea className={FIELD} rows={2} maxLength={400} value={words} onChange={(event) => onWords(event.target.value)} aria-label={t("studio.demands.answerLabel")} placeholder={t("studio.demands.answerLabel")} />
      <div>{button(t("studio.demands.answer"), () => act("answer", { text: words.trim() }), !words.trim())}</div>
    </div>}
    {may("assign") && bots.length > 0 && <Select className="w-full" disabled={pending} value="" aria-label={t("studio.demands.assign")}
      onChange={(event) => { if (event.target.value) act("assign", { to: event.target.value }); }}>
      <option value="">{t("studio.demands.assign")}</option>
      {bots.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </Select>}
    <div className="flex flex-wrap gap-1.5 empty:hidden">
      {may("take") && button(t("studio.demands.take"), () => act("take"))}
      {may("close") && button(t("studio.demands.finish"), () => act("close"))}
      {may("reopen") && button(t("studio.demands.reopen"), () => act("reopen"))}
      {may("cancel") && button(t("studio.demands.cancel"), () => setCancelling(true))}
    </div>
    <ConfirmDialog open={cancelling && may("cancel")} tone="danger" title={t("studio.demands.cancel")} body={t("studio.demands.cancelBody")}
      confirmLabel={t("studio.demands.cancel")} cancelLabel={t("studio.demands.keep")} onCancel={() => setCancelling(false)} onConfirm={() => { setCancelling(false); act("cancel"); }} />
  </div>;
}
