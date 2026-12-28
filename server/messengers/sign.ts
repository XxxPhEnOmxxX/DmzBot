// Who is speaking, on a channel where more than one bot does (L8).
import type { Messengers } from "../identity/messengers.ts";
import { shownName } from "./sender.ts";

export interface SignDeps {
  messengers: Pick<Messengers, "linksOf" | "linkFor">;
  nameOf(botId: string): string | null;
}

/** A name as it is written above a message, without what would change how the rest is shown. */
export const signedAs = (name: string): string | null => shownName(name.replace(/[*_~`]/g, "")) || null;

/** Null when the bot is the only one that serves the channel. The own bot of each counts as one. */
export function signatureOf({ messengers, nameOf }: SignDeps, channel: string, bot: string): string | null {
  const serving = messengers.linksOf(channel).filter(({ to }) => !("bot" in to) || messengers.linkFor(channel, to.bot) !== null);
  return serving.length < 2 ? null : signedAs(nameOf(bot) ?? "");
}
