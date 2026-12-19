// Saved apps installed as launchers on this computer: only the desktop app did this, so on the web the state stays null
// and installing is unavailable.
import { useSyncExternalStore } from "react";
import type { LocalApp } from "../../shared/local-apps";

/** `desktop`: the apps whose icon is on the Desktop too; `canDesktop`: this desktop build can put one there. */
export type AppInstallState = { available: boolean; ids: ReadonlySet<string>; desktop?: ReadonlySet<string>; canDesktop?: boolean } | null;

let state: AppInstallState = null;
const listeners = new Set<() => void>();

function changed(next: AppInstallState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** null until a state is set. */
export function useAppInstall(): AppInstallState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export async function readInstalled(): Promise<void> {}

/** After the whole list of saved apps was read. */
export async function tidyInstalled(_ids: readonly string[]): Promise<void> {}

/** Rejects: there is no launcher to write. */
export async function installLocalApp(_app: Pick<LocalApp, "id" | "name" | "bot">): Promise<void> {
  throw new Error("unavailable");
}

export async function uninstallLocalApp(_id: string): Promise<void> {}

/** Rejects: there is no Desktop to put an icon on. */
export async function addLocalAppToDesktop(_app: Pick<LocalApp, "id" | "name" | "bot">): Promise<void> {
  throw new Error("unavailable");
}

export async function removeLocalAppFromDesktop(_id: string): Promise<void> {}

export const isInstalled = (id: string) => Boolean(state?.ids.has(id));

/** The app is gone for good: so is its launcher. */
export async function afterRemoved(id: string): Promise<void> {
  if (isInstalled(id)) await uninstallLocalApp(id).catch(() => undefined);
}

/** A renamed app's launcher takes the new name. */
export async function afterRenamed(app: LocalApp): Promise<void> {
  if (isInstalled(app.id)) await installLocalApp(app).catch(() => undefined);
}

/** Test seam. */
export function resetAppInstall(next: AppInstallState = null): void {
  changed(next);
}
