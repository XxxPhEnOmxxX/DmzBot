export * from "../packages/phone-protocol/src/connector-scopes.ts";

/** The app is limited to accounts of which none is connected: signing in again gives an account another id. `connected` is
 * null when the accounts are not known, which says nothing of them. */
export function accountsGone(bot: { connectorScopes?: { accounts?: Record<string, readonly string[]> } }, slug: string, connected: readonly { id: string }[] | null): boolean {
  const limit = bot.connectorScopes?.accounts?.[slug];
  return Boolean(limit && connected && !connected.some(({ id }) => limit.includes(id)));
}
