// The routines, webhooks, app events and event channels of the Studio's reading (2026-12-27-85): name and state, with the
// sight each person has of them on their own lists (ADR 0027 and event-channel-view.ts). Security invariant: a channel
// with a bot out of the reader's sight is left out whole.
import type { ChannelView } from "../../shared/event-channel-view.ts";
import { nodeId, STUDIO_ROOT, type StudioItem, type StudioNode, type StudioPlace } from "../../shared/studio.ts";
import { routineVisible, webhookVisible, type RoutineRef } from "../bot-visibility.ts";
import type { StudioViewer } from "./structure.ts";

type Automation = RoutineRef & { id: string; name: string; enabled: boolean };

export interface AutomationsDeps {
  routines(): readonly Automation[];
  webhooks(): readonly Automation[];
  appTriggers(): readonly Automation[];
  /** The channels this reader is shown. */
  channels(): ReadonlyArray<Pick<ChannelView, "id" | "name" | "state" | "slots" | "unit">>;
  /** Whether the bot is still there. */
  hasBot(botId: string): boolean;
}

export interface Automations { nodes: StudioNode[]; places: StudioPlace[]; items: StudioItem[]; unavailable: string[] }

const CHANNEL = "event-channel";

export function readAutomations({ visible }: StudioViewer, deps: AutomationsDeps, present: ReadonlySet<string>): Automations {
  const out: Automations = { nodes: [], places: [], items: [], unavailable: [] };
  const family = (name: string, read: () => Partial<Automations>) => {
    try {
      const { nodes = [], places = [], items = [] } = read();
      out.nodes.push(...nodes);
      out.places.push(...places);
      out.items.push(...items);
    } catch (error) {
      console.error(`the ${name} of the Studio's reading could not be read:`, error);
      out.unavailable.push(name);
    }
  };
  const ofBots = (name: string, list: () => readonly Automation[], shown: (one: Automation) => boolean) => family(name, () => ({
    items: list().filter(shown).flatMap((one) => {
      const holder = nodeId("bot", String(one.botId));
      return present.has(holder)
        ? [{ id: `${holder}/${name}/${one.id}`, holder, family: name, name: one.name, state: one.enabled ? "on" : "paused", meaning: "assigned" as const, origin: { kind: "own" as const }, can: [] }] : [];
    }),
  }));
  ofBots("routine", deps.routines, (one) => routineVisible(one, visible));
  ofBots("webhook", deps.webhooks, (one) => webhookVisible(one, visible));
  ofBots("app-event", deps.appTriggers, (one) => webhookVisible(one, visible));

  family(CHANNEL, () => {
    const channels = deps.channels().filter(({ slots }) => slots.every(({ bots = [] }) => bots.every((id) => !deps.hasBot(id) || visible.bot(id))));
    return {
      nodes: channels.map(({ id, name, state }) => ({ id: nodeId(CHANNEL, id), kind: CHANNEL, name, state, can: [] })),
      places: channels.map(({ id, unit }) => ({ node: nodeId(CHANNEL, id), parent: unit && present.has(nodeId("unit", unit.id)) ? nodeId("unit", unit.id) : STUDIO_ROOT })),
      items: channels.flatMap(({ id, name, state, slots }) => {
        const holders = new Set(slots.flatMap(({ bots = [], unit }) => [...bots.map((bot) => nodeId("bot", bot)), ...(unit === undefined ? [] : [nodeId("unit", unit)])]));
        return [...holders].filter((holder) => present.has(holder)).map((holder): StudioItem => ({
          id: `${holder}/${CHANNEL}/${id}`, holder, family: CHANNEL, name, state, meaning: "routed", origin: { kind: "inherited", from: nodeId(CHANNEL, id) }, can: [],
        }));
      }),
    };
  });
  return out;
}
