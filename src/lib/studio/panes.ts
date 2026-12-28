// What fits beside what (2026-12-27-86): the map, the chat or both, in the room that the bot list and the panels leave.
export const CHAT_WIDTH = 440, MAP_WIDTH = 480;

export interface Panes { map: boolean; chat: number | "full" | null }

/** `sidePanel`: a panel of the conversation is open, and stands where the map would. */
export function panesFor(width: number, { chat, expanded, sidePanel }: { chat: boolean; expanded: boolean; sidePanel: boolean }): Panes {
  if (!chat) return { map: true, chat: null };
  return !expanded && !sidePanel && fitsBoth(width) ? { map: true, chat: CHAT_WIDTH } : { map: false, chat: "full" };
}

export const fitsBoth = (width: number): boolean => width >= CHAT_WIDTH + MAP_WIDTH;
