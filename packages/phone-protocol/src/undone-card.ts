/** How a card tells that its change was taken back. */
export interface UndoneCardField {
  /** A person undid that change. */
  undone?: boolean;
  /** What the undo could not put back, in words: shown in place of a plain "Undone". */
  undoneNote?: string;
}
