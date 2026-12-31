// Skills imported from a person's own MCP server: who they are for, and why they never move to a place others read.
// A leaf module, so skills.ts can use it without a cycle.

import type { ImportedSkillEntry } from "./imported-skills.ts";
import type { LibrarySkillListing } from "./skill-library.ts";
import type { Store } from "./store.ts";

/** Asks only which skills there are: no file is checked against what was reviewed, so each is told as off. One is made for
 * one answer about many bots and dropped with it, for it keeps the library's list and what came in from this computer,
 * which are the same for them all, and what it asked the disk and the engines (reading-memo.ts). */
export interface SkillNames { library?: LibrarySkillListing[]; imported?: Record<string, ImportedSkillEntry>; asked?: Map<string, unknown> }
/** Who a turn or a screen is for: the conversation it runs in, and the person looking when there is one. */
export interface SkillViewContext { threadId?: string; person?: string | null; names?: SkillNames }
export type SkillOwnerView = (input: { botId: string; owner: string; threadId?: string; person?: string | null }) => boolean;
let skillOwnerView: SkillOwnerView | null = null;
/** Decides whether a skill imported from a person's own MCP server reaches a turn or screen. With no hook installed it is hidden. */
export function setSkillOwnerView(hook: SkillOwnerView | null): void { skillOwnerView = hook; }
export function skillVisible(botId: string, entry: { owner?: string }, view: SkillViewContext): boolean {
  if (entry.owner === undefined) return true;
  try {
    return skillOwnerView?.({ botId, owner: entry.owner, ...(view.threadId !== undefined ? { threadId: view.threadId } : {}), ...(view.person !== undefined ? { person: view.person } : {}) }) === true;
  } catch {
    return false;
  }
}

/** Why a skill from a person's own MCP server never moves to a place others read. */
export function ownedSkillRefusal(name: string): string {
  return `Skill "${name}" came from your own MCP server, so it stays with you: it is not shared with other bots, added to the library or put on all bots.`;
}

/** Security: a conversation a channel opened may carry the words of someone outside (a contact, a group, the work a
 * channel or a demand woke), and the skills of the owner's own MCP server stay out of it. Read from what the
 * conversation says of itself, so it holds while its line cannot be read. */
export function openedFromOutside(store: Pick<Store, "botByThread" | "taskByThread">, threadId: string): boolean {
  const bot = store.botByThread(threadId), kind = bot ? store.taskByThread(bot.id, threadId)?.openedBy?.kind : undefined;
  return kind === "contact" || kind === "channel";
}
