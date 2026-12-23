import { useState } from "react";

import { FIELD_EDGE, SETTINGS_INPUT } from "@/components/SettingsPrimitives";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { type ControlProps, INVALID, useTyped } from "./control";

const AREA = `w-full resize-y rounded-lg ${FIELD_EDGE} bg-app px-2 py-1.5 text-[13px] leading-5 text-ink outline-none placeholder:text-ink-tertiary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:opacity-40`;
const plain = (value: unknown) => (value === undefined || value === null ? "" : String(value));
const whole = (text: string) => (/^\s*\d+\s*$/.test(text) ? Number(text) : INVALID);
const Wrong = ({ children }: { children: string }) => <span role="alert" className="text-[12px] text-danger">{children}</span>;

export function TextControl({ field, value, onChange, describedBy }: ControlProps) {
  const { text, type } = useTyped(value, onChange, plain, (typed) => typed);
  return <input type="text" dir="auto" value={text} spellCheck={false} autoComplete="off" aria-describedby={describedBy} onChange={(event) => type(event.target.value)} className={cn(SETTINGS_INPUT, field.control === "path" && "font-mono")} />;
}

export function LongTextControl({ value, onChange, describedBy }: ControlProps) {
  const { text, type } = useTyped(value, onChange, plain, (typed) => typed);
  return <textarea dir="auto" rows={Math.min(16, Math.max(5, text.split("\n").length + 1))} value={text} aria-describedby={describedBy} onChange={(event) => type(event.target.value)} className={AREA} />;
}

export function NumberControl({ value, onChange, describedBy }: ControlProps) {
  const { text, invalid, type } = useTyped(value, onChange, plain, whole);
  return <>
    <input type="text" inputMode="numeric" value={text} autoComplete="off" aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(event) => type(event.target.value)} className={cn(SETTINGS_INPUT, "max-w-32 tabular-nums")} />
    {invalid && <Wrong>{t("eventChannels.edit.wholeNumber")}</Wrong>}
  </>;
}

/** One value on each line, so that a value may have commas. */
export function TextsControl({ value, onChange, describedBy }: ControlProps) {
  const list = (text: string) => text.split("\n").map((one) => one.trim()).filter(Boolean);
  const { text, type } = useTyped(value, onChange, (now) => (Array.isArray(now) ? now.map(plain).join("\n") : ""), list);
  return <>
    <textarea dir="auto" rows={Math.min(10, Math.max(3, text.split("\n").length + 1))} value={text} spellCheck={false} aria-describedby={describedBy} onChange={(event) => type(event.target.value)} className={AREA} />
    <span className="text-[12px] text-ink-secondary">{t("eventChannels.edit.onePerLine")}</span>
  </>;
}

export function JsonControl({ value, onChange, describedBy }: ControlProps) {
  const { text, invalid, type } = useTyped(value, onChange, (now) => (now === undefined ? "" : JSON.stringify(now, null, 2)), (typed) => {
    try { const read: unknown = JSON.parse(typed); return typeof read === "object" && read !== null && !Array.isArray(read) ? read : INVALID; } catch { return INVALID; }
  });
  return <>
    <textarea rows={Math.min(14, Math.max(4, text.split("\n").length + 1))} value={text} spellCheck={false} aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(event) => type(event.target.value)} className={cn(AREA, "font-mono")} />
    {invalid && <Wrong>{t("eventChannels.edit.json")}</Wrong>}
  </>;
}

/** Milliseconds in the flow, seconds or minutes on the page. */
export function DurationControl({ label, value, onChange, describedBy }: ControlProps) {
  const [unit, setUnit] = useState(() => (typeof value === "number" && value >= 60_000 && value % 60_000 === 0 ? 60_000 : 1_000));
  const read = (one: number) => (text: string) => { const typed = text.trim().replace(",", "."); return /^\d+(\.\d{1,3})?$/.test(typed) ? Math.round(Number(typed) * one) : INVALID; };
  const { text, invalid, type } = useTyped(value, onChange, (now) => (typeof now === "number" ? String(now / unit) : ""), read(unit));
  const change = (next: number) => { setUnit(next); type(text, read(next)); };
  return <>
    <span className="flex gap-2">
      <input type="text" inputMode="decimal" aria-label={label} value={text} autoComplete="off" aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(event) => type(event.target.value)} className={cn(SETTINGS_INPUT, "max-w-24 tabular-nums")} />
      <select aria-label={t("eventChannels.edit.unit")} value={unit} onChange={(event) => change(Number(event.target.value))} className={cn(SETTINGS_INPUT, "w-auto")}>
        <option value={1_000}>{t("eventChannels.edit.seconds")}</option>
        <option value={60_000}>{t("eventChannels.edit.minutes")}</option>
      </select>
    </span>
    {invalid && <Wrong>{t("eventChannels.edit.number")}</Wrong>}
  </>;
}

/** A number of hours, or never. */
export function HoursControl({ label, value, onChange, describedBy }: ControlProps) {
  const never = value === "never", { text, invalid, type } = useTyped(never ? undefined : value, onChange, plain, whole);
  return <>
    <input type="text" inputMode="numeric" aria-label={label} value={text} disabled={never} autoComplete="off" aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(event) => type(event.target.value)} className={cn(SETTINGS_INPUT, "max-w-32 tabular-nums")} />
    <label className="flex items-center gap-2 text-[13px] text-ink"><input type="checkbox" checked={never} onChange={(event) => onChange(event.target.checked ? "never" : undefined)} />{t("eventChannels.edit.never")}</label>
    {invalid && <Wrong>{t("eventChannels.edit.wholeNumber")}</Wrong>}
  </>;
}
