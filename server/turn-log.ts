// What a turn was asked never reaches the log, typed or spoken: it is a conversation, and may carry somebody's number.
// The conversation and the length are what tracing a stuck turn needs.

export interface TurnStartLog {
  botId: string;
  threadId: string;
  text: string;
  images: number;
  depth: number;
  card: boolean;
  spoken: boolean;
}

/** Spoken words never reach the log: this turn or its message came in on a call. */
export function spokenTurn(via: string | undefined, messageVia: string | undefined, lineIds: ReadonlySet<string>, messages: readonly { id: string; via?: string }[]): boolean {
  return via === "call" || messageVia === "call" || (lineIds.size > 0 && messages.some((message) => lineIds.has(message.id) && message.via === "call"));
}

export function turnStartLogLine(turn: TurnStartLog): string {
  return `[dmz-turn] bot=${turn.botId} thread=${turn.threadId} chars=${turn.text.length}${turn.spoken ? " (spoken)" : ""} images=${turn.images} depth=${turn.depth} card=${turn.card}`;
}
