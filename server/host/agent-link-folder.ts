// The folder of one attended turn (2026-12-13-14 L6c): new, empty and inside the conversation's private folder, made
// before the engine starts and removed when the turn ends.
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const NAME = /^link-turn-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const entries = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
/** `rm` takes a link itself, never what it points to. */
const remove = (path: string) => rmSync(path, { recursive: true, force: true });

export function createLinkTurnFolders(dataDir: string) {
  const open = new Map<string, string>();
  // What a server that stopped in the middle of a turn left behind.
  const root = join(dataDir, "task-workspaces");
  for (const bot of entries(root)) {
    for (const thread of entries(join(root, bot))) {
      for (const name of entries(join(root, bot, thread))) if (NAME.test(name)) remove(join(root, bot, thread, name));
    }
  }

  const close = (threadId: string): void => {
    const path = open.get(threadId);
    if (!path) return;
    open.delete(threadId);
    remove(path);
  };
  return {
    /** The new folder of the turn that is about to start; a turn that never said it ended loses its own. */
    open(threadId: string, workspace: string): string {
      close(threadId);
      const path = join(workspace, `link-turn-${randomUUID()}`);
      mkdirSync(path, { mode: 0o700 });
      open.set(threadId, path);
      return path;
    },
    of: (threadId: string): string | null => open.get(threadId) ?? null,
    close,
  };
}
