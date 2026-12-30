import { createContext, type ReactNode } from "react";
import type { Family, OpenWhat } from "@/lib/studio/config/open-nodes";

/** Set where the card is a whole page: a family is then a line of it that opens in place, and not a node of its own. */
export const CardPageContext = createContext<{ open: OpenWhat; inside: (family: Family) => ReactNode } | null>(null);
