import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type ClipboardEvent, type Ref } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

const CODE_LENGTH = 6;
const digitsOf = (text: string) => text.replace(/\D/g, "").slice(0, CODE_LENGTH);

export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** `password` adds show and hide; `code` is a one-time numeric code of six digits. */
  variant?: "text" | "email" | "password" | "code";
  help?: string;
  /** What is wrong, in a sentence: shown under the field and announced. */
  error?: string | null;
  name?: string;
  autoComplete?: string;
  disabled?: boolean;
  required?: boolean;
  maxLength?: number;
  /** One line of text that wraps instead of scrolling, so it is read whole; Enter still sends the form. */
  wrap?: boolean;
  /** A pasted code of six digits: the page sends it without another click. */
  onComplete?: (code: string) => void;
  ref?: Ref<HTMLInputElement>;
  className?: string;
}

/** A labelled field: the label is always visible, and help and error are tied to the input for screen readers. */
export function TextField({
  label, value, onChange, variant = "text", help, error, name, autoComplete, disabled, required, maxLength, onComplete, ref, className, wrap,
}: TextFieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const code = variant === "code";
  const password = variant === "password";
  const described = [help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    if (!code) return;
    const digits = digitsOf(event.clipboardData.getData("text"));
    if (digits.length !== CODE_LENGTH) return;
    event.preventDefault();
    onChange(digits);
    onComplete?.(digits);
  };
  const fieldClass = cn(
    "min-h-[44px] w-full rounded-md border bg-inset px-3 py-2 text-[14px] text-ink outline-none focus:border-accent-border disabled:opacity-50 sm:min-h-[36px]",
    error ? "border-danger" : "border-ink/50",
    code && "font-mono text-[18px] tracking-[0.3em]",
    password && "pe-11",
  );
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-[12px] font-medium text-ink-secondary">{label}</label>
      <div className="relative">
        {wrap ? (
          <textarea
            id={id}
            ref={ref as Ref<HTMLTextAreaElement>}
            name={name}
            dir="auto"
            rows={2}
            value={value}
            disabled={disabled}
            required={required}
            maxLength={maxLength}
            spellCheck={false}
            autoCapitalize="none"
            aria-invalid={error ? true : undefined}
            aria-describedby={described || undefined}
            onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, ""))}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }}
            className={cn(fieldClass, "block resize-none break-all [field-sizing:content]")}
          />
        ) : <input
          id={id}
          ref={ref}
          name={name}
          dir="auto"
          value={value}
          disabled={disabled}
          required={required}
          type={password ? (shown ? "text" : "password") : variant === "email" ? "email" : "text"}
          inputMode={code ? "numeric" : variant === "email" ? "email" : undefined}
          autoComplete={code ? "one-time-code" : autoComplete}
          maxLength={code ? CODE_LENGTH : maxLength}
          spellCheck={false}
          autoCapitalize="none"
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
          onPaste={onPaste}
          onChange={(event) => onChange(code ? digitsOf(event.target.value) : event.target.value)}
          className={fieldClass}
        />}
        {password ? (
          <button
            type="button"
            disabled={disabled}
            aria-pressed={shown}
            aria-label={t(shown ? "identity.field.hidePassword" : "identity.field.showPassword")}
            onClick={() => setShown((was) => !was)}
            className="ui-icon-button absolute end-1 top-1/2 -translate-y-1/2"
          >
            {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          </button>
        ) : null}
      </div>
      {help ? <p id={`${id}-help`} className="text-[12px] text-ink-secondary">{help}</p> : null}
      {error ? <p id={`${id}-error`} role="alert" className="text-[13px] text-danger">{error}</p> : null}
    </div>
  );
}
