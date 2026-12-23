import type { ApprovalLine, FlowProblem } from "../../shared/event-channel.ts";
import type { EventChannels } from "./store.ts";

/** Who a change is for. `outside`: an event from another system started this turn. */
export interface Asker { person: string; bot: string; thread: string; outside: boolean }

/** What still keeps a channel from being turned on, as codes (event-channel-readiness.ts). */
export interface Unready { code: string; slot?: string; bot?: string; need?: string }

export interface ChannelRequest {
  id: string;
  channel: string;
  /** The revision it was asked over. */
  revision: number;
  lines: ApprovalLine[];
  by: Asker;
}

export type Outcome =
  | { is: "done"; channel: string; revision: number; cancelled: string[] }
  | { is: "asks"; request: ChannelRequest }
  | { is: "refused"; why: "outside" | "gone" | "stale" | "invalid" | "unready" | "state"; problems?: FlowProblem[]; unready?: Unready[] };

/** "collect" gives the channel its address and keeps only the shape of what arrives. */
export type TurnOnMode = "on" | "watch" | "collect";

export interface ChannelRequests {
  change(ask: Asker, change: { channel?: string; revision?: number; edits: readonly unknown[] }): Outcome;
  turnOn(ask: Asker, channel: string, revision: number, mode: TurnOnMode): Outcome;
  pause(ask: Asker, channel: string): Outcome;
  remove(ask: Asker, channel: string, what: "channel" | "history"): Outcome;
  pending(channel: string): ChannelRequest[];
  /** Whoever may answer is the route's to check. A request answered, expired or unknown is "gone". */
  answer(request: string, person: string, approved: boolean): Outcome;
}

export function createChannelRequests(_store: EventChannels, _deps: { readiness(channel: string, author: string): Unready[] }): ChannelRequests {
  const missing = (): never => { throw new Error("not implemented"); };
  return { change: missing, turnOn: missing, pause: missing, remove: missing, pending: missing, answer: missing };
}
