// A place as the move menus list it (MoveTo.tsx).
import type { SavedServerStatus as ServerStatus } from "./saved-servers";

export type LivingPlaceKind = "this-computer" | "my-cloud" | "own-server";

/** Why a place can't take a new bot from here right now: a server's state as main checks it, one on a release from before
 * a page could be asked to make a bot (`old`), or the other of the two places together out of reach or asking for its
 * next update. */
export type PlaceBlock = Exclude<ServerStatus["state"], "connected"> | "old" | "offline";

/** How a new bot is made there: on this page; by the other place of the two together (main opens it, it makes the bot);
 * or by the window opening that saved place, which then makes the bot. */
export type MakeThere = { by: "here" } | { by: "together" } | { by: "open"; id: string };

export interface LivingPlace {
  /** `computer`, `cloud`, or a saved server's id. */
  key: string;
  kind: LivingPlaceKind;
  /** The person's own name for it: a server's, or a workspace of this computer's own. None for This computer and My
   * Cloud, which have words of their own. */
  name: string | null;
  here: boolean;
  make: MakeThere | null;
  /** Why `make` is null now. */
  block?: PlaceBlock;
  /** When a server's state began (ms). */
  since?: number;
}
