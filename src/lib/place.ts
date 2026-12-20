import { builtInBrowserEnabled, type FeatureFlagConfig } from "@/lib/feature-flags";
import { toolSurfaceKind } from "../../shared/tool-surface";
import type { Bot, Task } from "@/state/store";
import type { LocaleKey } from "@/locales";

export type Place = "cloud" | "vm" | "local" | "browser";
export const PLACES: readonly Place[] = ["cloud", "vm", "local", "browser"];
export type EffectivePlace = Place | "auto" | "off";

/** A conversation pinned to a VM or to this computer is pinned to the built-in browser: a server has neither. */
export const pinnedPlace = <P extends EffectivePlace | undefined>(surface: P): P | "browser" => surface === "vm" || surface === "local" ? "browser" : surface;

export function effectivePlace(bot: Pick<Bot, "computer">, task?: Pick<Task, "surface"> | null): EffectivePlace {
  if (bot.computer === "off") return "off";
  return pinnedPlace(task?.surface) ?? bot.computer ?? "auto";
}

/** A saved "local" or "vm" names a computer a server does not have: the turn runs with the bot's browser when that is
 * on, and with nothing otherwise. This is what to show for it; the saved value stays. */
export function shownPlace<P extends EffectivePlace | undefined>(place: P, bot: Pick<Bot, "browser">, config: FeatureFlagConfig | null | undefined): Exclude<P, "local" | "vm"> | "browser" | "off" {
  if (place !== "local" && place !== "vm") return place as Exclude<P, "local" | "vm">;
  return builtInBrowserEnabled(config) && bot.browser !== false ? "browser" : "off";
}

/** The place the person pinned this conversation to; a place Auto picked and recorded for it is not their pin. */
export function personPin(task?: Pick<Task, "surface" | "surfaceAuto"> | null): Place | undefined {
  return task?.surfaceAuto ? undefined : pinnedPlace(task?.surface);
}

export function isComputerPlace(place: EffectivePlace): place is "cloud" | "vm" | "local" {
  return place === "cloud" || place === "vm" || place === "local";
}

export function placeLabelKey(place: EffectivePlace): LocaleKey {
  return `place.${place}` as LocaleKey;
}

export function toolPlace(toolName: string, effective: EffectivePlace): Place | null {
  const kind = toolSurfaceKind(toolName);
  if (kind === "browser") return "browser";
  if (kind === "computer") return isComputerPlace(effective) ? effective : null;
  return null;
}

/** Where a running tool call is using the bot's screen right now (its browser or its computer), so the chat can offer
 * to watch it; null when none is. Only the live calls matter, and they sit at the end of the transcript. A call that
 * already finished (ok set) does not count, even while the turn goes on. */
export function liveScreenPlace(messages: readonly { id: string; tool?: { name: string; ok?: boolean } | null }[], liveTools: ReadonlySet<string>, effective: EffectivePlace): Place | null {
  let left = liveTools.size;
  for (let index = messages.length - 1; index >= 0 && left > 0; index--) {
    const message = messages[index];
    if (!liveTools.has(message.id)) continue;
    left--;
    const place = message.tool && message.tool.ok === undefined ? toolPlace(message.tool.name, effective) : null;
    if (place) return place;
  }
  return null;
}
