// How a person changes an entry channel, in the order it always goes: what it would lack, then the yes, then the writing
// (ADR 0020). Every screen that changes one goes through here, so none of them asks less than another.
import { isDeepStrictEqual } from "node:util";

import type { ApprovalLine } from "../../shared/event-channel.ts";
import type { ChannelContent } from "../../shared/event-channel-edits.ts";
import type { ChannelConflict, ChannelFileConflict, ChannelLack, ChannelTarget } from "../../shared/event-channel-view.ts";
import { type CardNames, channelCard } from "./card.ts";
import type { Channel } from "./channels.ts";
import { mcpToolOf, type PollMcpTool, sharingWith } from "./poll-call.ts";
import type { RequestedChange } from "./request-rows.ts";
import { needsCard } from "./requests.ts";
import { withSteps } from "./slot-steps.ts";
import type { EventChannels } from "./store.ts";

/** An answer that ends the request where it is thrown. */
export class ChannelAnswer extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, body: unknown) { super("answered"); this.status = status; this.body = body; }
}
export const conflict = (body: ChannelConflict | ChannelFileConflict) => new ChannelAnswer(409, body);

type Content = Pick<Channel, "id" | "flow" | "slots" | "unit">;
export interface ChannelChangesDeps {
  channels: EventChannels;
  ready(channel: Content, author: string, to: "on" | "watching"): ChannelLack[];
  /** The bots of a group that would get nothing while another does. */
  leftOut(channel: Content, author: string): ChannelLack[];
  names: CardNames;
  wake: { applied(done: { cancelled: string[] }): unknown; turnedOn(id: string): void };
  /** A person turned it on with this tool of an MCP server, or gave it another while on. */
  toolTaken(id: string, tool: PollMcpTool): void;
}

export function createChannelChanges({ channels, ready, leftOut, names, wake, toolTaken }: ChannelChangesDeps) {
  const card = (channel: Channel, asks: RequestedChange, lines: ApprovalLine[], without: ChannelLack[] = []) => channelCard({ asks, lines }, channel, names, { sharing: sharingWith(channels, channel.id), leftOut: without });

  /** Whoever says yes says it to this revision. True when there was something to say yes to. */
  function approved(channel: Channel, asks: RequestedChange, yes: boolean | undefined, without: ChannelLack[] = []): boolean {
    const lines = needsCard(channel, asks);
    if (lines.length && yes !== true) throw conflict({ confirm: card(channel, asks, lines, without), ...(without.length ? { leftOut: withSteps(channel.flow, without) } : {}) });
    return lines.length > 0;
  }

  /** Refuses what a channel in use would lack with this content, in the name of whoever changes it: they answer for it
   * from then on. It comes before the yes, which could not help. */
  function holds(channel: Channel, after: ChannelContent, person: string): void {
    const lacks = channel.state === "on" || channel.state === "watching" ? ready({ id: channel.id, ...after }, person, channel.state) : [];
    if (lacks.length) throw conflict({ lacks: withSteps(after.flow, lacks) });
  }

  /** What there is to say yes to before it goes on or watches; it throws what the channel lacks for that. */
  function turning(channel: Channel, to: "on" | "watching", person: string): { asks: RequestedChange; without: ChannelLack[] } {
    const lacks = ready(channel, person, to);
    if (lacks.length) throw conflict({ lacks: withSteps(channel.flow, lacks) });
    return { asks: { turnOn: to === "on" ? "on" : "watch" }, without: to === "on" ? leftOut(channel, person) : [] };
  }

  return {
    card,
    approved,
    holds,
    turning,

    turn(channel: Channel, to: ChannelTarget, person: string, yes: boolean | undefined): void {
      if (channel.state === to) return;
      if (to === "paused") {
        if (channel.state === "draft") throw new ChannelAnswer(400, { error: "This channel was never turned on." });
        void wake.applied(channels.setState(channel.id, "paused"));
        return;
      }
      const { asks, without } = turning(channel, to, person), shown = approved(channel, asks, yes, without);
      void wake.applied(channels.setState(channel.id, to, undefined, to === "on" ? person : undefined));
      if (shown && to === "on") channels.confirm(channel.id, channel.revision, person);
      if (to === "on") wake.turnedOn(channel.id);
      const tool = mcpToolOf(channel);
      if (tool) toolTaken(channel.id, tool);
    },

    /** The one way a change of content is written: over the revision `channel` was read at. The yes is the caller's to ask. */
    save(channel: Channel, after: ChannelContent, person: string): void {
      holds(channel, after, person);
      channels.revise(channel.id, channel.revision, { ...after, by: person, unconfirmed: false });
      void wake.applied({ cancelled: [] });
      const tool = channel.state === "on" || channel.state === "watching" ? mcpToolOf(after) : null;
      if (tool && !isDeepStrictEqual(tool, mcpToolOf(channel))) toolTaken(channel.id, tool);
    },
  };
}
export type ChannelChanges = ReturnType<typeof createChannelChanges>;
