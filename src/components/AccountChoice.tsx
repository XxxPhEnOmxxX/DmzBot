// Which connected accounts of an app a bot may use, asked where the app is switched on for one that never had it.
import { t } from "@/lib/i18n";
import type { ConnectorAccount } from "@/lib/connector-status";

export function AccountChoice({ app, accounts, value, onChange, disabled = false }: {
  app: string;
  accounts: readonly ConnectorAccount[];
  value: readonly string[];
  onChange(next: string[]): void;
  disabled?: boolean;
}) {
  return (
    <fieldset data-account-choice disabled={disabled} className="flex min-w-0 flex-col gap-0.5">
      <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("apps.whichAccounts", { app })}</legend>
      {accounts.map(({ id, alias }) => (
        <label key={id} className="flex min-h-7 items-center gap-2 text-[13px] text-ink">
          <input type="checkbox" className="accent-accent" checked={value.includes(id)}
            onChange={(event) => onChange(event.target.checked ? [...value, id] : value.filter((one) => one !== id))} />
          <span className="min-w-0 truncate">{alias ?? id}</span>
        </label>
      ))}
    </fieldset>
  );
}
