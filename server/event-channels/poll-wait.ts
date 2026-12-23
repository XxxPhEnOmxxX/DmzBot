export const MAX_ASKED_WAIT_MS = 24 * 3_600_000;

/** What a Retry-After header asks for, in seconds or as a date; null when there is none to follow. */
export function askedWait(header: string | null, now: number): number | null {
  const text = header?.trim() ?? "";
  const wait = /^\d{1,10}$/.test(text) ? Number(text) * 1_000 : /^[A-Z][a-z]{2}, .+ GMT$/.test(text) ? Date.parse(text) - now : NaN;
  return wait > 0 ? Math.min(wait, MAX_ASKED_WAIT_MS) : null;
}
