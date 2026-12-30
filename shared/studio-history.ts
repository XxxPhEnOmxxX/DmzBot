// What `GET /api/studio/changes` answers (2026-12-27-88): the changes of the structure as one person may read them.
export interface StudioHistoryRow {
  id: string;
  at: number;
  /** Who did it, by name; null when this person does not see them. */
  by: string | null;
  via: "screen" | "bot";
  /** The name of the bot it was done through, when this person sees it. */
  bot?: string;
  /** What changed, in this person's language. */
  lines: string[];
  /** The node to go to. */
  node?: string;
  undoable: boolean;
  undone?: { at: number; by: string | null };
}

export interface StudioHistory {
  rows: StudioHistoryRow[];
  /** Asked as `before` for the rows older than these; absent at the end. */
  next?: string;
}
