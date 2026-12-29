// Which bot answers a direct conversation: the one that has it, the one named in the first message, or the channel's
// default (ADR 0035). Security invariant: this is the only place that says who answers whom, and in doubt nobody does.
import { plain } from "../../shared/trigger-words.ts";
import type { MessengerLink, Messengers } from "../identity/messengers.ts";

export interface AttendDeps {
  messengers: Pick<Messengers, "channel" | "linksOf" | "linkFor" | "botOf">;
  /** Whether the person may use the bot now. */
  uses(personId: string, botId: string): boolean;
  nameOf(botId: string): string | null;
  /** Whether this bot has a matter open with whom that conversation is of (matters.ts). */
  matter?(conversation: string, botId: string): boolean;
}

export type Attend =
  /** `as`: a person the bot is not for is, to it, someone unknown. */
  /** `matter`: answered about a matter the bot opened, and about nothing else: the link takes nobody else it does not know. */
  | { bot: string; link: string; by: "owner" | "named" | "default"; as: "person" | "contact"; matter?: true }
  | { refuse: "strangers" | "no-permission" | "no-bot" };

export const isLetter = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}]/u.test(character);

function names(text: string, name: string): boolean {
  if (name.length < 2) return false;
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    if (!isLetter(text[at - 1]) && !isLetter(text[at + name.length])) return true;
  }
  return false;
}

export function createAttend({ messengers, uses, nameOf, matter }: AttendDeps) {
  /** `person` null: whoever writes is linked to nobody. `text`: what the first message says. */
  return function attends(conversation: { channel: string; owner: string | null; id?: string }, person: string | null, text: string): Attend {
    const channel = messengers.channel(conversation.channel);
    if (!channel) return { refuse: "no-bot" };
    // A channel of someone's own answers them alone.
    const known = person !== null && (channel.owner === null || channel.owner === person) ? person : undefined;
    const links = messengers.linksOf(channel.id), refused = new Set<"strangers" | "no-permission">();

    const answered = (bot: string | null, by: "owner" | "named" | "default"): Attend | null => {
      const link: MessengerLink | null = bot === null ? null : messengers.linkFor(channel.id, bot, known);
      if (bot === null || !link) return null;
      const as = known !== undefined && uses(known, bot) ? "person" : "contact";
      if (!link.permissions.includes("reply-direct")) refused.add("no-permission");
      else if (as === "contact" && !link.strangers) {
        if (by === "owner" && conversation.id !== undefined && matter?.(conversation.id, bot)) return { bot, link: link.id, by, as, matter: true };
        refused.add("strangers");
      } else return { bot, link: link.id, by, as };
      return null;
    };

    const named = (): string | null => {
      const said = plain(text);
      const found = [...new Set(links.map((link) => messengers.botOf(link, known)))].filter((bot) => bot !== null && names(said, plain(nameOf(bot) ?? "")));
      return found.length === 1 ? found[0]! : null;
    };
    const first = links.find((link) => link.default);
    // An own-bot link has no bot for someone unknown, which is a refusal of them and not a channel without a bot.
    if (first && known === undefined && !("bot" in first.to)) refused.add("strangers");
    return answered(conversation.owner, "owner") ?? answered(named(), "named") ?? answered(first ? messengers.botOf(first, known) : null, "default")
      ?? { refuse: refused.has("strangers") ? "strangers" : refused.has("no-permission") ? "no-permission" : "no-bot" };
  };
}
