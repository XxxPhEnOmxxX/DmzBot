// What a bot does to a channel, and what of it waits for a person (Q512, Q514). Security: the server decides that from
// the two revisions; neither the model nor full access has a say, and a turn an outside event started changes nothing.
import { randomBytes } from "node:crypto";

import type { ApprovalLine, FlowProblem } from "../../shared/event-channel.ts";
import type { Channel } from "./channels.ts";
import type { ChannelContent } from "../../shared/event-channel-edits.ts";
import { approvalCases } from "./diff.ts";
import { applyEdits, NEW_CHANNEL } from "./edits.ts";
import type { ChannelRequest, RequestedChange, TurnOnMode } from "./request-rows.ts";
import { graphOf } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { findEntry } from "./registry/schema.ts";
import type { EventChannels } from "./store.ts";

/** Who a change is for. `outside`: an event from another system started this turn. */
export interface Asker { person: string; bot: string; thread: string; outside: boolean; /** What it writes waits for its author on the web (host/automation-authority.ts). */ unconfirmed?: true }

/** What still keeps a channel from being turned on, as codes (server/host/event-channel-readiness.ts). */
export interface Unready { code: string; slot?: string; bot?: string; need?: string }

export type Refusal = "outside" | "gone" | "stale" | "invalid" | "unready" | "state" | "forbidden";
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

const contentOf = ({ flow, slots, log, unit }: ChannelContent): ChannelContent => ({ flow, slots, log, ...(unit === undefined ? {} : { unit }) });

/** What a person confirms before `change` happens; nothing when it applies at once. A channel that was never on nor
 * watching is edited freely, its address already out or not (Q576): it wakes nobody, and turning it on shows everything. */
export function needsCard(channel: Channel, change: RequestedChange): ApprovalLine[] {
  const now = { ...contentOf(channel), connected: channel.connected };
  if ("delete" in change) return approvalCases(now, change);
  if ("change" in change) return channel.state === "draft" ? [] : approvalCases(now, { to: { ...change.change, connected: channel.connected } });
  if (change.turnOn === "collect") return channel.connected ? [] : [{ case: "connect" }];
  if (channel.state === "on" || (channel.state === "paused" && (channel.wasOn || change.turnOn === "watch"))) return [];
  return approvalCases({ ...now, connected: false }, { to: { ...now, connected: true } });
}

/** What `act` answers, or "forbidden" when the store would not let this person answer for the channel. */
export function unlessForbidden<T>(act: () => T): T | "forbidden" {
  try { return act(); } catch (error) { if ((error as { status?: unknown } | null)?.status === 403) return "forbidden"; throw error; }
}

const refused = (why: Refusal, more: { problems?: FlowProblem[]; unready?: Unready[] } = {}): RequestOutcome => ({ is: "refused", why, ...more });
/** It asks its system, instead of being called at an address. */
const polls = ({ flow }: Channel): boolean => findEntry(channelLists, "sources", graphOf(flow, channelLists).start.node.mode)?.asks === true;

/** Whether this mode is a move from where the channel is. A channel that asks its system has nothing to collect. */
function moves(channel: Channel, mode: TurnOnMode): boolean {
  if (mode === "collect") return channel.state === "draft" && !polls(channel);
  return channel.state !== (mode === "on" ? "on" : "watching");
}

export function createChannelRequests(store: EventChannels, { readiness, now = Date.now }: { /** Of a channel as it is, or as a change would leave it. */ readiness(channel: Pick<Channel, "id" | "flow" | "slots" | "unit">, author: string, to: "on" | "watching"): Unready[]; now?: () => number }): ChannelRequests {
  const done = (channel: string, revision: number, cancelled: string[] = []): RequestOutcome => ({ is: "done", channel, revision, cancelled });

  function apply(channel: Channel, asks: RequestedChange, person: string, unconfirmed: true | undefined, card?: string): RequestOutcome {
    const { id, revision } = channel;
    if ("change" in asks) {
      const revised = unlessForbidden(() => store.revise(id, revision, { ...asks.change, by: person, ...(card === undefined ? {} : { card }), ...(unconfirmed ? { unconfirmed } : {}) }));
      return revised === "forbidden" ? refused("forbidden") : done(id, revised.revision);
    }
    if ("delete" in asks) return done(id, revision, store.delete(id, asks.delete).cancelled);
    if (!polls(channel) && store.secret(id, "secret") === null) store.newSecret(id, "secret");
    return done(id, revision, asks.turnOn === "collect" ? [] : (asks.turnOn === "on" ? store.setState(id, "on", undefined, person) : store.setState(id, "watching")).cancelled);
  }

  /** What keeps it from happening, whether or not a person says yes. */
  function blocked(channel: Channel, asks: RequestedChange, person: string): RequestOutcome | null {
    if ("delete" in asks) return null;
    if ("change" in asks) {
      const lacks = channel.state === "on" || channel.state === "watching" ? readiness({ id: channel.id, ...asks.change }, person, channel.state) : [];
      return lacks.length ? refused("unready", { unready: lacks }) : null;
    }
    if (!moves(channel, asks.turnOn)) return refused("state");
    const unready = asks.turnOn === "collect" ? [] : readiness(channel, person, asks.turnOn === "on" ? "on" : "watching");
    return unready.length ? refused("unready", { unready }) : null;
  }

  function ask({ person, bot, thread, outside, unconfirmed }: Asker, id: string, revision: number | null, wants: (channel: Channel) => RequestedChange | FlowProblem[]): RequestOutcome {
    if (outside) return refused("outside");
    const channel = store.get(id);
    if (!channel) return refused("gone");
    if (revision !== null && channel.revision !== revision) return refused("stale");
    const asks = wants(channel);
    if (Array.isArray(asks)) return refused("invalid", { problems: asks });
    const stop = blocked(channel, asks, person);
    if (stop) return stop;
    const lines = needsCard(channel, asks);
    if (!lines.length) return apply(channel, asks, person, unconfirmed);
    const request: ChannelRequest = { id: `cr_${randomBytes(12).toString("base64url")}`, channel: id, revision: channel.revision, asks, lines, by: { person, bot, thread }, at: now(), ...(unconfirmed ? { unconfirmed } : {}) };
    store.addRequest(request);
    return { is: "asks", request };
  }

  return {
    change(asker, { channel, revision, edits }) {
      if (channel !== undefined) {
        return ask(asker, channel, revision ?? 0, (current) => { const edited = applyEdits(current, edits); return edited.ok ? { change: contentOf(edited) } : edited.problems; });
      }
      if (asker.outside) return refused("outside");
      const made = applyEdits(NEW_CHANNEL, edits);
      if (!made.ok) return refused("invalid", { problems: made.problems });
      const { id, revision: first } = store.create({ ...contentOf(made), by: asker.person, ...(asker.unconfirmed ? { unconfirmed: true } : {}) });
      return done(id, first);
    },
    turnOn: (asker, channel, revision, mode) => ask(asker, channel, revision, () => ({ turnOn: mode })),
    pause(asker, id) {
      if (asker.outside) return refused("outside");
      const channel = store.get(id);
      if (!channel) return refused("gone");
      if (channel.state !== "on" && channel.state !== "watching") return refused("state");
      return done(id, channel.revision, store.setState(id, "paused").cancelled);
    },
    remove: (asker, channel, what) => ask(asker, channel, null, () => ({ delete: what })),
    pending: store.requests,
    answer(id, person, approved) {
      const request = store.request(id), channel = request && store.get(request.channel);
      if (!request || !channel || channel.revision !== request.revision) return refused("gone");
      if (!approved) return store.takeRequest(id) ? { is: "declined", channel: channel.id } : refused("gone");
      const stop = blocked(channel, request.asks, person);
      if (stop) return stop;
      // Yes is to what the card showed.
      const lines = needsCard(channel, request.asks);
      if (JSON.stringify(lines) !== JSON.stringify(request.lines)) { store.takeRequest(id); return refused("gone"); }
      if (!store.takeRequest(id)) return refused("gone");
      const outcome = apply(channel, request.asks, person, request.unconfirmed, id);
      // The card to turn it on shows all of it, and whoever says yes answers for it from then on.
      if (outcome.is === "done" && "turnOn" in request.asks && request.asks.turnOn === "on") store.confirm(channel.id, channel.revision, person);
      // Someone else may still say yes.
      if (outcome.is === "refused" && outcome.why === "forbidden") store.addRequest(request);
      return outcome;
    },
  };
}
