// The turn a bot is woken with (demands/clock.ts): the conversation it runs in, whom it acts for and what it may already
// have read. Security invariant: nothing of whose authority it has is kept with the demand; each wake asks again.
import type { Demand } from "../../shared/demands.ts";
import type { WakePlace } from "../demands/clock.ts";
import type { DemandStore } from "../demands/store.ts";
import { eventOrigin, OUTSIDE, OUTSIDE_EVENT, quoteInNote, type WorkOrigin } from "../peer-provenance.ts";
import type { BotRecord, Store } from "../store.ts";
import type { Line } from "../work-lines/lines.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface WakeTurn {
  origin: WorkOrigin;
  /** Nobody asked for what it is for. */
  unattended: boolean;
  /** Whose authority it has when an automation began it (demands/authority.ts); else the person's. */
  automation?: string;
  person?: string;
  /** The demands its execution carries, once: a second execution of the same turn is no other wake. */
  take(): string[];
  /** Its execution began. */
  began(): void;
}

export interface DemandWakesDeps {
  lines: Pick<WorkLinesHost, "registry">;
  demands(): Pick<DemandStore, "threadsOf"> | undefined;
  store: Pick<Store, "bot" | "taskByThread" | "groupByThread" | "createTask">;
  /** The person's own main conversation with the bot, opened if there is none. */
  conversationOf(person: string, bot: BotRecord): string;
  /** A short session beside the line's own: it ends with its turn, and nobody is woken in it. */
  answers(thread: string): boolean;
  /** The person has an account and may talk to the bot now. */
  reaches(person: string, bot: string): boolean;
  /** The person has an account and reads that room now. */
  readsRoom(person: string, thread: string): boolean;
  /** Words that came through a messenger are in this conversation, or of an automation that nobody had confirmed. */
  fromMessenger(thread: string): boolean;
  handedByMessenger(demand: Demand): boolean;
  automationOf(demand: Demand): string | undefined;
  /** The conversations its words were written in (demands/lifecycle.ts). */
  wordsFrom(demand: string): string[];
  /** What one of them had read cannot be told any more. */
  wordsLost(demand: string): boolean;
  markUnknown(thread: string): void;
  /** What one conversation read from outside counts as read in the other. */
  inherit(from: string, to: string): void;
  markOutside(thread: string): void;
  /** Each resolves at the end of the turn or before, and rejects when it was refused. */
  startDirect(bot: string, place: WakePlace, prompt: string, wake: WakeTurn): Promise<void>;
  startRoom(bot: string, place: WakePlace & { room: string }, prompt: string, wake: WakeTurn): Promise<void>;
}

export function createDemandWakes(deps: DemandWakesDeps) {
  const { store } = deps;
  const threadsOf = (demand: Demand): string[] => deps.demands()?.threadsOf(demand.id) ?? [];

  const openChat = (bot: string, thread: string): boolean => {
    const task = store.taskByThread(bot, thread);
    return task !== undefined && !task.closedBy && task.archivedAt === undefined;
  };
  const roomOf = (demand: Demand): { thread: string; room: string } | undefined => {
    for (const thread of threadsOf(demand)) {
      const room = store.groupByThread(thread);
      if (room?.memberIds.includes(demand.owner!)) return { thread, room: room.id };
    }
    return undefined;
  };

  function place(demand: Demand): WakePlace | null {
    const registry = deps.lines.registry(), line = registry && demand.line !== null ? registry.line(demand.line) : null, bot = store.bot(demand.owner ?? "");
    if (!registry || !line || !bot) return null;
    if (line.origin === "room") return roomOf(demand) ?? null;
    const last = threadsOf(demand).find((thread) => openChat(bot.id, thread));
    if (last !== undefined) return { thread: last };
    if (line.origin === "person") return line.ref === null ? null : { thread: deps.conversationOf(line.ref, bot) };
    // Work handed on from another line stays that one's in the next session too.
    const from = demand.rootLine?.id;
    return session(bot, line, from != null && registry.rootsOf(line.id).includes(from) ? from : undefined);
  }
  /** The open conversation of a line that is neither a person's nor a room's, or a new one. */
  function session(bot: BotRecord, line: Line, root?: string): WakePlace | null {
    const registry = deps.lines.registry();
    if (!registry) return null;
    const sessions = registry.sessionsOf(line.id).reverse(), open = sessions.find(({ thread, endedAt }) => endedAt === null && openChat(bot.id, thread) && !deps.answers(thread));
    if (open) return { thread: open.thread };
    const before = sessions.map(({ thread }) => store.taskByThread(bot.id, thread)?.openedBy).find((by) => by !== undefined && by.threadId === undefined);
    // Privacy: the title is kept outside the conversation's file, so it says only the kind the configuration gives the line.
    const task = store.createTask(bot.id, line.label ?? undefined, false, undefined, before ?? { kind: "channel", botId: bot.id, name: bot.name, at: Date.now() });
    if (!task) return null;
    registry.openSession(line.id, task.threadId, undefined, root);
    return { thread: task.threadId };
  }

  /** Security invariant: a room's turn acts for nobody, since others write there too; an event's stays marked as outside. */
  function originOf(demand: Demand, room: boolean): WorkOrigin {
    const { origin, person } = demand;
    // Security: what the resource bot brings back is in the words of its person, who may have written them there.
    const far = deps.wordsLost(demand.id) || deps.wordsFrom(demand.id).some((thread) => deps.fromMessenger(thread)) || deps.handedByMessenger(demand), marked = far ? { messenger: true as const } : {};
    if (origin.kind === "routine") return { ...(origin.ref ? { kind: "outside" as const, routine: origin.ref } : OUTSIDE), ...marked };
    if (origin.kind === "outside") return { ...(origin.source === "webhook" ? OUTSIDE_EVENT : OUTSIDE), ...marked };
    const request = quoteInNote(origin.quote || demand.title, 400);
    if (request === "") return OUTSIDE;
    return { kind: "user", request, ...(person !== null && !room ? { person } : {}), ...marked };
  }

  return {
    place,
    session,
    may(demand: Demand): boolean {
      const bot = demand.owner ?? "", line = demand.line === null ? null : deps.lines.registry()?.line(demand.line);
      if (line?.origin === "room") {
        const room = roomOf(demand);
        return room !== undefined && (demand.person === null || deps.readsRoom(demand.person, room.thread));
      }
      return demand.person === null || deps.reaches(demand.person, bot);
    },
    /** Resolves once the execution began; what ends it after that is the execution's own to tell. */
    async start(bot: string, at: WakePlace, prompt: string, demands: readonly Demand[]): Promise<void> {
      // Security: whoever gives out a group's work does it for nobody, so with nobody's authority.
      const leads = demands[0]!.owner === null, origin = originOf(leads ? { ...demands[0]!, origin: { kind: "outside", source: demands[0]!.origin.source === "webhook" ? "webhook" : "peer" } } : demands[0]!, at.room !== undefined);
      for (const from of new Set(demands.flatMap(({ id }) => deps.wordsFrom(id)))) if (from !== at.thread) deps.inherit(from, at.thread);
      if (demands.some(({ id }) => deps.wordsLost(id))) deps.markUnknown(at.thread);
      if (eventOrigin(origin)) deps.markOutside(at.thread);
      let begun = false, tell = (): void => {};
      const began = new Promise<void>((resolve) => { tell = () => { begun = true; resolve(); }; });
      const ids = demands.map(({ id }) => id);
      const automation = leads ? undefined : deps.automationOf(demands[0]!), person = leads ? null : demands[0]!.person;
      const wake: WakeTurn = { ...(automation === undefined ? {} : { automation }), ...(person === null ? {} : { person }), origin, unattended: origin.kind !== "user", take: () => { tell(); return ids.splice(0); }, began: () => tell() };
      const turn = at.room !== undefined ? deps.startRoom(bot, { ...at, room: at.room }, prompt, wake) : deps.startDirect(bot, at, prompt, wake);
      await Promise.race([began, turn]);
      if (begun) { turn.catch(() => {}); return; }
      throw new Error("the turn did not start");
    },
  };
}

export interface RoomWakeDeps<Operation, Bot> {
  /** One turn at a time in each room conversation. */
  queues: Map<string, Promise<void>>;
  bot(id: string): Bot | undefined;
  problem(at: { groupId: string; threadId: string; botId: string }): string | undefined;
  begin(room: string, thread: string, bot: string): Operation;
  finish(room: string, operation: Operation): void;
  /** Waits for the member to be free; false when it is not to run. */
  ready(operation: Operation, thread: string, bot: Bot): Promise<boolean>;
  turn(operation: Operation, room: string, thread: string, bot: string, prompt: string): Promise<unknown>;
}

/** A member's own turn in its room, which answers no line of a person. */
export function createRoomWake<Operation extends { cancelled: boolean; wake?: WakeTurn & { prompt: string } }, Bot>(deps: RoomWakeDeps<Operation, Bot>): DemandWakesDeps["startRoom"] {
  return (botId, { thread, room }, prompt, wake) => {
    const operation = deps.begin(room, thread, botId);
    operation.wake = { ...wake, prompt };
    const run = (deps.queues.get(thread) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const bot = deps.bot(botId), problem = deps.problem({ groupId: room, threadId: thread, botId });
      if (problem !== undefined || !bot) throw new Error(problem ?? "The bot is gone");
      if (!operation.cancelled && await deps.ready(operation, thread, bot)) await deps.turn(operation, room, thread, botId, prompt);
    }).finally(() => deps.finish(room, operation));
    deps.queues.set(thread, run.catch(() => {}));
    return run;
  };
}
