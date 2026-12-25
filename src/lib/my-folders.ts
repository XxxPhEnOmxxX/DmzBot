import type { SidebarFolder } from "../../shared/sidebar-folders";
import { userSectionId, userSectionName } from "./sidebar-layout";

/** In the sidebar's own copy of a bot or room, the "section" of one the person filed: a mark no name typed there has, so
 * a folder and a workspace section of the same name stay two lists. */
const MARK = "\u2063";
export const folderMarker = (name: string) => `${MARK}${name}`;
export const folderNameOf = (section: string): string | null => (section.startsWith(MARK) ? section.slice(MARK.length) : null);

type Kind = "bots" | "rooms";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The items as this person's sidebar draws them: a filed one under its folder instead of the workspace's section. */
export function inFolders<T extends { id: string; section?: string | null }>(folders: readonly SidebarFolder[], items: T[], kind: Kind): T[] {
  if (!folders.length) return items;
  const at = new Map(folders.flatMap((folder) => folder[kind].map((id) => [id, folder.name] as const)));
  return items.map((item) => (at.has(item.id) ? { ...item, section: folderMarker(at.get(item.id)!) } : item));
}

/** `ids` leave whatever folder they were in and, with a name, go into that one, made if there is none. */
export function fileInFolder(folders: readonly SidebarFolder[], kind: Kind, ids: readonly string[], name: string | null): SidebarFolder[] {
  const rest = folders.map((folder) => (folder[kind].some((id) => ids.includes(id)) ? { ...folder, [kind]: folder[kind].filter((id) => !ids.includes(id)) } : folder));
  const wanted = name?.trim();
  if (!wanted) return rest;
  const into = rest.findIndex((folder) => same(folder.name, wanted));
  if (into < 0) return [...rest, { name: wanted, bots: [], rooms: [], [kind]: [...ids] }];
  return rest.map((folder, index) => (index === into ? { ...folder, [kind]: [...folder[kind], ...ids] } : folder));
}

/** Unchanged when another folder already has the new name. */
export function renameFolder(folders: readonly SidebarFolder[], from: string, to: string): SidebarFolder[] {
  const name = to.trim();
  if (!name || folders.some((folder) => folder.name !== from && same(folder.name, name))) return [...folders];
  return folders.map((folder) => (folder.name === from ? { ...folder, name } : folder));
}

export const deleteFolder = (folders: readonly SidebarFolder[], name: string): SidebarFolder[] => folders.filter((folder) => folder.name !== name);

export const orderFolders = (folders: readonly SidebarFolder[], names: readonly string[]): SidebarFolder[] =>
  [...folders].sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));

/** What the sections hook needs of the folders: their section names in the person's order, and the save of a new one. */
export interface FolderOrder {
  order: readonly string[];
  save(names: string[]): void;
}

/** The sidebar's section ids with the folders among them in the person's order, every other one where it was. */
export function inFolderOrder(ids: string[], order: readonly string[]): string[] {
  const own = order.map(userSectionId).filter((id) => ids.includes(id));
  let next = 0;
  return ids.map((id) => (own.includes(id) ? own[next++]! : id));
}

/** The folder section names a list of section ids holds, in its order. */
export const folderSections = (ids: readonly string[]): string[] => ids.map((id) => userSectionName(id) ?? "").filter((name) => folderNameOf(name) !== null);
