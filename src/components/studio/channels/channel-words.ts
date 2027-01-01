import { namesLocale } from "@/lib/clock-time";
import { t } from "@/lib/i18n";
import { en, type LocaleKey } from "@/locales";
import type { GapReason, MessengerLinkView, MessengerPermission, MessengerState, MessengerView, RefusedBecause } from "../../../../shared/messengers";

const STATES: Readonly<Record<string, LocaleKey>> = {
  on: "studio.channels.state.on", off: "studio.channels.state.off", connecting: "studio.channels.state.connecting", pairing: "studio.channels.state.pairing", down: "studio.channels.state.down",
} satisfies Record<Exclude<MessengerState, "refused">, LocaleKey>;
const REFUSED: Readonly<Record<RefusedBecause, LocaleKey>> = {
  banned: "studio.channels.state.banned", "signed-out": "studio.channels.state.signedOut", credentials: "studio.channels.state.credentials", "in-use": "studio.channels.state.inUse", unpaired: "studio.channels.state.unpaired",
};
/** How its connection is doing, and why the service refused it. */
export function channelState({ state, why }: Pick<MessengerView, "why"> & { state: string }): string {
  // The Studio's reading says that it was refused and not why.
  const key = state === "refused" ? (why && REFUSED[why]) || "studio.channels.state.refused" : STATES[state];
  return key ? t(key) : state;
}

/** A kind's own words, under `messengers.kind.<kind>.<part>`; null where it has none, so that no screen needs to know a service. */
export function kindText(kind: string, part: string, params?: Record<string, string | number>): string | null {
  const key = `messengers.kind.${kind}.${part}`;
  return key in en ? t(key as LocaleKey, params) : null;
}

/** That the service lets the account start nothing, and until when if it said. */
export function limitedText({ kind, limited }: Pick<MessengerView, "kind" | "limited">): string | null {
  if (!limited) return null;
  if (limited.until === null) return kindText(kind, "limitedUndated");
  const date = new Intl.DateTimeFormat(namesLocale(), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(limited.until);
  return kindText(kind, "limited", { date });
}

export const permissionName = (name: MessengerPermission): string => t(`studio.channels.permission.${name}`);
export const gapText = (gap: GapReason): string => t(`studio.channels.gap.${gap}`);
export const linkName = ({ to }: Pick<MessengerLinkView, "to">): string => ("bot" in to ? to.name : t("studio.channels.ownBot"));
