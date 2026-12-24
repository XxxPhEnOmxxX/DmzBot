/** A phrase as a translation key, for each screen to write in its person's language. */
export interface ChannelPhrase {
  key: string;
  values?: Record<string, string | number>;
  labels?: Record<string, string>;
  /** Values that are a way out, said by its rules: only what the flow has written, never what an event brought. `is` is a translation key. */
  rules?: Record<string, { field: string; is: string; value: string }[]>;
}

/** A bot's change to an entry channel, on the card in its conversation. Display data only: what is asked for is kept in
 * the server's file of channels, and an answer is held to that. No secret and no value of an event. */
export interface ChannelRequestCard {
  requestId: string;
  botId: string;
  threadId: string;
  channel: string;
  name: string;
  action: "create" | "update" | "collect" | "watch" | "on" | "pause" | "resume" | "delete" | "delete-history";
  /** What waits for a yes; none on a change that applied at once. */
  confirm?: { title: ChannelPhrase; says: ChannelPhrase[]; asks: ChannelPhrase[]; /** The bots of a group that would get no subject for now, and why. */ leftOut?: ChannelPhrase[] };
  /** What an Undo goes back from: the channel as the change left it, and the state it was in before. */
  undo?: { revision: number; state?: "on" | "watching" };
  result?: { state: "applied" | "denied" | "expired" | "failed"; text: string };
  /** The bot's parked turn took the result. */
  resumed?: boolean;
}
