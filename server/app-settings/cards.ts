// The settings a bot can ask the app to show in chat as the real control (app_settings show_card). The bot picks an id
// from this list and hears one fixed status back. The person works the control; the row stores the id and fixed words.
import type { SettingsCardId } from "../../shared/app-settings.ts";

export interface SettingsCard {
  label: string;
  where: string;
  /** For the tool's schema: the questions this card answers. Left out where a refusal names the card instead, so the
   * schema, which every turn pays for, carries its id alone. */
  when?: string;
  /** The row's text: what a client without the control shows, and all a bot ever reads of the card. */
  text: string;
  /** What the bot is told to say around the card. */
  guide: string;
  /** Where the control is in Settings, when that is not `where` → `label`. */
  path?: string;
}

export const SETTINGS_CARDS: Record<SettingsCardId, SettingsCard> = {
  "ai-sign-in": {
    label: "AI sign-in",
    where: "Settings → AI",
    when: "when the person wants to sign in to an AI account (Claude, ChatGPT or Codex, Antigravity), or one is signed out",
    text: "AI sign-in: the person signs in to their AI accounts in Settings → AI → Providers.",
    guide: "Tell the user in one plain sentence to sign in on the AI they want in the card; their account never passes through you. Once it shows signed in, they can send their message again.",
    path: "Settings → AI → Providers",
  },
  "released-addresses": {
    label: "Released internal addresses",
    where: "Settings → Security",
    text: "Released internal addresses: the person releases a data source in Settings → Security → Released internal addresses.",
    guide: "Tell the user in one plain sentence to check the address in the card and release it if it is theirs; then they can ask for the load again.",
  },
};

/** Fixed words only, never the address. */
export function cardShownStatus(card: SettingsCard): string {
  return `Card shown: ${card.label}. Only the user can change it; you cannot, and you never see what the card shows. ${card.guide}`;
}

/** A room draws no settings control: the bot is told so, and where the person finds it. */
export function cardNotInRoom(card: SettingsCard): string {
  return `No card shown: a settings control is not drawn in a room. Tell the user in one line to open ${card.path ?? `${card.where} → ${card.label}`} in DmzBot, or to ask you in your own chat, where you can show it.`;
}
