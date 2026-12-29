// What a bot may do in one connected app, and in which accounts: the controls, for whoever saves them.
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { ConnectorAccount } from "@/lib/connector-status";
import type { ConnectorScope } from "../../../shared/connector-scopes";

/** `off` false leaves out "Off", where a switch beside it already does that. `lessOnly` is for who may not give more. */
export function AppLevel({ app, value, off = true, lessOnly = false, onChange }: { app: string; value: ConnectorScope | null; off?: boolean; lessOnly?: boolean; onChange: (level: ConnectorScope | null) => void }) {
  const levels = [[null, t("botAccess.scopes.off"), t("botAccess.scopes.offHint")], ["read", t("botAccess.scopes.read"), t("botAccess.scopes.readHint")], ["write", t("botAccess.scopes.readWrite"), t("botAccess.scopes.readWriteHint")]] as const;
  return <div className="flex shrink-0 gap-0.5 rounded-md bg-card p-0.5" role="group" aria-label={t("botAccess.scopes.accessLabel", { app })}>
    {levels.filter(([level]) => off || level).map(([level, label, hint]) =>
      <button key={label} type="button" title={hint} aria-pressed={value === level} disabled={lessOnly && level === "write" && value !== "write"} onClick={() => onChange(level)}
        className={cn("rounded px-2 py-0.5 text-[12px] font-medium disabled:opacity-40", value === level ? "bg-raised text-ink" : "text-ink-secondary hover:text-ink")}>{label}</button>)}
  </div>;
}

/** The boxes of a fieldset: the last one ticked stays, because none at all is the app off. */
export function AppAccounts({ accounts, allowed, lessOnly = false, onChange }: { accounts: readonly Pick<ConnectorAccount, "id" | "alias">[]; allowed: readonly string[]; lessOnly?: boolean; onChange: (id: string, on: boolean) => void }) {
  return <>
    <legend className="sr-only">{t("botAccess.scopes.accountsLabel")}</legend>
    <span aria-hidden className="text-[12px] text-ink-secondary">{t("botAccess.scopes.accountsLabel")}</span>
    {accounts.map((account) => {
      const on = allowed.includes(account.id);
      return <label key={account.id} className="flex items-center gap-1.5 text-[12px] text-ink">
        <input type="checkbox" checked={on} disabled={on ? allowed.length === 1 : lessOnly} onChange={(event) => onChange(account.id, event.target.checked)} />
        {account.alias ?? account.id}
      </label>;
    })}
  </>;
}
