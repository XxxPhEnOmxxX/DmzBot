import type { StudioItem } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { PERSON_CHANNEL } from "@/lib/studio/in-words";
import type { LocaleKey } from "@/locales";

const STATES: Readonly<Record<string, LocaleKey>> = { off: "studio.state.off", disabled: "studio.state.off", paused: "studio.state.paused" };
/** How a person is on each channel; of the web, how their account is. */
const CHANNEL_STATES: Readonly<Record<string, LocaleKey>> = {
  active: "studio.channel.active", invited: "identity.people.invited", inactive: "org.personOff", linked: "studio.channel.linked",
  asked: "studio.channel.asked", waiting: "studio.channel.waiting", again: "studio.channel.again", open: "studio.channel.open",
};

/** A path is told by its last part; the whole of it is in the title. */
export const itemName = ({ family, name }: Pick<StudioItem, "family" | "name">): string => (family === "folder" ? name.split(/[\\/]/).findLast(Boolean) ?? name : name);

/** Where an item came from and how it is. `from`: the name of where, for who may know it. */
export function itemNote({ family, origin, state = "" }: Pick<StudioItem, "family" | "origin" | "state">, from?: string): string {
  // A channel is the person's own always: only how it is says something.
  if (family === PERSON_CHANNEL) return Object.hasOwn(CHANNEL_STATES, state) ? t(CHANNEL_STATES[state]!) : "";
  const came = origin.kind === "own" ? t("studio.origin.own") : origin.kind === "blocked" ? t("studio.origin.blocked")
    : from ? t("studio.origin.inheritedFrom", { name: from }) : t("studio.origin.inherited");
  return Object.hasOwn(STATES, state) ? `${came} · ${t(STATES[state]!)}` : came;
}

/** Whether the bot goes without it, by the bot's own choice. */
export const isOut = ({ origin, state }: Pick<StudioItem, "origin" | "state">): boolean => origin.kind === "blocked" || state === "off" || state === "disabled";
