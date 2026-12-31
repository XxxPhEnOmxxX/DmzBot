import { useRef } from "react";
import { t } from "@/lib/i18n";
import { appLimits, botAppScope } from "@/lib/bot-app-access";
import { withServiceGrant } from "@/lib/connector-grants";
import { appResourceOf, useBotResourceList } from "@/lib/resource-grants";
import { useOpensConnections } from "@/lib/use-opens-connections";
import { useCan } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { EMAIL_SLUG } from "../../../../shared/email";
import { AppAccounts, AppLevel } from "../../bot-settings/AppLimits";
import { AppTools, type PickedTools } from "../../bot-settings/AppTools";
import { everyAppSlug, type BotApp, type BotApps } from "../../bot-settings/useBotApps";
import { NodeModal } from "../open/NodeModal";
import type { useBotField } from "../open/use-bot-field";

/** What a bot may do in one app that is on: the level, the accounts and the tools. Each holds at once. Who may only give less
 * is not told of the company's apps: what this bot uses comes from its own answer, and nothing done here can be undone by them. */
export function AppModal({ bot, app, apps, field, onClose }: { bot: Bot; app: BotApp; apps: Pick<BotApps, "phase" | "connectedSlugs" | "personApps">; field: ReturnType<typeof useBotField>; onClose: () => void }) {
  const kept = useRef<PickedTools>({}), { slug, label } = app, { save, below } = field, manages = useCan("connectors.manage") !== false, said = t("studio.tools.changed", { app: label });
  const told = useBotResourceList(bot.id), used = told?.apps.find((one) => appResourceOf(one.slug) === appResourceOf(slug)), opens = useOpensConnections(bot);
  // A first list names every other app, to take nothing from them: only with all of them known may one be started. An answer
  // with no app at all may be one that could not read them.
  const known = manages ? apps.phase === "ready" : slug === EMAIL_SLUG ? Boolean(told?.apps.length) : used?.on === true;
  const slugs = manages ? everyAppSlug(apps) : [...(told?.apps.map((one) => one.slug) ?? []), EMAIL_SLUG], limits = known || bot.connectorScopes !== undefined, tools = known || bot.connectorTools !== undefined;
  const accounts = manages ? app.accounts ?? [] : used?.accounts?.map(({ id, name }) => ({ id, alias: name })) ?? [], ids = accounts.map(({ id }) => id), limit = bot.connectorScopes?.accounts?.[slug], allowed = limit?.filter((id) => ids.includes(id)) ?? ids;
  // Who does not manage connections is not told which apps each person connects: the server adds them to a first list.
  const put = (next: Parameters<typeof appLimits>[3], at: string) => void save({ connectorScopes: appLimits(bot, slugs, slug, next) }, { at, said, final: !opens, ...(!manages && !bot.connectorScopes && { along: { keepPersonApps: true } }) });
  const grant = bot.connectorTools?.[slug]?.tools, picked = !manages && Array.isArray(grant) ? grant : null;
  return <NodeModal onClose={onClose} steps={[{ title: label, body: <div className="space-y-5">
    {!opens && limits && <p className="text-[13px] text-ink-secondary">{t("studio.tools.onlyLess")}</p>}
    {!limits && <p className="text-[13px] text-ink-secondary">{t("botSettings.appsNotManaged")}</p>}
    {limits && <section>
      <AppLevel app={label} off={false} lessOnly={!opens} value={botAppScope(bot, slug)} onChange={(level) => { if (level && level !== botAppScope(bot, slug)) put({ level }, `level:${slug}`); }} />
      {below(`level:${slug}`)}
    </section>}
    {limits && (accounts.length > 1 || limit) && accounts.length > 0 && <section>
      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <AppAccounts accounts={accounts} allowed={allowed} lessOnly={!opens} onChange={(id, on) => put({ accounts: on ? [...allowed, id] : allowed.filter((one) => one !== id) }, `limit:${slug}`)} />
      </fieldset>
      {below(`limit:${slug}`)}
    </section>}
    {picked && <fieldset data-tools-kept="">
      <legend className="mb-2 text-[13px] font-semibold leading-[18px]">{t("botAccess.grants.header")}</legend>
      {picked.map((name) => <label key={name} className="flex items-center gap-2 py-1 font-mono text-[12px]">
        <input type="checkbox" checked disabled={picked.length === 1} onChange={() => void save({ connectorTools: withServiceGrant(bot.connectorTools, slug, { tools: picked.filter((one) => one !== name) }) }, { at: `tools:${slug}`, said, final: !opens })} />
        <span className="min-w-0 break-all">{name}</span>
      </label>)}
      {below(`tools:${slug}`)}
    </fieldset>}
    {manages && tools && <section>
      <h3 className="mb-2 text-[13px] font-semibold leading-[18px]">{t("botAccess.grants.header")}</h3>
      <AppTools bot={bot} slug={slug} slugs={slugs} kept={kept.current} onChange={(connectorTools) => void save({ connectorTools }, { at: `tools:${slug}`, said })} />
      {below(`tools:${slug}`)}
    </section>}
  </div> }]} />;
}
