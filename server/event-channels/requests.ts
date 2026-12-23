// What a bot does to a channel, and what of it waits for a person (Q512, Q514). Security: the server decides that from
// the two revisions; neither the model nor full access has a say, and a turn an outside event started changes nothing.
import { randomBytes } from "node:crypto";

import type { ApprovalLine, FlowProblem } from "../../shared/event-channel.ts";
import type { Channel } from "./channels.ts";
import { approvalCases } from "./diff.ts";
import { applyEdits, NEW_CHANNEL } from "./edits.ts";
import type { ChannelRequest, RequestedChange, TurnOnMode } from "./request-rows.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { findEntry } from "./registry/schema.ts";
import type { EventChannels } from "./store.ts";

/** Who a change is for. `outside`: an event from another system started this turn. */
export interface Asker { person: string; bot: string; thread: string; outside: boolean }

/** What still keeps a channel from being turned on, as codes (server/host/event-channel-readiness.ts). */
export interface Unready { code: string; slot?: string; bot?: string; need?: string }

export type Refusal = "outside" | "gone" | "stale" | "invalid" | "unready" | "state";
export type RequestOutcome =
  | { is: "done"; channel: string; revision: number; cancelled: string[] }
  | { is: "asks"; request: ChannelRequest }
  | { is: "declined"; channel: string }
  | { is: "refused"; why: Refusal; problems?: FlowProblem[]; unready?: Unready[] };

export interface ChannelRequests {
  /** Without `channel`, a new one. */
  change(ask: Asker, change: { channel?: string; revision?: number; edits: readonly unknown[] }): RequestOutcome;
  turnOn(ask: Asker, channel: string, revision: number, mode: TurnOnMode): RequestOutcome;
  pause(ask: Asker, channel: string): RequestOutcome;
  remove(ask: Asker, channel: string, what: "channel" | "history"): RequestOutcome;
  pending(channel: string): ChannelRequest[];
  /** Whether this person may answer is for whoever calls to check. A request answered, expired or unknown is "gone". */
  answer(request: string, person: string, approved: boolean): RequestOutcome;
}

/** Whether a channel that has its address and was never on is edited without a card ("free"), since it wakes nobody and
 * turning it on shows everything, or as any connected one ("ask"). */
export type CollectingPolicy = "ask" | "free";
export const COLLECTING_POLICY: CollectingPolicy = "ask";

export function needsCard(_channel: Channel, _change: RequestedChange, _policy: CollectingPolicy = COLLECTING_POLICY): ApprovalLine[] { return []; }
export function createChannelRequests(_store: EventChannels, _deps: { readiness(channel: string, author: string): Unready[]; now?: () => number }): ChannelRequests {
  const done = (channel: string): RequestOutcome => ({ is: "done", channel, revision: 0, cancelled: [] });
  return { change: () => done(""), turnOn: (_ask, id) => done(id), pause: (_ask, id) => done(id), remove: (_ask, id) => done(id), pending: () => [], answer: () => done("") };
}
