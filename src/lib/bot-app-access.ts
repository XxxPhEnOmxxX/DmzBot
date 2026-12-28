import { withAppOff, withAppOn, type AppAsItWas, type ConnectorScope, type ConnectorScopes } from "../../shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../../shared/wire.ts";
import { isConnectorToolsRecordShape } from "./connector-grants.ts";

interface AccessBot {
  composio?: boolean;
  connectorScopes?: ConnectorScopes;
  connectorTools?: Record<string, ConnectorToolGrant>;
}

/** A tool list without the app gives the bot none of its tools, whatever its scope. */
function toolsLeaveOut(bot: AccessBot, slug: string): boolean {
  return isConnectorToolsRecordShape(bot.connectorTools) && !Object.hasOwn(bot.connectorTools, slug);
}

export function botAppScope(bot: AccessBot, slug: string): ConnectorScope | null {
  if (bot.composio === false || toolsLeaveOut(bot, slug)) return null;
  if (!bot.connectorScopes) return "write";
  return bot.connectorScopes.apps[slug] ?? null;
}

/** What an app would have if it were switched on now: what it had before, or null for one the bot never had, which starts
 * only reading, in the accounts the person chooses. */
export function appBefore(bot: AccessBot, slug: string): AppAsItWas | null {
  const off = bot.connectorScopes?.off;
  return off && Object.hasOwn(off, slug) ? off[slug]! : null;
}

/** In which accounts an app goes on: as they were, the only one there is, or those the person has to pick (`ask`). Accounts
 * that are all gone, as signing in again leaves them, are asked about again. */
export function accountsFor<T extends { id: string }>(bot: AccessBot, slug: string, accounts: readonly T[] = []): { ask?: readonly T[]; use?: string[] } {
  const was = appBefore(bot, slug);
  if (!accounts.length || (was && (!was.accounts || accounts.some(({ id }) => was.accounts!.includes(id))))) return {};
  return !was && accounts.length === 1 ? { use: [accounts[0]!.id] } : { ask: accounts };
}

/** The app is on, limited to accounts that are all gone: signing in again gives an account another id. */
export function accountsGone(bot: AccessBot, slug: string, connected: readonly { id: string }[] = []): boolean {
  const limit = bot.connectorScopes?.accounts?.[slug];
  return Boolean(limit && connected.length && !connected.some(({ id }) => limit.includes(id)));
}

/** Why such an app is on and gives nothing: nobody picked its accounts yet, or those picked are gone. */
export const accountsGoneText = (bot: AccessBot, slug: string) => (bot.connectorScopes?.accounts?.[slug]?.length === 0 ? "apps.accountNone" : "apps.accountGone");

/** The levels with another level or other accounts for one app that is on. A bot with no levels has every app whole: each of
 * `connected` goes into the list, so that limiting one takes nothing from the others. */
export function appLimits(bot: AccessBot, connected: readonly string[], slug: string, next: { level?: ConnectorScope; accounts?: readonly string[] }): ConnectorScopes {
  const scopes = bot.connectorScopes ?? { apps: Object.fromEntries(connected.filter((one) => !toolsLeaveOut(bot, one)).map((one) => [one, "write" as const])) };
  return {
    ...scopes, apps: { ...scopes.apps, [slug]: next.level ?? scopes.apps[slug] ?? "write" },
    ...(next.accounts ? { accounts: { ...scopes.accounts, [slug]: [...next.accounts] } } : {}),
  };
}

/** What one app's switch saves. Going on, it gives back what the app had; `accounts` are those accountsFor found
 * or the person picked, which also replace those of one that is on. The first app switched on while the bot's apps are off turns them on with only that app granted. */
export function appSwitchPatch(
  bot: AccessBot,
  connected: readonly string[],
  slug: string,
  on: boolean,
  accounts?: readonly string[],
): AccessBot {
  const scopes = bot.connectorScopes, enabling = on && bot.composio === false, leftOut = toolsLeaveOut(bot, slug);
  let connectorScopes: ConnectorScopes | undefined;
  if (!on) {
    if (scopes ? Object.hasOwn(scopes.apps, slug) : !leftOut) connectorScopes = withAppOff(scopes, connected.filter((one) => !toolsLeaveOut(bot, one)), slug);
  } else if (!scopes && (enabling || leftOut)) {
    // A bot with no levels gives every app everything: a list keeps the new one from getting it too.
    const others = enabling ? [] : Object.keys(bot.connectorTools!);
    connectorScopes = withAppOn({ apps: Object.fromEntries(others.map((one) => [one, "write" as const])) }, slug, accounts);
  } else if (scopes && !Object.hasOwn(scopes.apps, slug)) connectorScopes = withAppOn(scopes, slug, accounts);
  else if (scopes && accounts?.length) connectorScopes = { ...scopes, accounts: { ...scopes.accounts, [slug]: [...accounts] } };
  return {
    ...(enabling ? { composio: true } : {}),
    ...(connectorScopes ? { connectorScopes } : {}),
    ...(on && leftOut ? { connectorTools: { ...bot.connectorTools, [slug]: { tools: "*" as const } } } : {}),
  };
}
