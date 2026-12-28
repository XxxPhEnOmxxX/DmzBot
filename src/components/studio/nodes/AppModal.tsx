import { useRef } from "react";
import { t } from "@/lib/i18n";
import { appLimits, botAppScope } from "@/lib/bot-app-access";
import { useCan } from "@/lib/use-permission";
import type { Bot } from "@/state/store";
import { AppAccounts, AppLevel } from "../../bot-settings/AppLimits";
import { AppTools, type PickedTools } from "../../bot-settings/AppTools";
import type { BotApp, BotApps } from "../../bot-settings/useBotApps";
import { NodeModal } from "../open/NodeModal";
import type { useBotField } from "../open/use-bot-field";

/** What a bot may do in one app that is on: the level, the accounts and the tools. Each holds at once. */
export function AppModal({ bot, app, apps, field, onClose }: { bot: Bot; app: BotApp; apps: Pick<BotApps, "phase" | "connectedSlugs">; field: ReturnType<typeof useBotField>; onClose: () => void }) {
  const kept = useRef<PickedTools>({}), { slug, label } = app, { save, below } = field, manages = useCan("connectors.manage") !== false, said = t("studio.tools.changed", { app: label });
  // A first list names every other app, to take nothing from them: only who is told which there are may start one.
  const known = apps.phase === "ready" && manages, limits = known || bot.connectorScopes !== undefined, tools = known || bot.connectorTools !== undefined;
  const accounts = app.accounts ?? [], ids = accounts.map(({ id }) => id), limit = bot.connectorScopes?.accounts?.[slug], allowed = limit?.filter((id) => ids.includes(id)) ?? ids;
  const put = (next: Parameters<typeof appLimits>[3], at: string) => void save({ connectorScopes: appLimits(bot, apps.connectedSlugs, slug, next) }, { at, said });
  return <NodeModal onClose={onClose} steps={[{ title: label, body: <div className="space-y-5">
    {!limits && <p className="text-[13px] text-ink-secondary">{t("botSettings.appsNotManaged")}</p>}
    {limits && <section>
      <AppLevel app={label} off={false} value={botAppScope(bot, slug)} onChange={(level) => { if (level && level !== botAppScope(bot, slug)) put({ level }, `level:${slug}`); }} />
      {below(`level:${slug}`)}
    </section>}
    {limits && (accounts.length > 1 || limit) && accounts.length > 0 && <section>
      <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <AppAccounts accounts={accounts} allowed={allowed} onChange={(id, on) => put({ accounts: on ? [...allowed, id] : allowed.filter((one) => one !== id) }, `limit:${slug}`)} />
      </fieldset>
      {below(`limit:${slug}`)}
    </section>}
    {tools && <section>
      <h3 className="mb-2 text-[13px] font-semibold leading-[18px]">{t("botAccess.grants.header")}</h3>
      <AppTools bot={bot} slug={slug} slugs={apps.connectedSlugs} kept={kept.current} onChange={(connectorTools) => void save({ connectorTools }, { at: `tools:${slug}`, said })} />
      {below(`tools:${slug}`)}
    </section>}
  </div> }]} />;
}
