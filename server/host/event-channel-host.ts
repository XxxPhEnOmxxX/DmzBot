// The entry channels on this server: their file, the door their systems call, the clock that wakes the bots and the
// routes their people use.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { type CardParty, createCardNames } from "../event-channels/card-names.ts";
import { createChannelIngress } from "../event-channels/ingress.ts";
import { createIntake } from "../event-channels/intake.ts";
import { createChannelRequests } from "../event-channels/requests.ts";
import { openEventChannels } from "../event-channels/store.ts";
import { type DueTimer, startDueTimer } from "../due-timer.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createEventChannelTool } from "../routes/event-channel-tool.ts";
import { createEventChannelRoutes } from "../routes/event-channels.ts";
import { isRestricted } from "../bot-visibility.ts";
import type { Store } from "../store.ts";
import { createEventChannelCards, type EventChannelCardsDeps } from "./event-channel-cards.ts";
import { type ChannelPollDeps, createChannelPolls } from "./event-channel-poll.ts";
import { type ChannelBot, createChannelReadiness, type ReadinessDeps } from "./event-channel-readiness.ts";
import { createEventChannelThreads, type EventChannelThreadsDeps } from "./event-channel-thread.ts";
import { createChannelViews, type SeenBots } from "./event-channel-view.ts";
import { createEventChannelWake, type EventChannelWakeDeps } from "./event-channel-wake.ts";

const STOPPING_MS = 10_000, LOOK_MS = 50;

export interface EventChannelHostDeps extends Pick<EventChannelWakeDeps, "runs" | "check" | "conversation" | "tell">, Pick<ReadinessDeps, "need">, Pick<EventChannelCardsDeps, "parked">, Pick<ChannelPollDeps, "tools"> {
  dataDir: string;
  ingress(): { available: boolean; baseUrl: string };
  visible(auth: RequestAuth): SeenBots;
  people: { permissionsOf(person: string): ReadonlySet<Permission> | null };
  level(person: string, botId: string): BotAccessLevel;
  bot(id: string): (ChannelBot & CardParty) | null;
  team(key: string): CardParty | null;
  store: EventChannelThreadsDeps["store"] & Pick<Store, "onChange"> & EventChannelCardsDeps["store"];
  /** A turn still runs or settles in this conversation. */
  busy(botId: string, threadId: string): boolean;
  deleteTasks(botId: string, threadIds: string[]): unknown;
}

/** The server's own bots and departments, as a channel asks about them. A department's readers are not worked out here, so
 * it counts as open. */
export function channelParties(bots: { bot(id: string): { name: string; hidden?: boolean; visibility?: unknown; defaultBot?: { person?: string } } | null | undefined; readonly bots: readonly { section?: string }[] }): Pick<EventChannelHostDeps, "bot" | "team"> {
  return {
    bot: (id) => { const found = bots.bot(id); return found ? { name: found.name, ready: !found.hidden, owner: found.defaultBot?.person ?? null, open: !isRestricted(found.visibility) } : null; },
    team: (key) => (bots.bots.some(({ section }) => section?.trim() === key) ? { name: key, open: true } : null),
  };
}

export type EventChannelHost = ReturnType<typeof createEventChannelHost>;

export function createEventChannelHost({ dataDir, ingress, visible, people, level, bot, team, need, tools, store, busy, deleteTasks, parked, ...lent }: EventChannelHostDeps) {
  const channels = openEventChannels(dataDir), threads = createEventChannelThreads({ channels, store }), wake = createEventChannelWake({ channels, threads, ...lent });
  const intake = createIntake(channels, { stored: (_channel, applied) => { void wake.applied(applied); } }), { door, refused } = createChannelIngress(channels, intake);
  const ready = createChannelReadiness({ channels, people, level, bot, need });
  const polls = createChannelPolls({
    channels, tools, check: lent.check,
    stored: (_channel, applied) => { void wake.applied(applied); },
    failed(channel, { why, paused, tell, cancelled }) {
      if (paused) void wake.applied({ cancelled });
      if (tell) lent.tell({ channel, type: "poll-failing", why, paused });
    },
    skipped: (channel, rounds) => { lent.tell({ channel, type: "poll-late", rounds }); },
  });
  let clocks: DueTimer[] = [];
  /** After a person's change, which may bring a round forward. */
  const applied: typeof wake.applied = (what) => { for (const clock of clocks) clock.poke(); return wake.applied(what); };
  const forget = store.onChange((change) => { if (change.type === "thread.deleted") threads.deleted(change.threadId); });
  let closed = false;

  /** Which conversations go is read before the history that names them does. One whose turn will not stop stays, and
   * asking again reaches it: the channel still knows it was one of its own. */
  async function remove(id: string, what: "channel" | "history", erase: () => { cancelled: string[] } | null = () => channels.delete(id, what)): Promise<void> {
    const going = what === "history" ? channels.conversations.of(id) : [];
    const erased = erase();
    if (!erased) return;
    await wake.applied(erased);
    const works = () => going.some((one) => busy(one.bot, one.thread));
    for (const until = Date.now() + STOPPING_MS; works() && Date.now() < until; ) await new Promise((look) => { setTimeout(look, LOOK_MS); });
    const free = going.filter((one) => !busy(one.bot, one.thread));
    for (const botId of new Set(free.map((one) => one.bot))) deleteTasks(botId, free.filter((one) => one.bot === botId).map(({ thread }) => thread));
    if (free.length < going.length) throw new Error("A conversation is still working.");
  }

  const names = createCardNames({ bot, team }), views = createChannelViews({ channels, refused, visible, people, level, bot, team });
  const requests = createChannelRequests(channels, {
    // Approving its first turning on is what gives it a secret.
    readiness: (channel, author, to) => ready(channel, author, to).filter(({ code }) => code !== "no-secret" || channels.get(channel.id)?.connected !== false),
  });
  const cards = createEventChannelCards({ dataDir, channels, requests, views, names, store, wake: { applied, turnedOn: wake.turnedOn }, ready, remove, parked });

  return {
    /** What bots ask for, and who answers it. */
    cards, tool: createEventChannelTool({ channels, requests, views, cards }),
    channels, intake, door, wake,
    /** The person key of whom this conversation's asks are for; null when no channel opened it. */
    authorOf: (threadId: string): string | null => (closed ? null : threads.authorOf(threadId)),
    routes: createEventChannelRoutes({ channels, ready, ingress, wake: { applied, turnedOn: wake.turnedOn }, remove, names, views }),
    /** Once the routine queue is there. */
    start(): void {
      wake.start();
      clocks = polls.lines.map((run) => startDueTimer({ run, next: polls.next, onError: (error) => { console.error(`event channels: could not look at which system to ask (${error instanceof Error ? error.name : "error"})`); } }));
    },
    close(): void { if (closed) return; closed = true; wake.stop(); for (const clock of clocks) clock.stop(); forget(); channels.close(); },
  };
}
