// One link as the web shows it (2026-12-13-14, L5a): its structure for who is a side of it or administers, and never
// what was said over it.
import type { LinkAbility, LinkPolicy, LinkStanding } from "./agent-link.ts";

/** What the web may do to a link (Q793). Between a shared bot and who asks it, its manager pauses, resumes and undoes;
 * between two groups' bots, who leads an end also accepts and limits, and who administers approves. */
export type LinkWebAction = "accept" | "approve" | "limit" | "pause" | "resume" | "end";

export type LinkWriteAction = "draft" | "send" | "event" | "invite";

export interface LinkViewEnd {
  /** A person's own agent is named as the person, and carries no bot id. */
  kind: "person" | "bot" | "group";
  name: string;
  botId?: string;
  /** Whether the viewer speaks for this end. */
  mine: boolean;
  /** A group's people the viewer is one of. */
  member?: true;
  groupId?: string;
  /** Which of the group enters. */
  scope?: "people" | "bots-coordinator" | "bots-all";
}

export interface LinkView {
  id: string;
  from: LinkViewEnd;
  to: LinkViewEnd;
  /** "mine": the viewer is a side of it. "network": seen only because they administer. */
  side: "mine" | "network";
  /** Made by who administers (ADR 0038): marked as such wherever it is shown. */
  administration?: true;
  /** Of a take over offered: somebody else starts reading what passes, named only to who finds them. */
  nextReader?: { name?: string };
  /** Of a group, stopped with nobody left to read it: who administers cannot take it over until somebody answers. */
  noReader?: true;
  can: LinkAbility[];
  /** The apps of who answers that it may read. */
  reads: string[];
  /** What it may write through those apps and to which addresses, only to who granted it: nobody else reads them. */
  writes?: { actions: LinkWriteAction[]; recipients: string[] };
  rounds: number;
  expiresAt: number | null;
  standing: LinkStanding;
  lastUsedAt?: number;
  /** What the link did not release and was refused; `tool` only to who granted it. */
  refusals?: { count: number; lastAt: number; tool?: string };
  /** The conversation that answers it, only to who granted it: it is theirs to read. */
  conversation?: { botId: string; threadId: string };
  actions?: LinkWebAction[];
  /** The files a shared bot's link releases, by name, to who manages the bot. */
  files?: string[];
  /** The viewer may read what was asked and answered: a responsible, of a link between two groups' bots. */
  exchange?: true;
  /** The viewer may follow its requests, one by one. */
  history?: true;
  /** Requests being answered now, and since when the oldest of them. */
  running?: { count: number; since: number };
}

/** One request over a link, as who may follow it sees it: never a word of it or of its answer. */
export interface LinkRequest {
  at: number;
  /** Who asked: the person whose own agent did, else the bot. */
  from: string;
  state: "running" | "answered" | "unanswered";
  /** What was written for it through the link, and how many actions were refused. */
  sent?: number;
  drafted?: number;
  /** Events made on the granting person's calendar. */
  events?: number;
  refused?: number;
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

/** One request over a link between two groups' bots and the answer written for it. */
export interface LinkExchange {
  at: number;
  request: string;
  /** Only one that reached who asked. */
  answer?: string;
}

/** Who may be chosen to ask a shared bot: only what who manages it already sees. */
export interface LinkAskers {
  groups: { id: string; name: string }[];
  bots: { id: string; name: string }[];
  people: { id: string; name: string }[];
}

/** Lets one asker ask a shared bot: a group's people, another shared bot or a person's own agent. */
export interface BotLinkInput extends LinkLimit {
  toBot: string;
  from: { kind: "group" | "bot" | "person"; id: string };
}

/** The terms the web may change on a link between two groups' bots; `days` counts from now. */
export interface LinkLimit {
  can?: LinkAbility[];
  rounds?: number;
  days?: number;
  /** Takes one released file off a shared bot's link; alone, the only change the web makes to one. */
  dropFile?: { at: number; name: string };
}

/** A link from one group's bots to another's: who asks, who answers and whether every bot of both enters. */
export interface GroupLinkInput extends LinkLimit {
  fromGroup: string;
  toGroup: string;
  allBots?: boolean;
}
