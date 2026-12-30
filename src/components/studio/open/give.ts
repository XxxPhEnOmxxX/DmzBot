import { createContext } from "react";

/** A tool in an open node is given as its own node on the map is: by the same menu, or dragged by its row. */
export interface Give {
  /** Where the tool is in the tree, for who may give it to a group or to the whole company. */
  keyOf(item: string): string | undefined;
  /** The menu of that place, under `button`. */
  open(key: string, button: HTMLElement): void;
}

export const GiveContext = createContext<Give | null>(null);
