import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight, ExternalLink, Pencil } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { Switch } from "../../SettingsPrimitives";
import { ProposalStatus } from "../../bot-settings/ProposalStatus";
import { inputCls } from "../../bot-settings/field";
import { useCard, useCardDraft } from "./card-hold";

export interface CardRowProps {
  id: string;
  label: string;
  value?: ReactNode;
  /** Something about it that asks for attention. */
  mark?: string;
  /** Why it is held, or what goes with it. */
  note?: string;
  /** A bot that manages this one may propose it. */
  proposed?: boolean;
  /** Opens what changes it; left out, it is only read. */
  onEdit?: () => void;
  /** Opens it to be read. */
  onRead?: () => void;
  /** Leads to it, somewhere else on the page. */
  onOpen?: () => void;
  /** What changes it right here, in place of the value. */
  children?: ReactNode;
}

/** One thing about the bot: what it is now, changed here, and what came of the last change. */
export function CardRow({ id, label, value, mark, note, proposed = false, onEdit, onRead, onOpen, children }: CardRowProps) {
  const { bot, below, who } = useCard();
  return <div data-card-row={id} className="px-3 py-2">
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <div className="text-[12px] leading-4 text-ink-secondary">{label}</div>
        {children ?? (value !== undefined && <div className="mt-0.5 line-clamp-3 whitespace-pre-line break-words text-[13px] leading-[18px]"><bdi>{value}</bdi></div>)}
      </div>
      {onEdit && <RowButton window label={t("studio.card.editNamed", { name: label })} onClick={onEdit}><Pencil size={14} aria-hidden /></RowButton>}
      {onOpen && <RowButton label={t("studio.card.openNamed", { name: label })} onClick={onOpen}><ExternalLink size={14} aria-hidden className="rtl:-scale-x-100" /></RowButton>}
      {onRead && <RowButton window read label={label} onClick={onRead}><ChevronRight size={14} aria-hidden className="rtl:-scale-x-100" /></RowButton>}
    </div>
    {note && <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{note}</p>}
    {mark && <p className="mt-1 text-[12px] leading-4 text-warning">{mark}</p>}
    {proposed && who.edits && <ProposalStatus bot={bot} kind="lead" />}
    {below(id)}
  </div>;
}

function RowButton({ label, window, read, onClick, children }: { label: string; /** What a link to more than the row presses. */ window?: true; /** It changes nothing. */ read?: true; onClick: () => void; children: ReactNode }) {
  return <button type="button" data-card-window={window} data-card-read={read} onClick={onClick} aria-label={label} title={label} className="flex size-7 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10">{children}</button>;
}

/** A setting shared with the bot's window, with its own title and help, without the card it has there. */
export function CardSetting({ id, children }: { id: string; children: ReactNode }) {
  const { below } = useCard();
  return <div data-card-row={id} className="px-3 py-2 [&_.bg-card]:rounded-none [&_.bg-card]:bg-transparent [&_.bg-card]:p-0 [&_.text-\[15px\]]:text-[13px]">{children}{below(id)}</div>;
}

/** Something on or off, with what that means. */
export function CardSwitch({ id, label, help, checked, onChange }: { id: string; label: string; help: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const { below, saving } = useCard();
  return <div data-card-row={id} className="px-3 py-2">
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0"><div className="text-[13px] font-medium leading-[18px]">{label}</div><div className="text-[12px] leading-4 text-ink-secondary">{help}</div></div>
      <Switch checked={checked} aria-label={label} aria-disabled={saving(id) || undefined} onClick={() => onChange(!checked)} />
    </div>
    {below(id)}
  </div>;
}

/** A block is drawn only with a row for this person: `rows` leaves out the others. */
export function CardBlock({ id, title, rows }: { id: string; title: string; rows: readonly ReactNode[] }) {
  const own = rows.filter(Boolean), named = `card-${id}`;
  if (!own.length) return null;
  return <section data-card-block={id} aria-labelledby={named} className="border-t border-hairline py-2">
    <h3 id={named} className="px-3 pb-0.5 pt-1 text-[13px] font-semibold leading-[18px]">{title}</h3>
    {own}
  </section>;
}

/** A line or a few of text, changed in its place. What was typed stays as a draft until it is saved or given up. */
export function TextRow({ id, label, value, limit, long = false, required = false, onSaved, className }: {
  id: "name" | "title" | "description";
  label: string;
  value: string;
  limit: number;
  long?: boolean;
  required?: boolean;
  onSaved?: () => void;
  className?: string;
}) {
  const { who, save, saving } = useCard(), { field, draft, type, drop } = useCardDraft(id);
  const [editing, setEditing] = useState(false), row = useRef<HTMLDivElement>(null), opened = useRef(false), open = editing || draft !== null;
  const text = draft?.text ?? value, off = saving(id) || (required && !text.trim());
  useEffect(() => { if (opened.current) row.current?.querySelector<HTMLElement>(editing ? "input, textarea" : "button")?.focus({ preventScroll: true }); }, [editing]);
  const end = () => { opened.current = true; setEditing(false); };
  const keep = async () => {
    const next = text.trim();
    if (off) return;
    if (next === value) { drop(); end(); return; }
    if (await save({ [id]: next }, { at: id, said: t("common.saved"), draft: field })) { end(); onSaved?.(); }
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || imeComposing(event.nativeEvent) || (long && !event.metaKey && !event.ctrlKey)) return;
    event.preventDefault();
    void keep();
  };
  const shared = { "aria-label": label, maxLength: limit, value: text, dir: "auto", onKeyDown: keys, onChange: ({ target }: { target: { value: string } }) => type(target.value, value) } as const;
  return <div ref={row} className={className}>
    <CardRow id={id} label={label} proposed value={value || <span className="text-ink-tertiary">{t("studio.card.none")}</span>} onEdit={who.edits && !open ? () => { opened.current = true; setEditing(true); } : undefined}>
      {open && who.edits ? <div className="mt-1">
        {long ? <textarea {...shared} rows={4} className={cn(inputCls, "resize-y text-[13px] leading-[18px]")} /> : <input {...shared} className={cn(inputCls, "text-[13px]")} />}
        <div className="mt-1.5 flex items-center gap-2">
          <button type="button" onClick={() => void keep()} disabled={off} className="ui-button ui-button-primary ui-button-sm">{t("common.save")}</button>
          <button type="button" onClick={() => { drop(); end(); }} className="ui-button ui-button-sm">{t("common.cancel")}</button>
          {long && <span className="ms-auto text-[12px] tabular-nums text-ink-secondary">{text.length} / {limit}</span>}
        </div>
      </div> : undefined}
    </CardRow>
  </div>;
}
