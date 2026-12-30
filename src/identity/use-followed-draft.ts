// What a group's form holds, as both Settings → Groups and the group's node read what the server sends while someone types.
import { useState } from "react";

/** As the server stores a name or label: trimmed, composed. */
export const same = (a: unknown, b: unknown) => (typeof a === "string" && typeof b === "string" ? a.trim().normalize("NFC") === b.trim().normalize("NFC") : a === b);

/** A newer `saved` arrived: a field nobody touched follows it, one being typed stays, and `overtaken` says so. */
export function useFollowedDraft<T extends object>(saved: T) {
  const [draft, setDraft] = useState(saved);
  const [base, setBase] = useState(saved);
  const [overtaken, setOvertaken] = useState(false);
  const keys = Object.keys(saved) as (keyof T)[];
  if (keys.some((key) => saved[key] !== base[key])) {
    const next = { ...draft };
    for (const key of keys) {
      if (same(draft[key], base[key])) next[key] = saved[key];
      else if (!same(base[key], saved[key]) && !same(draft[key], saved[key])) setOvertaken(true);
    }
    setBase(saved);
    setDraft(next);
  }
  return { draft, setDraft, overtaken };
}
