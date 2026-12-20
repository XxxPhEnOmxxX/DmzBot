import type { CSSProperties } from "react";

export const GLASS_POPUP_GUTTER = 24;

export function glassPopupFrameStyle(): CSSProperties {
  // SAFETY: React passes custom properties through; CSSProperties just does not list them.
  return { "--glass-popup-top": `${GLASS_POPUP_GUTTER}px` } as CSSProperties;
}
