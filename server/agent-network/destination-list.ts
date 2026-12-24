// A list of destinations as a person writes it, for the server's policy and a bot's own list: each one checked by
// parseDestination (policy.ts), trimmed, lowercased and kept once.
import { parseDestination } from "./policy.ts";

export const MAX_DESTINATIONS = 1000;
export const MAX_DESTINATION_LENGTH = 300;

/** The list as it is saved, or the first entry that is no public destination; null when `value` is no list of text. */
export function readDestinationList(value: unknown, max = MAX_DESTINATIONS): { list: string[] } | { invalid: string } | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const list = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") return null;
    const text = entry.trim().toLowerCase();
    if (text.length > MAX_DESTINATION_LENGTH || "error" in parseDestination(text)) return { invalid: text.slice(0, MAX_DESTINATION_LENGTH) };
    list.add(text);
  }
  return { list: [...list] };
}

const NOTE_LENGTH = 500;

/** What a change put in and took out, as an Audit log line holds it. */
export function destinationChange(before: readonly string[], after: readonly string[]): { added: string; removed: string } {
  const only = (a: readonly string[], b: readonly string[]) => a.filter((one) => !b.includes(one)).join(", ").slice(0, NOTE_LENGTH);
  return { added: only(after, before), removed: only(before, after) };
}
