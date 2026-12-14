import { personEntry } from "./bot-access.ts";
import type { HelperFollowupField } from "./helper-followup.ts";
import type { MascotColor } from "./wire.ts";

/** DmzBot: every person's built-in helper. A new install's first bot (its Chief of Staff too); an existing place or
 * person without one is given one once. It can be renamed and recoloured, hidden from the sidebar, never deleted. */
export const DEFAULT_BOT_NAME = "DmzBot";
export const DEFAULT_BOT_COLOR: MascotColor = "chrome";

export interface DefaultBotMark {
  /** The person this DmzBot belongs to: their key in server mode, a Team Cloud member's lowercased email. Absent: the
   * place's own. */
  person?: string;
}

export interface DefaultBotFields {
  /** This bot is its place's (or, on a Team Cloud, its member's) DmzBot. Never deleted or archived. */
  defaultBot?: DefaultBotMark;
  /** Settings → General "Show DmzBot in the sidebar" is off: the bot keeps working, only its sidebar row is gone. */
  sidebarHidden?: boolean;
  /** Its person has seen DmzBot's first-launch welcome here and chose Add or Not now. */
  welcomed?: boolean;
}

export interface HelperIntroField extends HelperFollowupField {
  /** DmzBot's introduction. Clients that know it say it in the viewer's language with example asks; `text` is the
   * English fallback the model and older clients read. */
  helperIntro?: true;
}

export const defaultBotPerson = (bot: DefaultBotFields): string => personEntry(bot.defaultBot?.person ?? "");

/** The DmzBot a viewer sees as theirs: their own (by key in server mode, by email on a Team Cloud), else the place's. */
export function viewersDefaultBot<T extends DefaultBotFields>(bots: readonly T[], viewer?: string | null): T | undefined {
  const person = personEntry(viewer ?? "");
  return (person ? bots.find((bot) => bot.defaultBot && defaultBotPerson(bot) === person) : undefined)
    ?? bots.find((bot) => bot.defaultBot && !defaultBotPerson(bot));
}

/** A DmzBot hidden from the sidebar comes back when it is renamed or moved to another department, unless the same
 * change says whether to show it. Returns the patch to save. */
export function reshowWhenMoved<P extends { name?: string; section?: string; sidebarHidden?: boolean }>(
  bot: DefaultBotFields & { name: string; section?: string },
  patch: P,
): P {
  if (!bot.defaultBot || !bot.sidebarHidden || Object.hasOwn(patch, "sidebarHidden")) return patch;
  const renamed = patch.name !== undefined && patch.name.trim() !== bot.name.trim();
  const moved = Object.hasOwn(patch, "section") && (patch.section?.trim() ?? "") !== (bot.section?.trim() ?? "");
  return renamed || moved ? { ...patch, sidebarHidden: false } : patch;
}
