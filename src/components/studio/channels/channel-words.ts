import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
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

export const permissionName = (name: MessengerPermission): string => t(`studio.channels.permission.${name}`);
export const gapText = (gap: GapReason): string => t(`studio.channels.gap.${gap}`);
export const linkName = ({ to }: Pick<MessengerLinkView, "to">): string => ("bot" in to ? to.name : t("studio.channels.ownBot"));
