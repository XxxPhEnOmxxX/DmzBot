/** The card of what a bot asked to have connected (2026-12-27-89). The message names it alone; what it says, and whether
 * there is a yes to give, the server tells each reader as they stand at that moment. */
export interface ConnectionAsk {
  botId: string;
  /** What can be connected, or `mcp:<name>` and `app:<slug>` of the company's. */
  item: string;
}

export type ConnectionAskLine = "brings" | "reason" | "outside" | "audience" | "approval" | "limit" | "applies" | "where" | "who";

export interface ConnectionAskView {
  /** `closed`: nobody waits for it any more, and it is not connected. */
  state: "open" | "connected" | "refused" | "closed";
  title: string;
  /** In the order they are shown, in the reader's language. */
  lines: { kind: ConnectionAskLine; text: string }[];
  /** The reader may connect it, or say no. */
  may: boolean;
  /** The yes to what this shows, and to nothing else. */
  mark?: string;
}

/** The part of a message that carries the card; its `text` says it for a client that draws none. */
export interface ConnectionAskField {
  connectionAsk?: ConnectionAsk;
}
