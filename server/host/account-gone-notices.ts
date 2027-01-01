// A bot limited to accounts of a company app of which none is connected any more goes without the app (G13). Whoever may
// change the bot's apps hears it once in their own inbox (person-inbox.ts), until it has an account again or they no longer
// may change them, and then who may now hears it.
// Security invariants: told only to who may change those apps, never to who only uses the bot; the line names the bot and
// the app, never an account. Only a complete read of the company's accounts says one is gone (composio.ts).
import { accountsGone } from "../../shared/connector-scopes.ts";
import { appLabel } from "../app-event-catalog.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord } from "../store.ts";
import type { PersonInbox } from "./person-inbox.ts";

export interface AccountGoneDeps {
  bots(): readonly BotRecord[];
  inbox(): Pick<PersonInbox, "tellOnce" | "over" | "ongoing">;
  ownerOf(bot: BotRecord): string | null;
  /** The active ones who answer for the bot through its group, the nearest first. */
  responsiblesOf(bot: BotRecord): readonly string[];
  /** Who manages every bot: they answer for one nobody owns. */
  managers(): readonly string[];
  /** Whether this person sees the bot and may change its apps now. */
  may(person: string, bot: BotRecord): boolean;
  /** Apps each person connects for themselves: no account of the company's is theirs to be gone. */
  personApps(): readonly string[];
  language(person: string): string | undefined;
}

type Connected = Record<string, { accounts?: ReadonlyArray<{ id: string }> }>;
const PREFIX = "account-gone:";
const about = (bot: string, app: string) => `${PREFIX}${bot}:${app}`;

export function createAccountGoneNotices(deps: AccountGoneDeps) {
  /** The accounts as last read; null until they are, so nothing is ended or told from what is not known. */
  let connected: Connected | null = null;

  const gone = (bot: BotRecord, app: string): boolean => {
    const scopes = bot.connectorScopes;
    // Nothing of an app that is off, or limited to accounts nobody picked yet.
    if (!connected || bot.composio === false || (bot.connectorTools && !Object.hasOwn(bot.connectorTools, app))) return false;
    if (!scopes?.apps[app] || !scopes.accounts?.[app]?.length || deps.personApps().includes(app)) return false;
    return accountsGone(bot, app, connected[app]?.accounts ?? []);
  };

  function settle(): void {
    if (!connected) return;
    for (const { about: key, person } of deps.inbox().ongoing(PREFIX)) {
      const [botId, app] = key.slice(PREFIX.length).split(":") as [string, string];
      const bot = deps.bots().find((one) => one.id === botId);
      if (!bot || !gone(bot, app) || !deps.may(person, bot)) deps.inbox().over(key, person);
    }
  }

  function tell(bot: BotRecord, app: string): void {
    const owner = deps.ownerOf(bot);
    const order = new Set([...(owner ? [owner] : []), ...(bot.defaultBot?.person ? [] : [...deps.responsiblesOf(bot), ...(owner ? [] : deps.managers())])]);
    for (const person of order) {
      if (!deps.may(person, bot)) continue;
      const words = { bot: bot.name, app: appLabel(app) }, language = deps.language(person);
      const title = serverLine(language, "server.accountGone.title", words);
      if (deps.inbox().tellOnce(person, about(bot.id, app), { kind: "notice", from: { name: bot.name, botId: bot.id }, notify: "incident", title, text: serverLine(language, "server.accountGone.text", words) })) return;
    }
  }

  return {
    /** A complete read of the company's connected accounts. */
    read(services: Connected): void {
      connected = services;
      settle();
      const told = new Set(deps.inbox().ongoing(PREFIX).map((line) => line.about));
      for (const bot of deps.bots()) {
        for (const app of Object.keys(bot.connectorScopes?.accounts ?? {})) if (!told.has(about(bot.id, app)) && gone(bot, app)) tell(bot, app);
      }
    },
    /** A bot changed or went: what was said of it may be over. */
    changed: settle,
  };
}
