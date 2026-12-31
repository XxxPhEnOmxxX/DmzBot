// What `GET /api/studio/link-targets?from=` answers (2026-12-27-88): where a line pulled from a node may land.
export type StudioLinkEnd = { kind: "group" | "bot" | "person"; id: string };

export interface StudioLinkTarget {
  node: string;
  allowed: boolean;
  /** Why not, in the reader's language. */
  reason?: string;
  /** What to preview and apply; only where it is allowed. */
  operation?: { op: "create_agent_link"; from: StudioLinkEnd; to: StudioLinkEnd; administration?: true };
  /** Who administers may also ask this one themselves, by conversation: it leaves their own person. */
  mayAsk?: true;
}
