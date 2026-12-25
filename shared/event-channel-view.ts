// What the server tells a person's screen about its entry channels. No value of an event and no secret, except in
// ChannelAddress, which only a person's own request gets, and in a test, which answers the person who sent the events.
import type { ChannelPhrase } from "./channel-request.ts";
import type { FlowDocument, FlowProblem } from "./event-channel.ts";
import type { SlotFilling } from "./event-channel-edits.ts";

export type ChannelViewState = "draft" | "on" | "watching" | "paused";
export type ChannelPause = "no-author" | "author-inactive" | "author-lacks-permission" | "author-lacks-access" | "key-lost" | "poll-failing" | "not-ready";
export type ChannelEffect = "wake" | "would-wake" | "state" | "ignored" | "unexpected" | "held" | "sent" | "lost" | "poll-failed" | "paused";

export interface ChannelView {
  id: string;
  name: string;
  revision: number;
  state: ChannelViewState;
  /** null when a person paused it. */
  pausedReason: ChannelPause | null;
  /** Before the pause it was on, not only watching: it may go back to on without a new approval. */
  wasOn: boolean;
  /** Never turned on, with an address that keeps only the shape of what arrives. */
  collecting: boolean;
  canChange: boolean;
  /** Whether the person reads what came of its events. False: `last`, `day` and `missed` are null for that alone. */
  canRead: boolean;
  log: boolean;
  /** `callSecret`: what its call sends to `origin`, and whether it was given. Never the value. */
  source: { mode: string; everyMinutes?: number; askedAt?: number | null; callSecret?: { name: string; origin: string; kept: boolean } };
  slots: { slot: string; bots?: string[]; team?: string; unit?: string; name?: string }[];
  /** The group it belongs to; absent: the organisation's. */
  unit?: ChannelGroup;
  last: { at: number; effect: ChannelEffect; why: string | null } | null;
  /** The last 24 hours; null while the channel keeps no record. */
  day: { woke: number; wouldWake: number; ignored: number; held: number; heldWhy: "per-minute" | "per-day" | "per-subject" | "inside" | null } | null;
  /** Since the server started. */
  refused: { count: number; lastAt: number } | null;
  sample: { since: number; events: number } | null;
  missed: { subjects: number; events: number; since: number } | null;
  /** What a bot asked for and nobody answered. */
  requests: { id: string; at: number; bot: string; thread: string }[];
}

export type ChannelText = ChannelPhrase;
export interface ChannelConfirmation { title: ChannelText; says: ChannelText[]; asks: ChannelText[] }
export type ReadinessCode =
  /** `no-call-secret`: the one its call to the system sends. */
  | "no-secret" | "no-call-secret" | "author-inactive" | "author-lacks-permission"
  /** Of a channel that belongs to a group: the group is archived, or its author no longer responds for it. */
  | "owner-gone" | "author-lacks-group"
  /** `slot-group`: the slot its system is asked as takes one bot alone. */
  | "slot-empty" | "slot-group" | "bot-off" | "bot-personal" | "author-lacks-access"
  | "need-missing" | "need-asks" | "author-lacks-trust";
/** A step as the screen names it: the name a person gave it, else its type's. `value`: which of its destinations. */
export interface ChannelStepName { label: string; name?: string; value?: string }
/** `step`: the one the slot is of, for a person; a bot goes by the slot. */
export interface ChannelLack { code: ReadinessCode; slot?: string; step?: ChannelStepName; bot?: string; need?: string }

export interface ChannelTrailLine { id: number; at: number; effect: ChannelEffect; why: string | null; count: number; /** The origin of one from inside, by its name in the "signals" list; absent or null: from outside. */ signal?: string | null }

export type ChannelTarget = "on" | "watching" | "paused";
/** Why a change did not happen: it needs a yes, something is missing, or the channel is at another revision. */
export type ChannelConflict = { confirm: ChannelConfirmation; /** The bots of a group that get no subject for now, and why. */ leftOut?: ChannelLack[] } | { lacks: ChannelLack[] } | { revision: number };

/** A text of a flow that a bot or the server follows word for word. */
export interface ChannelFileText { node: string; option: string; text: string }
/** Values written in a flow that go in its file, for a page to say so before it is downloaded. Never the values. */
export interface ChannelFileValues { node: string; field: string; count: number; personal: boolean }
export interface ChannelOtherFlow { from: { id: string; name: string }; to: { id: string; name: string } }
/** What a person reads before a file makes or updates a channel; sending it again with `confirmed` goes ahead. */
export interface ChannelFileConflict {
  /** Null when none of the five cases applies, and for a new channel. */
  confirm: ChannelConfirmation | null;
  texts: ChannelFileText[];
  /** The file is of another flow than the one the channel has. */
  otherFlow: ChannelOtherFlow | null;
  /** The slots the flow no longer has, with who is taken out of them. */
  leaving: ChannelView["slots"];
}

/** `url` carries the secret itself when the system can send no header. */
export interface ChannelAddress { url: string; header?: string; secret?: string }

/** A department, by the key it keeps when it is renamed: what a slot is filled with. */
export interface ChannelDepartment { key: string; name: string }
/** A group (ADR 0014), by its id and its path of names. */
export interface ChannelGroup { id: string; name: string }
/** `departments` and `groups`: those this person may put in a channel. */
export interface ChannelList { channels: ChannelView[]; ingress: { available: boolean }; departments: ChannelDepartment[]; groups: ChannelGroup[] }
export interface ChannelDetail { channel: ChannelView; flow: FlowDocument; slots: Record<string, SlotFilling>; log: boolean; unit?: string; fileValues: ChannelFileValues[] }
/** Why an event was ignored, where what it looks like helps to put the flow right. */
export type ChannelIgnoredWhy = "other-type" | "no-items" | "no-case" | "no-link" | "no-destination" | "unexpected";
/** What some ignored events look like. `hidden`: their type may be someone's data, so it is not said. */
export interface ChannelIgnoredGroup { why: ChannelIgnoredWhy; type: string | null; hidden: boolean; since: number; events: number; fields: ChannelSeenField[]; hiddenNames: number; leftOut: number }
/** GET /api/event-channels/:id/ignored, for whoever reads the log; DELETE of the same address forgets them. */
export interface ChannelIgnoredPage { groups: ChannelIgnoredGroup[] }

export interface ChannelTrailPage { lines: ChannelTrailLine[]; more: boolean }

/** A change tried and not saved. `confirm` only without problems. */
export interface ChannelDraftCheck { problems: FlowProblem[]; confirm: ChannelConfirmation | null }

/** One event of a test. `inside`: a type the source takes from inside, about the subject the event before it was about. */
export type ChannelTestInput = { body: string; headers?: Record<string, string> } | { inside: string; fields?: Record<string, unknown> };
export type ChannelTestedReading = { is: "value"; value: string | number | boolean } | { is: "null" | "missing" | "mismatch" | "not-in-type" };
export interface ChannelTestedEvent {
  type: string | null;
  fields: { name: string; path: string | null; reading: ChannelTestedReading }[];
  steps: readonly { node: string; type: string; port?: string; checks?: readonly { port: string; field: string; is: string; held: boolean }[] }[];
  effect:
    | { is: "wake"; node: string; slot: string; waitMs: number; fields: readonly string[] }
    | { is: "state"; node: string; set: "noted" | "silenced" | "open" | "closed" }
    | { is: "ignored"; why: string; node?: string }
    | { is: "unexpected"; what: string; node?: string };
  subject: { key: string; before: "open" | "silenced" | "closed" | null; after: "open" | "silenced" | "closed"; fresh: boolean } | null;
  notice: { slot: string; waitMs: number; fields: ({ name: string; value: string | number | boolean | null; /** The last value the subject had, which the event did not bring. */ kept?: true } | { name: string; omitted: "missing" | "unexpected-kind" | "looks-personal" })[]; bytes: number } | null;
}
export type ChannelTested = { read: true; events: ChannelTestedEvent[]; omitted: number } | { read: false };
/** `tested` is null with problems. */
export interface ChannelDraftTest { problems: FlowProblem[]; tested: ChannelTested[] | null }

/** A field seen in what a system answered: its name, never a value. `in`: the lists it is inside of. */
export interface ChannelSeenField { path: string; in?: string[]; types: ("text" | "number" | "switch" | "null" | "object" | "list")[]; present: number; of: number }
/** What the answer looks like. `of`: the items of the list the flow reads, or, when that list was not there, the answer itself. */
export interface ChannelSeen { of: "items" | "answer"; count: number; fields: ChannelSeenField[]; hiddenNames: number; leftOut: number }
/** A system asked once, to see what it answers. Nothing is kept and no bot wakes. `tested`: the first items through the flow. */
export type ChannelQueried =
  | { is: "read"; seen: ChannelSeen; tested: ChannelTested[]; more: number }
  | { is: "failed"; why: string; seen: ChannelSeen | null }
  /** Not asked: it could change something outside, and this is not the call a person already approved. */
  | { is: "refused"; why: "only-reads" }
  /** Not asked: another query, or a round, has the turn, or one of this channel was asked a moment ago. */
  | { is: "wait"; why: "busy" | "too-soon" };
/** `queried` is null with problems. */
export interface ChannelDraftQuery { problems: FlowProblem[]; queried: ChannelQueried | null }
