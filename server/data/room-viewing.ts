// The Data result a person was looking at while writing to a room (2026-12-22-07): a hint for the turn of the bot that
// owns it. It rides in the line's RoomPick, so it is never stored on the message or sent to anyone.
import { dataContextPrompt } from "../../shared/data-context.ts";
import { parseDataContext } from "../data-context.ts";
import type { RequestAuth } from "../request-auth.ts";

export interface RoomViewingDeps<Bot, Layer> {
  bot(id: string): Bot | null | undefined;
  /** The bot's data in this conversation, when this person may see it there (the Data routes' own check). */
  conversation(auth: RequestAuth, botId: string, threadId: string): Layer | null;
  sheets: { for(botId: string, layer: Layer): { card(id: string): unknown } };
}

/** By bot id, what that bot's turn reads. A result this person, this room or this bot does not have is dropped without
 * a word, so the answer says nothing about it; a malformed field is refused. */
export function roomViewing<Bot, Layer>(deps: RoomViewingDeps<Bot, Layer>, auth: RequestAuth, room: { memberIds: readonly string[] }, threadId: string, value: unknown): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined;
  const { botId, ...rest } = typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  if (typeof botId !== "string" || !/^[\w-]+$/.test(botId)) throw Object.assign(new Error("dataContext must name the bot whose result it is"), { status: 400 });
  const context = parseDataContext(rest)!;
  // A person's own line only.
  if (auth.kind !== "session" || !room.memberIds.includes(botId) || !deps.bot(botId)) return undefined;
  const layer = deps.conversation(auth, botId, threadId);
  if (!layer || !deps.sheets.for(botId, layer).card(context.cardId)) return undefined;
  return { [botId]: `${dataContextPrompt(context)}\n\n` };
}
