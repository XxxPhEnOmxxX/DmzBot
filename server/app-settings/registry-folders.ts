// The asking person's own folders of the sidebar (2026-12-13-11, D1), arranged by asking. Shared groups are the organization's (the Groups page).
import { z } from "zod";

import type { SidebarFolder } from "../../shared/sidebar-folders.ts";
import { createSidebarFolders } from "../sidebar-folders.ts";
import { settingsAs } from "./owner-scope.ts";
import type { SettingEntry, WritableSpec } from "./registry.ts";

interface Named {
  id: string;
  name: string;
}

export interface FolderSettingDeps {
  of(person: string): SidebarFolder[];
  save(person: string, folders: unknown): { folders: SidebarFolder[] } | { error: string };
  /** The bots and rooms this person's own sidebar shows. */
  seen(person: string): { bots: readonly Named[]; rooms: readonly Named[] };
}

const ids = z.array(z.string().max(100)).max(1_000).default([]);
const folderList = z.array(z.object({ name: z.string().max(200), bots: ids, rooms: ids }).strict()).max(100);
const NOBODY = "Folders are each person's own: ask in your own conversation with this bot.";

export function folderSettings(dataDir: string, store: { bots: readonly (Named & { hidden?: boolean })[]; groups: readonly Named[] },
  view: (person: string) => { bot(id: string): boolean; group(id: string): boolean }): FolderSettingDeps {
  const folders = createSidebarFolders(dataDir);
  return {
    of: folders.of,
    save: folders.save,
    seen: (person) => {
      const theirs = view(person);
      return { bots: store.bots.filter((bot) => !bot.hidden && theirs.bot(bot.id)), rooms: store.groups.filter((room) => theirs.group(room.id)) };
    },
  };
}

export function folderEntries(deps: FolderSettingDeps, writable: (spec: WritableSpec) => SettingEntry): SettingEntry[] {
  // Security invariant: only who asked in their own conversation is read or written, never whoever a routine or room runs for.
  const asker = () => (settingsAs.getStore()?.asked ? settingsAs.getStore()!.person : null);
  const current = () => { const person = asker(); return person ? deps.of(person) : []; };
  /** An id the person does not see reads as one that does not exist; one they had filed before stays theirs to keep. */
  const unknown = (person: string, folders: SidebarFolder[]): string | null => {
    const seen = deps.seen(person), had = deps.of(person);
    for (const kind of ["bots", "rooms"] as const) {
      const known = new Set([...seen[kind].map((item) => item.id), ...had.flatMap((folder) => folder[kind])]);
      const id = folders.flatMap((folder) => folder[kind]).find((each) => !known.has(each));
      if (id !== undefined) return `You have no ${kind === "bots" ? "bot" : "room"} with the id ${id}. Use list_bots or list_rooms for the ids.`;
    }
    return null;
  };
  return [writable({
    id: "sidebar.folders", label: "My sidebar folders", where: "sidebar",
    help: "The asking person's own folders in their sidebar; only their screen changes (bots.groups is the groups everyone shares). Send every folder, in order; a bot or room is in one at most.",
    synonyms: ["folder", "folders", "my folders", "organize", "organise", "tidy"], value: folderList, allowed: 'an array of {"name", "bots": [bot ids], "rooms": [room ids]}',
    current, read: () => (asker() ? JSON.stringify(current()) : NOBODY),
    describe: (folders: SidebarFolder[]) => {
      const person = asker();
      if (!person) return { refusal: NOBODY };
      const refusal = unknown(person, folders);
      if (refusal) return { refusal };
      const names = new Map([...deps.seen(person).bots, ...deps.seen(person).rooms].map((item) => [item.id, item.name]));
      const said = folders.map((folder) => `${folder.name} (${[...folder.bots, ...folder.rooms].map((id) => names.get(id) ?? id).join(", ") || "empty"})`);
      return { change: said.length ? `Set your folders: ${said.join("; ")}` : "Remove your folders" };
    },
    write: async (folders: SidebarFolder[]) => {
      const person = asker();
      if (!person) return NOBODY;
      const refusal = unknown(person, folders);
      if (refusal) return refusal;
      const saved = deps.save(person, folders);
      return "error" in saved ? saved.error : null;
    },
  })];
}
