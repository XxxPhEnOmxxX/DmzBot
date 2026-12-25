// What a person changed in an entry channel and has not saved, in this browser alone. It may hold instructions they
// wrote, so it goes on saving, discarding and signing out. It never holds an event tested or a channel's
// secret, and goes too when the server finds in it what looks like one.
import type { ChannelEdit } from "../../shared/event-channel-edits";

/** Each item is one gesture, which undo takes back whole. */
export type DraftSteps = readonly (readonly ChannelEdit[])[];
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** In characters: four times the largest flow a server takes. */
export const DRAFT_LIMIT = 256 * 1024;
const PREFIX = "dmz-channel-draft:";
const draftKey = (person: string, channel: string | null) => `${PREFIX}${person}:${channel ?? "new"}`;

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const link = (value: unknown): boolean => Array.isArray(value) && value.length === 2 && value.every((end) => typeof end === "string");
function isEdit(edit: unknown): edit is ChannelEdit {
  if (!record(edit)) return false;
  if ("add" in edit) return record(edit.add) && typeof edit.add.id === "string" && typeof edit.add.type === "string";
  if ("set" in edit) return typeof edit.set === "string" && record(edit.options);
  if ("remove" in edit) return typeof edit.remove === "string";
  if ("link" in edit) return link(edit.link);
  if ("unlink" in edit) return link(edit.unlink);
  if ("slot" in edit) return typeof edit.slot === "string" && (edit.to === null || (record(edit.to) && (Array.isArray(edit.to.bots) || typeof edit.to.team === "string" || typeof edit.to.unit === "string")));
  return record(edit.channel);
}

export function readDraft(person: string, channel: string | null, store: Store = localStorage): DraftSteps {
  try {
    const kept: unknown = JSON.parse(store.getItem(draftKey(person, channel)) ?? "[]");
    return Array.isArray(kept) && kept.every((step) => Array.isArray(step) && step.length > 0 && step.every(isEdit)) ? kept as DraftSteps : [];
  } catch { return []; }
}

const SIGNED_OUT = "dmz-channel-drafts-cleared";
let signedOut = false;
/** Listens for another tab signing out: this one then keeps nothing more until it loads again, which signing in does. */
export function hearSignOut(): () => void {
  const hear = ({ key, newValue }: StorageEvent) => { if (key === SIGNED_OUT && newValue !== null) signedOut = true; };
  window.addEventListener("storage", hear);
  return () => window.removeEventListener("storage", hear);
}

/** False when it could not be kept: too large, a browser that keeps nothing, or a person who signed out. No older version of it stays behind. */
export function saveDraft(person: string, channel: string | null, steps: DraftSteps, store: Store = localStorage): boolean {
  const key = draftKey(person, channel), text = JSON.stringify(steps);
  try {
    store.removeItem(key);
    if (!steps.length) return true;
    if (signedOut) return false;
    if (text.length > DRAFT_LIMIT) return false;
    store.setItem(key, text);
    return true;
  } catch { return false; }
}

/** Everyone's in this browser: whoever signs out leaves none behind. */
export function clearDrafts(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
    // Written for the other tabs to hear, and gone at once.
    localStorage.setItem(SIGNED_OUT, "1");
    localStorage.removeItem(SIGNED_OUT);
  } catch {}
}
