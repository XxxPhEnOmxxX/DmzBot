// Which connected apps of the company a bot gets (ADR 0025): the one answer every path to them asks. An app each person
// connects for themselves is theirs, not the company's, and is never held back here. What cannot be read is no.
import type { ConnectorScopes } from "../shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../shared/wire.ts";
import { canonicalToolkitSlug } from "./composio-project.ts";
import { serviceSlugFor, serviceSlugForCandidates } from "./connector-verdict.ts";

export interface CompanyAppsDeps {
  /** The grant for this bot, by the app's canonical slug. */
  granted(botId: string, slug: string): boolean;
  /** The apps each person connects for themselves. */
  personApps(): readonly string[];
}

/** `connected`: the company installation's connected apps, or null when they can't be read. */
type Connected = readonly string[] | null;

export function createCompanyApps(deps: CompanyAppsDeps) {
  const released = (botId: string, app: string): boolean => {
    const slug = canonicalToolkitSlug(app);
    return deps.personApps().includes(slug) || deps.granted(botId, slug);
  };
  const withholds = (botId: string, connected: Connected): boolean => !connected || connected.some((app) => !released(botId, app));

  /** What a bot's prompt may say it has: its choice and its limits, without the apps withheld from it. `own`: the apps
   * the person's own connections bring to this turn. */
  const promptView = (bot: { id: string; connectorTools?: Record<string, ConnectorToolGrant>; connectorScopes?: ConnectorScopes }, connected: Connected, own: readonly string[] = []) => {
    if (!withholds(bot.id, connected)) return { connectorTools: bot.connectorTools, connectorScopes: bot.connectorScopes };
    const kept = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([app]) => released(bot.id, app)));
    const chosen = bot.connectorTools ?? Object.fromEntries([...(connected ?? []), ...own].map((app) => [app, { tools: "*" as const }]));
    const scopes = bot.connectorScopes;
    return {
      connectorTools: kept(chosen),
      connectorScopes: scopes && { apps: kept(scopes.apps), ...(scopes.accounts ? { accounts: kept(scopes.accounts) } : {}) },
    };
  };

  return {
    released,
    withholds,
    promptView,
    /** The bot with its tool choice cut to the released apps; the same bot when nothing connected is withheld. */
    narrow<T extends { id: string; connectorTools?: Record<string, ConnectorToolGrant> }>(bot: T, connected: Connected): T {
      if (!withholds(bot.id, connected)) return bot;
      const chosen = bot.connectorTools
        ?? Object.fromEntries([...(connected ?? []), ...deps.personApps()].map((app) => [app, { tools: "*" as const }]));
      return { ...bot, connectorTools: Object.fromEntries(Object.entries(chosen).filter(([app]) => released(bot.id, app))) };
    },
    /** The first app these calls would reach that the bot isn't released, null when none. Code that can call any app
     * (COMPOSIO_PROXY_EXECUTE) reaches every connected one; `app` is null when they can't be listed. */
    refusedCall(botId: string, calls: ReadonlyArray<{ slug: string }>, connected: Connected): { app: string | null } | null {
      for (const { slug } of calls) {
        if (slug === "COMPOSIO_PROXY_EXECUTE") {
          if (!connected) return { app: null };
          const held = connected.find((app) => !released(botId, app));
          if (held) return { app: held };
          continue;
        }
        // Without the list, an app with "_" in its name would be read as another.
        if (!connected) return { app: null };
        const app = serviceSlugForCandidates(slug, connected) ?? serviceSlugFor(slug);
        // Composio's own meta tools are no app's.
        if (app && app !== "composio" && !released(botId, app)) return { app };
      }
      return null;
    },
  };
}
export type CompanyApps = ReturnType<typeof createCompanyApps>;
