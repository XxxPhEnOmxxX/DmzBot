import { createContext } from "react";

import type { SlotNaming } from "@/lib/flow-words";

/** Who is in each slot, by name: told once by the editor for the board, the list, the panel and the test to say the same. */
export const SlotNames = createContext<SlotNaming>({});
