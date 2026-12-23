import { isoDate } from "./registry/kinds.ts";

/** What a time cursor goes back by: a system may write a change a little after the hour it gives it. */
export const CURSOR_MARGIN_MS = 5 * 60_000;

export const CURSOR_AS = ["value", "date", "epoch-seconds", "epoch-ms"] as const;
export type CursorAs = (typeof CURSOR_AS)[number];

const dateText = (at: number) => new Date(at).toISOString().replace(".000Z", "Z");

/** Where a first reading starts: a time from now, so it need not bring everything there is; null asks for it all. */
export function startCursor(as: CursorAs, now: number): string | number | null {
  return as === "value" ? null : as === "date" ? dateText(now) : as === "epoch-ms" ? now : Math.floor(now / 1_000);
}

/** What goes in place of "@cursor"; null when the last value is not of the form the flow says. */
export function sentCursor(last: string | number | null, as: CursorAs): string | number | null {
  if (as === "value" || last === null) return last;
  if (as === "date") {
    const at = isoDate(last);
    return at === null ? null : dateText(Date.parse(at) - CURSOR_MARGIN_MS);
  }
  const back = Number(last) - CURSOR_MARGIN_MS / (as === "epoch-ms" ? 1 : 1_000);
  return !Number.isFinite(back) ? null : typeof last === "string" ? String(back) : back;
}
