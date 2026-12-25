import type { Dispatch } from "react";

import { moveBotsToSection } from "./bot-sections";
import { fileInFolder, folderNameOf } from "@/lib/my-folders";
import { changeMyFolders, myFolders } from "@/lib/use-my-folders";
import type { Action } from "@/state/store";

const failed = (dispatch: Dispatch<Action>) => (message: string) => dispatch({ type: "error", message });

/** Puts bots where the person chose. A personal folder files them for this person only; `""` takes them out of their
 * folder, or with none, out of the workspace's section; a workspace section leaves the folder and moves them as before.
 * `bots` carry the workspace's section, not the folder the sidebar draws them in. */
export function assignBots(dispatch: Dispatch<Action>, bots: readonly { id: string; section?: string | null }[], to: string): void {
  const ids = bots.map((bot) => bot.id);
  const folder = folderNameOf(to);
  if (folder !== null) return changeMyFolders((current) => fileInFolder(current, "bots", ids, folder), failed(dispatch));
  const inOne = new Set(myFolders().flatMap((each) => each.bots));
  const filed = ids.filter((id) => inOne.has(id));
  if (filed.length) changeMyFolders((current) => fileInFolder(current, "bots", filed, null), failed(dispatch));
  const moved = bots.filter(({ id, section }) => (to ? (section ?? "") !== to : !inOne.has(id) && Boolean(section))).map((bot) => bot.id);
  if (moved.length) moveBotsToSection(dispatch, moved, to);
}

export function fileRoom(dispatch: Dispatch<Action>, groupId: string, folder: string | null): void {
  changeMyFolders((current) => fileInFolder(current, "rooms", [groupId], folder), failed(dispatch));
}
