// The entry channels on this server: their file, the door their systems call, the clock that wakes the bots and the
// routes their people use.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { type CardParty, createCardNames } from "../event-channels/card-names.ts";
import { createChannelIngress } from "../event-channels/ingress.ts";
import type { PollMcpTool } from "../event-channels/poll-call.ts";
import { membersOf } from "../event-channels/groups.ts";
import { createIntake } from "../event-channels/intake.ts";
import { createChannelChanges } from "../event-channels/channel-changes.ts";
import { createChannelRequests } from "../event-channels/requests.ts";
import { openEventChannels } from "../event-channels/store.ts";
import { type DueTimer, startDueTimer } from "../due-timer.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createChannelEvent, listsChannelEvent } from "../routes/channel-event.ts";
import { createEventChannelTool } from "../routes/event-channel-tool.ts";
import { createEventChannelRoutes } from "../routes/event-channels.ts";
import { isRestricted } from "../bot-visibility.ts";
import type { OrgSnapshot } from "../identity/org.ts";
import type { AutomationAuthority } from "./automation-authority.ts";
import { createEventChannelCards, type EventChannelCardsDeps } from "./event-channel-cards.ts";
import { type ChannelPollDeps, createChannelPolls } from "./event-channel-poll.ts";
import type { ChannelMcp } from "./event-channel-mcp.ts";
import { type ChannelBot, createChannelReadiness, type ReadinessDeps } from "./event-channel-readiness.ts";
import { createEventChannelThreads, type EventChannelThreadsDeps } from "./event-channel-thread.ts";
import { createChannelViews, type SeenBots } from "./event-channel-view.ts";
import type { QuestionHost } from "./event-channel-unanswered.ts";
import { createEventChannelWake, type EventChannelWakeDeps } from "./event-channel-wake.ts";

const STOPPING_MS = 10_000, LOOK_MS = 50;

export interface EventChannelHostDeps extends Pick<EventChannelWakeDeps, "singleLine" | "runs" | "check" | "conversation" | "members" | "tell">, Pick<QuestionHost, "waits" | "stopTurn">, Pick<ReadinessDeps, "need">, Pick<EventChannelCardsDeps, "parked">, Pick<ChannelPollDeps, "tools">, Pick<ReadinessDeps, "units" | "respondsFor"> {
  dataDir: string;
  lines: EventChannelThreadsDeps["lines"];
  /** Whether someone took this conversation over. */
  kept?: EventChannelThreadsDeps["kept"];
  guides?: EventChannelThreadsDeps["guides"];
  /** When something last happened in a conversation (line-idle.ts). Asked only with the single line on; off, only events count. */
  usedAt?(threadId: string): number;
  subjectClosed?: EventChannelThreadsDeps["subjectClosed"];
  zone?: EventChannelThreadsDeps["zone"];
  mcp: ChannelMcp;
  ingress(): { available: boolean; baseUrl: string };
  visible(auth: RequestAuth): SeenBots;
  people: { permissionsOf(person: string): ReadonlySet<Permission> | null };
  level(person: string, botId: string): BotAccessLevel;
  bot(id: string): (ChannelBot & CardParty) | null;
  store: EventChannelThreadsDeps["store"] & QuestionHost["store"] & EventChannelCardsDeps["store"];
  /** The rule every automation follows when someone else changes it, and the record of who took it over. */
  authority: Pick<AutomationAuthority, "editing" | "claim">;
  /** Whether the bot could start a turn nobody waits for; `missing`: gone or paused. */
  botState(botId: string): "ready" | "busy" | "missing";
  botPaused?(botId: string): boolean;
  /** A usage limit keeps the bot from any turn nobody waits for. */
  spent(botId: string): boolean;
  /** A turn still runs or settles in this conversation. */
  busy(botId: string, threadId: string): boolean;
  deleteTasks(botId: string, threadIds: string[]): unknown;
}

interface ServerBot { id: string; unitId?: string; hidden?: boolean; defaultBot?: { person?: string } }
interface ServerBots {
  bot(id: string): (Omit<ServerBot, "id"> & { name: string; visibility?: unknown }) | null | undefined;
  readonly bots: readonly ServerBot[];
}
/** The groups of this server (ADR 0014), as a channel asks about them. */
export interface ChannelOrg { org: { read(): OrgSnapshot }; manages: { respondsFor(person: string, unit: string): boolean } }
/** Each group that is not archived, by its path of names: a name is only unique among its siblings. */
function livingUnits({ units }: OrgSnapshot): Map<string, string> {
  const path = (id: string): string => { const { name, parentId } = units.get(id)!; return parentId === null ? name : `${path(parentId)} / ${name}`; };
  return new Map([...units.values()].filter(({ archived }) => !archived).map(({ id }) => [id, path(id)]));
}

/** The server's own bots and groups, as a channel asks about them. The readers of a group are not worked out here, so it
 * counts as open. */
export function channelParties(bots: ServerBots, org?: ChannelOrg): Pick<EventChannelHostDeps, "bot" | "units" | "respondsFor" | "members"> {
  const units = (): Map<string, string> => (org ? livingUnits(org.org.read()) : new Map());
  return {
    bot: (id) => { const found = bots.bot(id); return found ? { name: found.name, ready: !found.hidden, owner: found.defaultBot?.person ?? null, open: !isRestricted(found.visibility) } : null; },
    units,
    respondsFor: (person, unit) => org?.manages.respondsFor(person, unit) === true,
    members: (filling) => membersOf(filling, {
      units: "unit" in filling ? units() : new Map(),
      bots: bots.bots.map(({ id, unitId, hidden, defaultBot }) => ({ id, unitId, hidden, owner: defaultBot?.person ?? null })),
    }),
  };
}

export type EventChannelHost = ReturnType<typeof createEventChannelHost>;

export function createEventChannelHost({ dataDir, ingress, visible, people, level, bot, units, respondsFor, need, tools, mcp, store, busy, botState, spent, waits, stopTurn, deleteTasks, authority, parked, lines, kept, guides, usedAt, subjectClosed, zone, ...lent }: EventChannelHostDeps) {
  const channels = openEventChannels(dataDir, { authorship: {
    taking(channel, { slots }, by) {
      // The bots named and still there; who may put a team in it is asked by whoever takes the change.
      const botIds = [channel.slots, slots].flatMap((one) => Object.values(one)).flatMap((one) => ("bots" in one ? one.bots : [])).filter((id) => bot(id) !== null);
      return { unpause: "pausedReason" in authority.editing("channel", wake.item(channel), { botIds, changed: true }, { person: by }) };
    },
    taken(channel, previous) {
      authority.claim("channel", { ...wake.item(channel), createdBy: previous }, { createdBy: channel.author });
      lent.tell({ channel: channel.id, type: "taken", previous });
    },
  }, answers: (channel, slot) => {
    const filling = channel.slots[slot];
    return filling !== undefined && lent.members(filling).some((id) => botState(id) !== "missing" && !spent(id) && takes(id, channel, slot));
  }, ...(usedAt ? { usedAt: (threadId: string) => (lent.singleLine() ? usedAt(threadId) : null) } : {}) }), threads = createEventChannelThreads({ channels, store, lines, ...(kept ? { kept } : {}), ...(guides ? { guides } : {}), ...(subjectClosed ? { subjectClosed } : {}), ...(zone ? { zone } : {}) });
  const { lacks: ready, ownerLacks, leftOut, takes } = createChannelReadiness({ channels, people, level, bot, need, tool: mcp.state, members: lent.members, units, respondsFor });
  const wake = createEventChannelWake({
    channels, threads, ready, ownerLacks, ...lent, works: busy, questions: { store, waits, stopTurn },
    botNow: (id, channel, slot) => { const state = botState(id); return state === "missing" || !takes(id, channel, slot) ? "off" : state === "ready" ? "free" : "busy"; },
  });
  const intake = createIntake(channels, { stored: (_channel, applied) => { void wake.applied(applied); } }), { door, refused } = createChannelIngress(channels, intake);
  const polls = createChannelPolls({
    channels, tools, mcp, check: lent.check,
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

  const unit = (id: string): CardParty | null => { const name = units().get(id); return name === undefined ? null : { name, open: true }; };
  const names = createCardNames({ bot, unit }), views = createChannelViews({ channels, refused, visible, people, level, bot, units, respondsFor, members: lent.members });
  const requests = createChannelRequests(channels, {
    // Approving its first turning on is what gives it a secret.
    readiness: (channel, author, to) => ready(channel, author, to).filter(({ code }) => code !== "no-secret" || channels.get(channel.id)?.connected !== false),
  });
  const toolTaken = (id: string, { bot: botId, server, tool }: PollMcpTool): void => { mcp.taken(id, botId, server, tool); };
  const cards = createEventChannelCards({ dataDir, channels, requests, views, names, store, wake: { applied, turnedOn: wake.turnedOn }, ready, leftOut, toolTaken, remove, parked });
  const changes = createChannelChanges({ channels, ready, leftOut, names, wake: { applied, turnedOn: wake.turnedOn }, toolTaken });

  return {
    /** What bots ask for, and who answers it. */
    cards, tool: createEventChannelTool({ channels, requests, views, cards }),
    channels, views, intake, door, wake,
    /** The channel_event tool, and which conversations list it. */
    event: createChannelEvent({ channels, emit: wake.emit }), listsEvent: (threadId: string): boolean => !closed && listsChannelEvent(channels, threadId),
    /** The person key of whom this conversation's asks are for; null when no channel opened it. */
    authorOf: (threadId: string): string | null => (closed ? null : threads.authorOf(threadId)),
    /** The one way a person's change is checked, agreed to and written, for every screen that makes one. */
    changes,
    routes: createEventChannelRoutes({ channels, query: polls.query, ingress, changes, applied, remove, views }),
    /** Whether this conversation only answers beside one that works: its turns take none of the bot's places. */
    answers: (threadId: string): boolean => !closed && threads.answers(threadId),
    workDone: (threadId: string, outcome: "done" | "cancelled"): void => { if (!closed) threads.workDone(threadId, outcome); },
    /** Someone cancelled the work of this conversation. */
    cancel(threadId: string): void { if (!closed) threads.cancel(threadId); },
    /** Whoever took this conversation over gave it back, and nothing works in it: one of a single notice is over. */
    returned(threadId: string): void { if (!closed) threads.turnEnded(threadId); },
    /** Where a run of a channel would work (event-channel-thread.ts). */
    whereTo(run: { botId: string; webhookId?: string; subjectRef?: string }) { return closed || run.webhookId === undefined ? null : threads.whereTo({ channel: run.webhookId, subject: run.subjectRef ?? null }, run.botId); },
    /** Once the routine queue is there. */
    start(): void {
      wake.start();
      clocks = polls.lines.map((run) => startDueTimer({ run, next: polls.next, onError: (error) => { console.error(`event channels: could not look at which system to ask (${error instanceof Error ? error.name : "error"})`); } }));
    },
    /** Nothing of a channel starts from here on. What is written about its conversations can still be read. */
    close(): void { if (closed) return; closed = true; wake.stop(); for (const clock of clocks) clock.stop(); forget(); },
    /** Closes its database, once no turn can start. */
    release(): void { channels.close(); },
  };
}
