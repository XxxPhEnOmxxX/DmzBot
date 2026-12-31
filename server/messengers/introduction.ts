// What goes around a message a bot writes first to someone outside (spec 2026-12-27-97, section 10): who is writing, the
// first time, and how to make it stop, the first time and again after a month. Security invariant: an organization's bot says
// the server's words only; of someone's own bot, their words stay on their one line and move nothing around them.
import type { MessengerDb } from "./db.ts";
import type { ServerLineKey } from "../server-lines.ts";
import type { StartOrigin } from "./start-rule.ts";
import { WENT } from "./starts.ts";

const AGAIN_MS = 30 * 86_400_000;

export interface IntroductionDeps {
  db: MessengerDb["db"];
  /** The key of whose own the bot is; null: it is the organization's. */
  ownerOf(bot: string): string | null;
  /** The key of whose own the channel is: there they are the one speaking, whichever bot writes. Null: the organization's. */
  channelOwner(channel: string): string | null;
  /** What that person chose; none or empty: nothing is said. */
  chosen(person: string): string | undefined;
  botName(bot: string): string | null;
  personName(key: string): string | null;
  organization(): string;
  /** In the server's language: nobody knows the one of someone outside. */
  say(key: ServerLineKey, vars?: Record<string, string>): string;
}

export interface Framed { channel: string; /** The row of the contact; null: there is none yet. */ contact: string | null; bot: string; origin: StartOrigin; text: string; at: number; /** A person wrote it: nothing says an automatic assistant did. */ byPerson?: boolean }

const oneLine = (words: string): string => words.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\[/g, "(").replace(/\]/g, ")").trim();

export function createIntroduction({ db, ownerOf, channelOwner, chosen, botName, personName, organization, say }: IntroductionDeps) {
  function presentation(channel: string, bot: string, origin: StartOrigin): string {
    const owner = channelOwner(channel) ?? ownerOf(bot);
    if (owner !== null) return oneLine(chosen(owner) ?? "");
    const named = { bot: oneLine(botName(bot) ?? ""), organization: oneLine(organization()) };
    const person = origin.way === "order" ? personName(origin.person) : null;
    return person === null ? say("server.messengers.introOrg", named) : say("server.messengers.introOrgFor", { ...named, person: oneLine(person) });
  }

  return ({ channel, contact, bot, origin, text, at, byPerson }: Framed): string => {
    // What an operator wrote first is an order with no matter, which every start of a bot by order has.
    const went = contact === null ? [] : db.prepare(`SELECT time, matter IS NULL AND way = 'order' AS person FROM (SELECT w.time, w.matter, t.way FROM (${WENT} AND s.contact = ? AND o.purpose IS NOT 'notify-user') w JOIN starts t ON t.rowid = w.row) ORDER BY time`).all(contact);
    const times = went.map((row) => Number(row.time)), presented = went.some((row) => !row.person);
    // When the way to stop last went: with the first, and with the first of each month or more after it.
    let told: number | null = null;
    for (const time of times) if (told === null || time - told >= AGAIN_MS) told = time;
    const stops = told === null || at - told >= AGAIN_MS;
    return [byPerson || presented ? "" : presentation(channel, bot, origin), text, stops ? say("server.messengers.stopLine") : ""].filter(Boolean).join("\n\n");
  };
}
export type Introduce = ReturnType<typeof createIntroduction>;
