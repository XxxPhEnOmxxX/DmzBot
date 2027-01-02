// A personal plan's engine sign-in (layout.ts EngineFolder.personal: a Claude subscription) is one person's: no home
// shared by several, box or the team's place ever holds a copy. The team's Claude is its `claude setup-token`
// (drivers/claude-token.ts) or an API key.
import { rmSync } from "node:fs";

import type { SharedFile } from "./layout.ts";

/** In a home that is no one person's own (the team's, a group chat's, a conversation shared with someone), no personal
 * sign-in is kept: a copy found there is removed. */
export function settleOwnSignIns(files: readonly SharedFile[], own: boolean): void {
  if (own) return;
  for (const file of files) {
    try { rmSync(file.target, { force: true }); } catch {}
  }
}

