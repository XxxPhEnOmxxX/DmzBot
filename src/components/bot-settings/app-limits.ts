import { accountsGone } from "../../../shared/connector-scopes";
import { accountsGoneText } from "@/lib/bot-app-access";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { BotApp } from "./useBotApps";

/** The app is on, in accounts that nobody picked or that are all gone, so it gives nothing until some are picked. */
export const appNeedsAccounts = (bot: Pick<Bot, "connectorScopes">, app: BotApp): boolean => app.scope !== null && accountsGone(bot, app.slug, app.company?.length ? app.company : null);

/** What an app that is on gives the bot, where it is less than everything. The accounts are said by name, so not to who is
 * not told which there are. */
export function appLimitsText(bot: Pick<Bot, "name" | "connectorScopes">, app: BotApp): string {
  if (appNeedsAccounts(bot, app)) return t(accountsGoneText(bot, app.slug), { name: bot.name });
  const ids = app.scope && bot.connectorScopes?.accounts?.[app.slug];
  if (ids && !ids.length) return t("apps.accountNone", { name: bot.name });
  return [
    ...(app.scope === "read" ? [t("botPanel.apps.onlyReads")] : []),
    ...(ids && app.accounts ? [t("botPanel.apps.inAccounts", { accounts: ids.map((id) => app.accounts!.find((one) => one.id === id)?.alias ?? id).join(", ") })] : []),
  ].join(" ");
}
