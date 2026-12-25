// One link as the web shows it (2026-12-13-14, L5a): its structure for who is a side of it or administers, and never
// what was said over it.
import type { LinkAbility, LinkPolicy, LinkStanding } from "./agent-link.ts";

/** What the web may do to a link: only to one that asks a shared bot, and only who manages it (Q793). */
export type LinkWebAction = "pause" | "resume" | "end";

export interface LinkViewEnd {
  /** A person's own agent is named as the person, and carries no bot id. */
  kind: "person" | "bot" | "group";
  name: string;
  botId?: string;
  /** Whether the viewer speaks for this end. */
  mine: boolean;
  /** A group's people the viewer is one of. */
  member?: true;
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
  actions?: LinkWebAction[];
}

/** A way in from outside, shown to who manages the bot it enters by (Q866): the bot's API, or an agent registered on the
 * server. It is not a link: nothing is released by it here, and it connects no installations. */
export interface OutsideEntry {
  kind: "api" | "agent";
  botId: string;
  /** The bot it enters by; a person's own agent is named as the person. */
  bot: string;
  /** The agent's name. */
  name?: string;
  responsible?: string | null;
  stopped?: true;
}

export interface LinkViews {
  links: LinkView[];
  outside?: OutsideEntry[];
  /** The installation's settings, to who administers. */
  settings?: { policy: LinkPolicy; rounds: number };
}
