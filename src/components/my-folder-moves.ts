import type { Dispatch } from "react";

import { fileInFolder, folderNameOf } from "@/lib/my-folders";
import { changeMyFolders } from "@/lib/use-my-folders";
import type { Action } from "@/state/store";

const failed = (dispatch: Dispatch<Action>) => (message: string) => dispatch({ type: "error", message });

/** Files bots in one of the person's folders; anything else takes them out of the folder they are in. */
export function assignBots(dispatch: Dispatch<Action>, bots: readonly { id: string }[], to: string): void {
  const ids = bots.map((bot) => bot.id);
  changeMyFolders((current) => fileInFolder(current, "bots", ids, folderNameOf(to)), failed(dispatch));
}

export function fileRoom(dispatch: Dispatch<Action>, groupId: string, folder: string | null): void {
  changeMyFolders((current) => fileInFolder(current, "rooms", [groupId], folder), failed(dispatch));
}
