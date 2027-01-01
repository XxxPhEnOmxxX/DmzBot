// A demand is what a bot owes someone, over as many executions as it takes. An execution is an Assignment (server/runtime).
import type { LineOrigin } from "./work-lines.ts";
import type { Origin } from "./work-origin.ts";

export const DEMAND_STATUSES = ["unassigned", "active", "waiting", "authorization", "stalled", "done", "unconfirmed", "cancelled", "transferred"] as const;
export type DemandStatus = (typeof DEMAND_STATUSES)[number];

/** "transferred": whoever it is owed to talks with another bot now, and one of that bot's goes on from it. */
export const CLOSED_STATUSES = ["done", "unconfirmed", "cancelled", "transferred"] as const satisfies readonly DemandStatus[];
export const isClosed = (status: DemandStatus): boolean => (CLOSED_STATUSES as readonly DemandStatus[]).includes(status);
/** Open and still followed: a stalled demand stays on the boards, but nobody is asked about it again. */
export const isFollowed = (status: DemandStatus): boolean => status !== "stalled" && !isClosed(status);

export const DEMAND_REASONS = ["question", "no-answer", "failure", "limit", "depends", "access", "asked-to-stop"] as const;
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

export const DEMAND_LIMITS = { title: 120, need: 400, /** All that check_back and wait_until take. */ note: 3_200, quote: 400, evidence: 200, label: 40, answer: 400 } as const;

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
  /** The automation whose turn a bot opened it in. Security: written by the server alone, and it frees nothing by itself:
   * what it may do is that automation's mandate, asked again each time. */
  automation?: string;
  /** Absent in every demand that did not come up from another bot. */
  raised?: DemandRaised;
  owes: DemandOwer;
  /** The person who answers for it: always set while a person owes the next step. */
  person: string | null;
  title: string;
  /** What is missing. */
  need: string;
  /** All of what is missing, where `need` has only its beginning: told to the bot when it is woken, and on no
   * screen. It goes with the `need` it was written for. */
  note?: string;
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
  /** Said on a board and not yet heard by a turn of the bot. */
  answer?: { by: "person" | "operator"; text: string };
  version: number;
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
}

/** What the store fills in itself. */
type Stamped = "id" | "version" | "createdAt" | "updatedAt" | "closedAt";
export type NewDemand = Omit<Demand, Stamped>;
export type DemandPatch = Partial<Omit<Demand, Stamped | "requester" | "origin" | "rootLine" | "automation" | "quote">>;

export const DEMAND_EVENT_KINDS = ["opened", "updated", "assigned", "taken", "linked", "asked", "answered", "woken", "authorized",
  "stalled", "closed", "cancelled", "transferred", "reopened", "undone"] as const;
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
/** continues: `from` goes on from `to`, which another bot had. Only the server makes it. */
export type DemandLinkKind = (typeof DEMAND_LINK_KINDS)[number] | "continues";
export interface DemandLink { from: string; to: string; kind: DemandLinkKind }

/** What a reader is given who may know only where it stands: nothing of what it is about. */
export interface DemandOutline {
  view: "outline";
  id: string;
  /** The kind of work, as the configuration calls it. */
  label: string;
  status: DemandStatus;
  owner: { id: string; name: string } | null;
  version: number;
  /** The reader is who owes the next step. */
  yours?: true;
  /** The reader operates the bot: opening it gives the rest, and is on record. */
  opens?: true;
}
export interface DemandRow extends Omit<DemandOutline, "view" | "opens"> {
  view: "all";
  title: string;
  need: string;
  owes: DemandOwer;
  reason: DemandReason | null;
  /** Who asked for no more (`asked-to-stop`), only to who may read that name; absent otherwise. */
  who?: string;
  urgent: boolean;
  dueAt: number | null;
  nextCheckAt: number | null;
  createdAt: number;
  updatedAt: number;
}
export type DemandSeen = DemandOutline | DemandRow;

/** Whoever asked or changed it, by name. */
export interface DemandParty { kind: DemandRequester["kind"] | "server"; name?: string }
export interface DemandDetail extends DemandRow {
  quote: string;
  evidence: string;
  answer: { by: "person" | "operator"; text: string } | null;
  requester: DemandParty;
  person: string | null;
  parts: { open: number; total: number };
  links: { kind: DemandLinkKind; from: string; to: string; other: DemandSeen }[];
  events: { kind: DemandEventKind; at: number; by: DemandParty; status: DemandStatus }[];
}
/** An action that waits for the reader's yes. */
export interface DemandAsk { id: string; tool: string; target?: string }
export type DemandOpened = (DemandOutline | DemandDetail) & { asks?: DemandAsk[] };

/** `GET /api/demands/mine`, `/api/bots/:id/demands` and `/api/org/units/:id/demands`: `?page=`, and `?closed=1` for what ended. */
export interface DemandsPage { demands: DemandSeen[]; total: number }
export interface DemandSpend {
  demands: number;
  /** Turns of their executions, as the usage ledger has them. A turn that was for several demands counts once in each sum,
   * so sums of the parts may come to more than the whole. */
  turns: number;
  /** From opened to closed, of those that ended. */
  durationMs: number;
  /** Null: none of the turns has a known cost. `unpriced`: how many have none. */
  costUsd: number | null;
  unpriced: number;
}
export interface DemandTally extends DemandSpend { statuses: (DemandSpend & { status: DemandStatus })[] }
/** `GET /api/bots/:id/demands/counts?since=`: a bot's open demands and those that ended since then, also what was settled in
 * the turn it was asked in and is on no board. `label`: the kind of work, "" when it has none. */
export interface DemandCounts { since: number; total: DemandTally; kinds: (DemandTally & { label: string })[] }
export const DEMAND_ACTIONS = ["update", "assign", "take", "link", "answer", "authorize", "close", "cancel", "reopen", "undo"] as const;
export type DemandAction = (typeof DEMAND_ACTIONS)[number];
/** `GET /api/demands/:id`, `POST /api/demands` and `POST /api/demands/:id/actions`. `can`: what the reader may do now; each asks again. `demand`
 * null: what they did took it from their sight. */
export interface DemandReply { demand: DemandOpened | null; can: DemandAction[] }
