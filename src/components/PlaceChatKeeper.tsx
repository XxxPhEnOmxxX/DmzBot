import { useEffect, useRef } from "react";
import { closePlaceBot, isPlaceId, noteChosen } from "@/lib/place-chat";
import { useStoreSelector } from "@/state/store-select";

/** Keeps the store to what the person has open: a My Cloud bot opened in place goes once they choose anything else. */
export function PlaceChatKeeper() {
  const chosen = useStoreSelector((state) => state.selectedId);
  const held = useRef<string | null>(null);
  useEffect(() => {
    noteChosen(chosen);
    const was = held.current;
    held.current = isPlaceId(chosen) ? chosen : null;
    if (was && was !== chosen) closePlaceBot(was);
  }, [chosen]);
  return null;
}
