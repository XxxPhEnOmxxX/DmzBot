// The channels that hand events of other systems to bots, in the Studio's reading (2026-12-27-99): each one a node, a
// line for each bot or group in each of its slots, what leads an event there, and how its address, secret and mandate
// stand. Security invariants: a channel with a bot out of the reader's sight is left out whole; no secret and no address
// is ever in here, for anyone (they come from /api/event-channels/:id/address alone); and how the secret and the mandate
// stand is told only to whoever may change the channel.
import { mandateModel, type Mandate } from "../../shared/mandate.ts";
import { nodeId, STUDIO_ROOT, studioItemId, type StudioItem, type StudioLink, type StudioNode, type StudioPlace } from "../../shared/studio.ts";
import type { Channel, ChannelState } from "../event-channels/channels.ts";
import { routesTo } from "../event-channels/routes-to.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { ChannelViews } from "../host/event-channel-view.ts";
import { may } from "../request-auth.ts";
import { action, type StudioViewer } from "./structure.ts";

export interface EventChannelsDeps {
  channels: Pick<EventChannels, "list" | "secret">;
  views: Pick<ChannelViews, "sees" | "mayChange" | "view">;
  /** The mandate its author gave, while they still are its author. */
  mandateOf(id: string): Mandate | undefined;
  /** What the person with this key is called. */
  nameOf(person: string): string | null;
  /** Whether the bot is still there. */
  hasBot(botId: string): boolean;
}

export interface EventChannelParts { nodes: StudioNode[]; places: StudioPlace[]; items: StudioItem[]; links: StudioLink[] }

const CHANNEL = "event-channel";
/** One that only watches wakes nobody, so nothing goes by its lines. */
const LINE_STATE: Record<ChannelState, string> = { on: "active", watching: "paused", paused: "paused", draft: "pending" };

function partsOf({ auth, visible }: StudioViewer, { channels, views, mandateOf, nameOf, hasBot }: EventChannelsDeps, present: ReadonlySet<string>, channel: Channel): EventChannelParts | null {
  if (!views.sees(auth, channel)) return null;
  const { id, name, state, pausedReason, slots, unit, source } = views.view(auth, channel), node = nodeId(CHANNEL, id);
  if (!slots.every(({ bots = [] }) => bots.every((bot) => !hasBot(bot) || visible.bot(bot)))) return null;

  const parent = unit && nodeId("unit", unit.id), items: StudioItem[] = [], links: StudioLink[] = [], routes = routesTo(channel.flow);
  const changes = views.mayChange(auth, channel), can = (op: string) => action(op, changes, may(auth, "webhooks.create") ? "bot" : "webhooks.create");
  const own = (holder: string, family: string, called: string, more: Pick<StudioItem, "state" | "filter"> = {}, key = called): void => {
    items.push({ id: studioItemId(holder, family, key), holder, family, name: called, ...more, meaning: "assigned", origin: { kind: "own" }, can: [] });
  };

  for (const { slot, bots = [], unit: group } of slots) {
    for (const to of new Set([...bots.map((bot) => nodeId("bot", bot)), ...(group === undefined ? [] : [nodeId("unit", group)])])) {
      if (!present.has(to)) continue;
      const line = nodeId("event-channel-link", `${id}/${slot}/${to}`), filter = Object.hasOwn(routes, slot) ? routes[slot] : undefined;
      links.push({ id: line, from: node, to, kind: CHANNEL, state: LINE_STATE[state], can: [can("unlink_event_channel")] });
      if (filter !== undefined) own(line, "event-filter", slot, { filter });
    }
  }
  for (const holder of new Set(links.map(({ to }) => to))) {
    items.push({ id: studioItemId(holder, CHANNEL, id), holder, family: CHANNEL, name, state, meaning: "routed", origin: { kind: "inherited", from: node }, can: [] });
  }

  own(node, "event-address", source.mode, source.everyMinutes === undefined ? {} : { state: String(source.everyMinutes) });
  if (changes) {
    const kept = source.mode === "poll" ? source.callSecret?.kept : channels.secret(id, "secret") !== null;
    if (kept !== undefined) own(node, "event-secret", source.mode === "poll" ? "call" : "address", { state: kept ? "kept" : "missing" });
    own(node, "event-mandate", nameOf(channel.author) ?? "", { state: mandateModel(mandateOf(id)) }, "mandate");
  }
  return {
    nodes: [{ id: node, kind: CHANNEL, name, state, ...(pausedReason === null ? {} : { why: pausedReason }), can: [can("link_event_channel"), can("turn_event_channel")] }],
    places: [{ node, parent: parent && present.has(parent) ? parent : STUDIO_ROOT }], items, links,
  };
}

/** One that cannot be read hides no other: the family is in `unavailable`, and the others are there. */
export function readEventChannels(viewer: StudioViewer, deps: EventChannelsDeps, present: ReadonlySet<string>): EventChannelParts & { unavailable: string[] } {
  const out: EventChannelParts = { nodes: [], places: [], items: [], links: [] };
  let failed = false;
  const attempt = <T>(read: () => T): T | null => {
    try {
      return read();
    } catch (error) {
      console.error(`the ${CHANNEL} of the Studio's reading could not be read:`, error);
      failed = true;
      return null;
    }
  };
  for (const channel of attempt(() => deps.channels.list()) ?? []) {
    const parts = attempt(() => partsOf(viewer, deps, present, channel));
    if (!parts) continue;
    out.nodes.push(...parts.nodes);
    out.places.push(...parts.places);
    out.items.push(...parts.items);
    out.links.push(...parts.links);
  }
  return { ...out, unavailable: failed ? [CHANNEL] : [] };
}
