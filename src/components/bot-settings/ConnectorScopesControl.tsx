// What a bot may do in each connected app, and in which accounts.
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { Switch } from "../SettingsPrimitives";
import { withAppOff, withAppOn, type ConnectorScope, type ConnectorScopes } from "../../../shared/connector-scopes";
import { companyAccounts, type ConnectorAccount } from "@/lib/connector-status";
import { accountsGone, accountsGoneText, appBefore } from "@/lib/bot-app-access";

export function ConnectorScopesControl({ name, connectedSlugs, hidden = [], labels = {}, accounts = {}, eachPersons = [], scopes, onChange }: {
  /** the bot's name */
  name: string;
  connectedSlugs: string[];
  /** Apps not released to the bot: they get no row, and their saved limits stay as they are. */
  hidden?: string[];
  /** display names by slug; a slug without one shows as itself */
  labels?: Record<string, string>;
  /** each app's connected accounts; an app with two or more can be limited to some of them */
  accounts?: Record<string, ConnectorAccount[]>;
  /** Apps each person connects with their own account, so there is none of the company's to pick. */
  eachPersons?: string[];
  scopes: ConnectorScopes | undefined;
  onChange: (scopes: ConnectorScopes | null) => void;
}) {
  const limited = scopes !== undefined;
  const slugs = [...new Set([...connectedSlugs, ...Object.keys(scopes?.apps ?? {})])].filter((slug) => !hidden.includes(slug)).sort();
  // Off keeps what the app had, and on again has its accounts back at the level pressed. With nothing kept, it is on in no
  // account until somebody picks: never in all of them unseen.
  const setScope = (slug: string, scope: ConnectorScope | null) => {
    if (!scope) return onChange(withAppOff(scopes, [], slug));
    const unknown = !scopes?.apps[slug] && !appBefore({ connectorScopes: scopes }, slug) && Boolean(accounts[slug]?.length) && !eachPersons.includes(slug);
    const on = scopes?.apps[slug] ? scopes : withAppOn(scopes ?? { apps: {} }, slug);
    onChange({ ...on, apps: { ...on.apps, [slug]: scope }, ...(unknown ? { accounts: { ...on.accounts, [slug]: [] } } : {}) });
  };
  // No limit means every account, also ones connected later; once a box is changed the ticked ids stay a limit, so a
  // later account is allowed only when it is ticked too. Ids no longer connected are dropped.
  const connectedIds = (slug: string) => (accounts[slug] ?? []).map((account) => account.id);
  const allowedIds = (slug: string) => scopes?.accounts?.[slug]?.filter((id) => connectedIds(slug).includes(id)) ?? connectedIds(slug);
  const setAccount = (slug: string, id: string, on: boolean) => {
    const ids = allowedIds(slug).filter((one) => one !== id).concat(on ? [id] : []);
    onChange({ ...scopes, apps: { ...scopes?.apps }, accounts: { ...scopes?.accounts, [slug]: ids } });
  };
  return <div className="mt-3">
    <div className="flex items-center justify-between gap-4">
      <div className="text-[13px] text-ink-secondary">
        {limited ? t("botAccess.scopes.limited") : t("botAccess.scopes.unlimited")}
      </div>
      <Switch checked={limited} aria-label={t("botAccess.scopes.limitLabel")} onClick={() => onChange(limited ? null : { apps: {} })} />
    </div>
    {limited && <div className="mt-2 flex flex-col divide-y divide-hairline/20 rounded-lg bg-inset">
      {!slugs.length && <div className="px-3 py-2 text-[12px] text-ink-secondary">{t("botAccess.scopes.empty")}</div>}
      {slugs.map((slug) => <div key={slug} className="flex flex-wrap items-center justify-between gap-3 px-3 py-1.5">
        <span className="min-w-0 text-[13px] text-ink">{labels[slug] ?? slug}{!connectedSlugs.includes(slug) && <span className="ml-2 text-[11px] text-ink-secondary">{t("botAccess.scopes.notConnected")}</span>}</span>
        <div className="flex shrink-0 gap-0.5 rounded-md bg-card p-0.5" role="group" aria-label={t("botAccess.scopes.accessLabel", { app: slug })}>
          {([[null, t("botAccess.scopes.off"), t("botAccess.scopes.offHint")], ["read", t("botAccess.scopes.read"), t("botAccess.scopes.readHint")], ["write", t("botAccess.scopes.readWrite"), t("botAccess.scopes.readWriteHint")]] as const).map(([value, label, hint]) =>
            <button key={label} type="button" title={hint} aria-pressed={(scopes?.apps[slug] ?? null) === value} onClick={() => setScope(slug, value)}
              className={cn("rounded px-2 py-0.5 text-[12px] font-medium", (scopes?.apps[slug] ?? null) === value ? "bg-raised text-ink" : "text-ink-secondary hover:text-ink")}>{label}</button>)}
        </div>
        {scopes?.apps[slug] && ((accounts[slug]?.length ?? 0) > 1 || scopes.accounts?.[slug]) && <fieldset className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
          <legend className="sr-only">{t("botAccess.scopes.accountsLabel")}</legend>
          <span aria-hidden className="text-[12px] text-ink-secondary">{t("botAccess.scopes.accountsLabel")}</span>
          {(accounts[slug] ?? []).map((account) => {
            const allowed = allowedIds(slug);
            const on = allowed.includes(account.id);
            return <label key={account.id} className="flex items-center gap-1.5 text-[12px] text-ink">
              <input type="checkbox" checked={on} disabled={on && allowed.length === 1} onChange={(event) => setAccount(slug, account.id, event.target.checked)} />
              {account.alias ?? account.id}
            </label>;
          })}
          {accountsGone({ connectorScopes: scopes }, slug, companyAccounts({ connected: true, accounts: accounts[slug] })) && <p className="w-full text-[12px] text-ink-secondary">{t(accountsGoneText({ connectorScopes: scopes }, slug), { name })}</p>}
        </fieldset>}
      </div>)}
    </div>}
  </div>;
}
