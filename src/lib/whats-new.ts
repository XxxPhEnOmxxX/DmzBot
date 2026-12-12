import { track } from "@/lib/analytics";
import { WHATS_NEW_NOTICE } from "@/lib/notices";

/** `server` opens Add your own server; `together` carries the notice of "This computer and My Cloud together". */
export type WhatsNewSlide = "server" | "together";

export interface WhatsNewView {
  slides: WhatsNewSlide[];
}

/**
 * Whether What's new carries the slide of "This computer and My Cloud together": where its corner notice would show (this
 * computer's own page, never a branded build's), while main calls it due (`due`, null until main answers) and it was
 * never drawn on screen before (`drawn`: an earlier launch showed the corner notice, which stays the one it gets). `kept`:
 * this page's carousel already showed the slide, which stays in it however main's answer reads now.
 */
export function togetherSlideDue({ here, due, drawn, kept }: { here: boolean; due: boolean | null; drawn: boolean; kept: boolean }): boolean | null {
  if (kept) return true;
  if (!here || due === false) return false;
  return due === null ? null : !drawn;
}

/** Add your own server sets a server up over SSH from the desktop app's own page only, where its bridge is. */
export const serverSetupHere = (local: boolean) => local && Boolean((window.ogb as { serverInstall?: unknown } | undefined)?.serverInstall);

/**
 * What's new, for everyone once, in this order: Add your own server where `server` (serverSetupHere); the notice of "This
 * computer and My Cloud together" where `together` (togetherSlideDue). "none" when no slide is for this page, which then
 * keeps What's new for a page that has one.
 */
export function whatsNewCarousel({ server, together = false }: { server: boolean; together?: boolean }): WhatsNewView | "none" {
  const slides: WhatsNewSlide[] = [
    ...(server ? ["server" as const] : []),
    ...(together ? ["together" as const] : []),
  ];
  return slides.length ? { slides } : "none";
}

export type WhatsNewAction = "seen" | "next" | "back" | "got_it" | "set_up_server" | "not_now" | "close";

/** Every step of every slide on `whats_new`. */
export function reportWhatsNew(action: WhatsNewAction, slide: WhatsNewSlide, campaign: string = WHATS_NEW_NOTICE) {
  track("whats_new", { action, slide, campaign });
}
