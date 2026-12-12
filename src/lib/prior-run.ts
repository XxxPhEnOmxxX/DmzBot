// Read before main.tsx's first-paint writes: applySkin stamps dmz-skin on every boot.
const PRIOR_RUN_KEYS = ["dmz-skin", "dmz-installed", "dmz-email-gate", "dmz-drafts", "dmz-show-threads"];

export function hasPriorRun(store: Pick<Storage, "getItem"> | undefined): boolean {
  try {
    return PRIOR_RUN_KEYS.some((key) => store?.getItem(key) != null);
  } catch {
    return false;
  }
}
