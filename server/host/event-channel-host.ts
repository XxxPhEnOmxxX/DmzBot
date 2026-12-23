// The entry channels on this server: their file, the door their systems call and the routes their people use. No bot is
// woken from here yet (2026-12-23-16 does): while `wakes` is false a channel only collects and watches.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { type CardParty, createCardNames } from "../event-channels/card-names.ts";
import { createChannelIngress } from "../event-channels/ingress.ts";
import { createIntake } from "../event-channels/intake.ts";
import { openEventChannels } from "../event-channels/store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createEventChannelRoutes } from "../routes/event-channels.ts";
import { isRestricted } from "../bot-visibility.ts";
import { type ChannelBot, createChannelReadiness } from "./event-channel-readiness.ts";
import { createChannelViews, type SeenBots } from "./event-channel-view.ts";

const SWEEP_MS = 60 * 60_000;

export interface EventChannelHostDeps {
  dataDir: string;
  wakes?: boolean;
  ingress(): { available: boolean; baseUrl: string };
  visible(auth: RequestAuth): SeenBots;
  people: { permissionsOf(person: string): ReadonlySet<Permission> | null };
  level(person: string, botId: string): BotAccessLevel;
  bot(id: string): (ChannelBot & CardParty) | null;
  team(key: string): CardParty | null;
}

/** The server's own bots and departments, as a channel asks about them. A department's readers are not worked out here, so
 * it counts as open. */
export function channelParties(bots: { bot(id: string): { name: string; visibility?: unknown; defaultBot?: { person?: string } } | null | undefined; readonly bots: readonly { section?: string }[] }): Pick<EventChannelHostDeps, "bot" | "team"> {
  return {
    bot: (id) => { const found = bots.bot(id); return found ? { name: found.name, ready: true, owner: found.defaultBot?.person ?? null, open: !isRestricted(found.visibility) } : null; },
    team: (key) => (bots.bots.some(({ section }) => section?.trim() === key) ? { name: key, open: true } : null),
  };
}

export type EventChannelHost = ReturnType<typeof createEventChannelHost>;

export function createEventChannelHost({ dataDir, wakes = false, ingress, visible, people, level, bot, team }: EventChannelHostDeps) {
  const channels = openEventChannels(dataDir), intake = createIntake(channels), { door, refused } = createChannelIngress(channels, intake);
  // What a bot may do without asking is looked up once bots are woken: until then no channel turns on anyway.
  const ready = createChannelReadiness({ channels, people, level, bot, need: () => "allowed", wakes: () => wakes });
  const sweep = () => { try { channels.sweep(); } catch (error) { console.error(`event channels: could not clean up (${error instanceof Error ? error.name : "error"})`); } };
  sweep();
  const timer = setInterval(sweep, SWEEP_MS);
  timer.unref();
  let closed = false;
  return {
    channels, intake, door,
    routes: createEventChannelRoutes({ channels, ready, ingress, names: createCardNames({ bot, team }), views: createChannelViews({ channels, refused, visible, bot, team }) }),
    close(): void { if (closed) return; closed = true; clearInterval(timer); channels.close(); },
  };
}
