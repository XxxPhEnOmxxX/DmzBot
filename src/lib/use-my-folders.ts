import { useEffect, useSyncExternalStore } from "react";

import type { SidebarFolder } from "../../shared/sidebar-folders";
import { api } from "@/state/store";

// One copy for the sidebar and its menus: the person's folders, as the server last had them or the last change made here.
const NONE: SidebarFolder[] = [];
let folders = NONE;
let asked = false;
let version = 0;
let saves: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
const show = (next: SidebarFolder[]) => {
  folders = next;
  for (const listener of listeners) listener();
};

async function load(): Promise<void> {
  const at = version;
  // Quiet: a server without personal folders leaves the sidebar as it was.
  const answer = await api<{ folders?: SidebarFolder[] }>("/api/me/folders").catch(() => null);
  if (at === version && Array.isArray(answer?.folders)) show(answer.folders);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Shows `change` at once and saves it; a refused save brings the server's copy back and tells the person. */
export function changeMyFolders(change: (current: SidebarFolder[]) => SidebarFolder[], failed: (message: string) => void): void {
  const next = change(folders);
  version += 1;
  show(next);
  saves = saves
    .then(() => api("/api/me/folders", { method: "PUT", body: JSON.stringify({ folders: next }) }))
    .catch((cause) => {
      failed(cause instanceof Error ? cause.message : String(cause));
      return load();
    });
}

export const myFolders = (): SidebarFolder[] => folders;

export const useMyFolders = (): SidebarFolder[] => useSyncExternalStore(subscribe, () => folders, () => NONE);

/** Asked for once by the sidebar, which draws them; its menus only read the copy. Another device's change is seen on
 * coming back to this one. */
export function useLoadMyFolders(): void {
  useEffect(() => {
    if (asked) return;
    asked = true;
    void load();
    globalThis.window?.addEventListener("focus", () => void load());
  }, []);
}

export function forgetMyFoldersForTests(): void {
  folders = NONE;
  asked = false;
  version += 1;
}
