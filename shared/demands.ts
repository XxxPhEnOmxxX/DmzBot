// A demand is what a bot owes someone, over as many executions as it takes. An execution is an Assignment (server/runtime).
import type { LineOrigin } from "./work-lines.ts";
import type { Origin } from "./work-origin.ts";

export const DEMAND_STATUSES = ["unassigned", "active", "waiting", "authorization", "stalled", "done", "unconfirmed", "cancelled"] as const;
export type DemandStatus = (typeof DEMAND_STATUSES)[number];

export const CLOSED_STATUSES = ["done", "unconfirmed", "cancelled"] as const satisfies readonly DemandStatus[];
export const isClosed = (status: DemandStatus): boolean => (CLOSED_STATUSES as readonly DemandStatus[]).includes(status);
/** Open and still followed: a stalled demand stays on the boards, but nobody is asked about it again. */
export const isFollowed = (status: DemandStatus): boolean => status !== "stalled" && !isClosed(status);

export const DEMAND_REASONS = ["question", "no-answer", "failure", "limit", "depends", "accept", "access"] as const;
export type DemandReason = (typeof DEMAND_REASONS)[number];

/** Who owes the next step. */
export const DEMAND_OWERS = ["bot", "person", "outside"] as const;
export type DemandOwer = (typeof DEMAND_OWERS)[number];

export const REQUESTER_KINDS = ["person", "bot", "channel", "routine", "outside"] as const;
export interface DemandRequester { kind: (typeof REQUESTER_KINDS)[number]; ref: string }

/** The line of work a request came in by, whatever conversation it is done in. `id` is null when it cannot be told which. */
export interface RootLine { origin: LineOrigin; id: string | null }

/** The automation's run a demand came by, or its notice. `thread`: the conversation opened for that run alone.
 * Security: `unconfirmed` stays once the automation is confirmed: the words this run was given were not. */
export interface DemandRun { id: string; thread?: string; unconfirmed?: true }

/** Why a bot could not go on alone. */
export type DemandCause = DemandReason | "authorization";
/** What the resource bot of a group was given because `bot` could not go on. `by`: the automation, when one began it; what
 * fails there again for the same reason only adds to `count`. */
export interface DemandRaised { bot: string; cause: DemandCause; count: number; by?: string }

export const DEMAND_LIMITS = { title: 120, need: 400, quote: 400, evidence: 200, label: 40 } as const;

export interface Demand {
  /** Short and opaque: a conversation and the tools name the demand by it. It grants nothing. */
  id: string;
  /** The line (bot and key) it belongs to; null while no bot has it. */
  line: string | null;
  /** The bot that has it; null while the group still has to assign it. */
  owner: string | null;
  /** The group it was addressed to, when it was. */
  unit: string | null;
  requester: DemandRequester;
  origin: Origin;
  /** Security: what its turns may change follows this line, also once the work was handed on. Null when it came by none;
   * absent only in a demand older than this field. */
  rootLine?: RootLine | null;
  /** Absent when no automation began it. */
  run?: DemandRun;
  /** Absent in every demand that did not come up from another bot. */
  raised?: DemandRaised;
  owes: DemandOwer;
  /** The person who answers for it: always set while a person owes the next step. */
  person: string | null;
  title: string;
  /** What is missing. */
  need: string;
  /** The kind of work, from the process's own configuration, never from an event. */
  label: string;
  status: DemandStatus;
  reason: DemandReason | null;
  urgent: boolean;
  dueAt: number | null;
  /** When the server looks at it again: set exactly while it is followed. */
  nextCheckAt: number | null;
  /** Questions asked since the last answer, and when the last one left. */
  asked: number;
  askedAt: number | null;
  /** Wakes in a row that changed nothing. */
  idleWakes: number;
  /** The requester's own words. */
  quote: string;
  evidence: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
}

/** What the store fills in itself. */
type Stamped = "id" | "version" | "createdAt" | "updatedAt" | "closedAt";
export type NewDemand = Omit<Demand, Stamped>;
export type DemandPatch = Partial<Omit<Demand, Stamped | "requester" | "origin" | "rootLine" | "quote">>;

export const DEMAND_EVENT_KINDS = ["opened", "updated", "assigned", "taken", "linked", "asked", "answered", "woken", "authorized",
  "stalled", "closed", "cancelled", "reopened", "undone"] as const;
export type DemandEventKind = (typeof DEMAND_EVENT_KINDS)[number];

export type DemandActor = { kind: "person" | "bot"; ref: string } | { kind: "server" };

/** One row of the append-only history. Never a title or any text: those stay in the demand, which its line can take away. */
export interface DemandEventInput {
  kind: DemandEventKind;
  at: number;
  by: DemandActor;
}

export interface DemandEvent extends DemandEventInput {
  demand: string;
  /** The demand's version, status and ower once the change was made. */
  version: number;
  status: DemandStatus;
  owes: DemandOwer;
  /** The other end of a link. */
  other?: string;
}

/** part: `from` is part of `to`. depends: `from` waits for `to`. related: only shown. */
export const DEMAND_LINK_KINDS = ["part", "depends", "related"] as const;
export type DemandLinkKind = (typeof DEMAND_LINK_KINDS)[number];
export interface DemandLink { from: string; to: string; kind: DemandLinkKind }
