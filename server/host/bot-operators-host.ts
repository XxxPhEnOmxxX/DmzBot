// What the operators of a bot (server/identity/bot-operators.ts, ADR 0034) learn from this server, and their route.
import { defaultBotPerson } from "../../shared/default-bot.ts";
import type { Reach } from "../agent-links/reach.ts";
import type { BotOperators, OperatorFacts } from "../identity/bot-operators.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createBotOperatorsRoutes } from "../routes/bot-operators.ts";
import type { RouteHandler } from "../routes/table.ts";
import type { BotRecord } from "../store.ts";
import { mayManageBot } from "./bot-manages.ts";

export interface BotOperatorsHostDeps {
  on(): boolean;
  operators: BotOperators;
  store: { readonly bots: readonly BotRecord[]; bot(botId: string): BotRecord | null | undefined };
  people: Pick<PeopleDirectory, "byKey">;
  reach: Pick<Reach, "linkTo">;
  sees(auth: RequestAuth, botId: string): boolean;
}

export function createBotOperatorsHost({ on, operators, store, people, reach, sees }: BotOperatorsHostDeps): RouteHandler {
  const facts: OperatorFacts = {
    bot(botId) {
      const bot = store.bot(botId);
      return bot && !bot.hidden ? { name: bot.name, personal: Boolean(defaultBotPerson(bot)) } : null;
    },
    person(key) {
      const person = people.byKey(key);
      return person && { id: person.id, active: person.state === "active" };
    },
    connected(fromBotId, toBotId) {
      const from = store.bot(fromBotId), to = store.bot(toBotId);
      return Boolean(from && to && reach.linkTo(from, to, null));
    },
  };
  operators.judgeWith(facts);
  return createBotOperatorsRoutes({
    on,
    bot: facts.bot, sees, manages: mayManageBot, operators,
    personId: (auth) => (auth.kind === "session" ? people.byKey(personKey(auth.session))?.id ?? null : null),
    nameOf: (who) => (who.startsWith("bot:") ? store.bot(who.slice(4))?.name : people.byKey(who.slice(7))?.name) ?? null,
    connectedBots: (botId) => store.bots.filter((bot) => !bot.hidden && facts.connected(bot.id, botId)).map(({ id, name }) => ({ id, name })),
  });
}
