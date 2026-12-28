import { useSyncExternalStore } from "react";

export function useMediaQuery(query: string, fallback = false): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query) : null;
      if (!media) return () => {};
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : fallback),
    () => fallback,
  );
}

export const TWO_SIDE_PANELS_FIT = "(min-width: 1536px)";

/** The rail (56), the open bot list (280), a chat of at least 440 and any side panel (the widest are up to 460). */
export const SIDEBAR_AND_PANEL_FIT = "(min-width: 1280px)";

/** The rail (56), the open bot list (280), a chat of at least 440 and a side panel of 320 or less (sidebar-fold.ts). */
export const SIDEBAR_AND_NARROW_PANEL_FIT = "(min-width: 1096px)";

/** The rail (56), the open bot list (280), a chat of at least 320 and Simple's bot panel (370); narrower, that panel floats over the
 * chat instead of folding the sidebar (sidebar-fold.ts). */
export const SIDEBAR_AND_BOT_PANEL_FIT = "(min-width: 1026px)";

/** Tailwind's md breakpoint. */
export const SIDEBAR_INLINE = "(min-width: 768px)";

/** The rail (56), the open bot list (280), one step of an entry channel's board (16 + 248) and the panel over it (380); narrower, the
 * flow is a list. */
export const STEP_AND_PANEL_FIT = "(min-width: 980px)";

/** Tailwind's lg breakpoint: an entry channel's side panel stands beside its board, not over it. */
export const PANEL_BESIDE_BOARD = "(min-width: 1024px)";

/** Below Tailwind's md breakpoint: the phone layout, where the sidebar is a full-screen bot list. */
export const PHONE_LAYOUT = "(max-width: 767.98px)";

/** Where Tailwind's `max-md:` styles apply. It follows the browser's text size, which PHONE_LAYOUT does not. */
export const BELOW_MD = "(width < 48rem)";

/** A touch screen, the same test as styles.css's `touch:` variant. */
export const TOUCH_SCREEN = "(hover: none), (pointer: coarse)";
