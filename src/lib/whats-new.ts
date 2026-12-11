import { track } from "@/lib/analytics";
import { reportModelgoOffer, type ModelgoOfferAction } from "@/lib/modelgo-offer";
import { WHATS_NEW_NOTICE } from "@/lib/notices";

/** `server` opens Add your own server; `modelgo` is the sponsor's; `together` carries the notice of "This computer and My
 * Cloud together". */
export type WhatsNewSlide = "server" | "modelgo" | "together";

export interface WhatsNewView {
  slides: WhatsNewSlide[];
  /** The sponsor's slide offers Add key: this person may save a key here. */
  addKey?: boolean;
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
 * What's new, for everyone once, in this order: Add your own server where `server` (serverSetupHere); the sponsor's where
 * `modelgo` (its corner card's own rules); the notice of "This computer and My Cloud together" where `together`
 * (togetherSlideDue). "none" when no slide is for this page, which then keeps What's new for a page that has one.
 */
export function whatsNewCarousel({ server, modelgo, addKey, together = false }: { server: boolean; modelgo: boolean; addKey: boolean; together?: boolean }): WhatsNewView | "none" {
  const slides: WhatsNewSlide[] = [
    ...(server ? ["server" as const] : []),
    ...(modelgo ? ["modelgo" as const] : []),
    ...(together ? ["together" as const] : []),
  ];
  return slides.length ? { slides, addKey } : "none";
}

export type WhatsNewAction = "seen" | "next" | "back" | "got_it" | "set_up_server" | "get_key" | "add_key" | "not_now" | "close";

const SPONSOR_STEPS: Partial<Record<WhatsNewAction, ModelgoOfferAction>> = { seen: "shown", get_key: "get_key", add_key: "add_key", not_now: "not_now", close: "close" };

/** Every step of every slide on `whats_new`; the sponsor's slide also on `modelgo_offer`, as its card is counted. */
export function reportWhatsNew(action: WhatsNewAction, slide: WhatsNewSlide, campaign: string = WHATS_NEW_NOTICE) {
  track("whats_new", { action, slide, campaign });
  const sponsor = slide === "modelgo" ? SPONSOR_STEPS[action] : undefined;
  if (sponsor) reportModelgoOffer(sponsor, "popup", campaign);
}
