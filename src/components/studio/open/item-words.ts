import type { StudioItem } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

const STATES: Readonly<Record<string, LocaleKey>> = { off: "studio.state.off", disabled: "studio.state.off", paused: "studio.state.paused" };

/** A path is told by its last part; the whole of it is in the title. */
export const itemName = ({ family, name }: Pick<StudioItem, "family" | "name">): string => (family === "folder" ? name.split(/[\\/]/).findLast(Boolean) ?? name : name);

/** Where an item came from and how it is. `from`: the name of where, for who may know it. */
export function itemNote({ origin, state = "" }: Pick<StudioItem, "origin" | "state">, from?: string): string {
  const came = origin.kind === "own" ? t("studio.origin.own") : origin.kind === "blocked" ? t("studio.origin.blocked")
    : from ? t("studio.origin.inheritedFrom", { name: from }) : t("studio.origin.inherited");
  return Object.hasOwn(STATES, state) ? `${came} · ${t(STATES[state]!)}` : came;
}

/** Whether the bot goes without it, by the bot's own choice. */
export const isOut = ({ origin, state }: Pick<StudioItem, "origin" | "state">): boolean => origin.kind === "blocked" || state === "off" || state === "disabled";
