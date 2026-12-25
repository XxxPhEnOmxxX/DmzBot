// One link as the web shows it (2026-12-13-14, L5a): its structure for who is a side of it or administers, and never
// what was said over it.
import type { LinkAbility, LinkStanding } from "./agent-link.ts";

export interface LinkViewEnd {
  /** A person's own agent is named as the person, and carries no bot id. */
  kind: "person" | "bot" | "group" | "external";
  name: string;
  botId?: string;
  /** Whether the viewer speaks for this end. */
  mine: boolean;
}

export interface LinkView {
  id: string;
  from: LinkViewEnd;
  to: LinkViewEnd;
  /** "mine": the viewer is a side of it. "network": seen only because they administer. */
  side: "mine" | "network";
  can: LinkAbility[];
  /** The apps of who answers that it may read. */
  reads: string[];
  rounds: number;
  expiresAt: number | null;
  standing: LinkStanding;
  lastUsedAt?: number;
  /** What the link did not release and was refused; `tool` only to who granted it. */
  refusals?: { count: number; lastAt: number; tool?: string };
  /** The conversation that answers it, only to who granted it: it is theirs to read. */
  conversation?: { botId: string; threadId: string };
}

export interface LinkViews {
  links: LinkView[];
}
