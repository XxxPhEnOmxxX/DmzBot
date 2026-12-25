// Each person's own folders of the sidebar (2026-12-13-11, D1): how that person arranges bots and rooms on their screen.
// It gives no access and reaches no prompt: it is read by GET/PUT /api/me/folders and by that person asking a bot
// (app-settings/registry-folders.ts), and only for them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import type { SidebarFolder } from "../shared/sidebar-folders.ts";

const ids = z.array(z.string().min(1).max(100)).max(1_000);
const list = z.array(z.object({ name: z.string().trim().min(1).max(60), bots: ids, rooms: ids }).strict()).max(100);
const file = z.record(z.string(), list);

const once = (values: string[]) => new Set(values).size === values.length;

export function createSidebarFolders(dataDir: string) {
  const path = join(dataDir, "sidebar-folders.json");
  const read = (): Record<string, SidebarFolder[]> => {
    try {
      return file.parse(JSON.parse(readFileSync(path, "utf8")));
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw cause;
    }
  };
  return {
    of: (person: string): SidebarFolder[] => read()[person] ?? [],
    /** Replaces the person's folders; their order is the order of the sidebar. */
    save(person: string, given: unknown): { folders: SidebarFolder[] } | { error: string } {
      const parsed = list.safeParse(given);
      if (!parsed.success) return { error: "send { folders }: each with a name of at most 60 characters, bots and rooms" };
      const folders = parsed.data;
      if (!once(folders.map((folder) => folder.name.toLowerCase()))) return { error: "Two folders cannot have the same name." };
      if (!once(folders.flatMap((folder) => folder.bots)) || !once(folders.flatMap((folder) => folder.rooms))) return { error: "A bot or room is in one folder at most." };
      writeFileAtomic(path, JSON.stringify({ ...read(), [person]: folders }), { mode: 0o600 });
      return { folders };
    },
  };
}
