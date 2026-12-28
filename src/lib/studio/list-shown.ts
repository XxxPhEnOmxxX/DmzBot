// Whether the Studio shows as the list or as the map (2026-12-27-86): the list on a phone and the map elsewhere, until the
// person chooses, and then their choice for the life of the tab.
import { useState } from "react";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";

const KEY = "dmz-studio-shows";

function readChoice(): boolean | null {
  try { const kept = sessionStorage.getItem(KEY); return kept === "list" ? true : kept === "map" ? false : null; } catch { return null; }
}

export function useListShown(): [boolean, (list: boolean) => void] {
  const phone = useMediaQuery(PHONE_LAYOUT), [chosen, setChosen] = useState(readChoice);
  return [chosen ?? phone, (list) => {
    setChosen(list);
    try { sessionStorage.setItem(KEY, list ? "list" : "map"); } catch {}
  }];
}
