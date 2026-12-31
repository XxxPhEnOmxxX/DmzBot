// Who answers for a bot through its group (ADR 0014, item 2.5): the active responsible of that group or of one above it.
// A person's own DmzBot is nobody's that way. No imports: the request gate, visibility and the routes all ask here.
type Grouped = { unitId?: string; defaultBot?: unknown };

let botOf: (botId: string) => Grouped | undefined = () => undefined;
let respondsFor: (person: string, unitId: string) => boolean = () => false;

/** Set once by the groups' host; until then nobody is responsible for a bot. */
export function readBotResponsibilityWith(bot: typeof botOf, responds: typeof respondsFor): void {
  botOf = bot;
  respondsFor = responds;
}

/** Whether they answer for a bot made in this group. */
export const respondsForUnit = (person: string | undefined, unitId: string): boolean => person !== undefined && respondsFor(person, unitId);

/** Responsibility alone, without the permission over every bot. */
export function respondsForBot(person: string | undefined, botId: string): boolean {
  if (!person) return false;
  const bot = botOf(botId);
  return Boolean(bot?.unitId && !bot.defaultBot) && respondsFor(person, bot!.unitId!);
}

/** What of a bot reaches past the bot itself: who may use it, its group and what it leads there, whose it is and the
 * team's files. Responsibility for the bot's group gives none of it. */
const PAST_THE_BOT = ["visibility", "defaultBot", "teamFilesEdit"];

export const reachesPastTheBot = (fields: object): boolean => PAST_THE_BOT.some((field) => Object.hasOwn(fields, field));
