// The server's side of acting on a line of work (work-lines/actions.ts, hold.ts, ADR 0034): what holds a conversation from
// turns of its own, whose words reach it meanwhile, and what goes on once nothing does.
import { BOT_HELD_CODE } from "../../shared/bot-limit.ts";
import { personOperator } from "../../shared/bot-operators.ts";
import type { LineEventKind } from "../../shared/work-lines.ts";
import type { ResolvedSender } from "../../shared/wire.ts";
import type { DirectSendInput } from "../direct-send.ts";
import type { BotOperators } from "../identity/bot-operators.ts";
import { lineNote, PRIVATE_CHAT } from "../provenance-label.ts";
import type { RoutineRun } from "../routines.ts";
import { serverLine } from "../server-lines.ts";
import { appendQueuedMessages, dropQueuedMessages, queueSteeredMessage } from "../steer-queue.ts";
import type { BotRecord, GroupRecord, Message, Store } from "../store.ts";
import { taskIn } from "../thread-lookup.ts";
import { createLineActions, doneBy, type Guidance, type LineAct, type LineActionsWithCan, type LineActionsDeps } from "../work-lines/actions.ts";
import type { LineAccess } from "../work-lines/access.ts";
import { createLineHolds } from "../work-lines/hold.ts";
import type { Line, LineKey } from "../work-lines/lines.ts";
import type { LinePlaces } from "./line-places.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

/** How often a line someone may no longer keep is looked for. */
const LOOK_MS = 60_000;

export interface LineHoldsHostDeps {
  /** `features.singleLine`. Off, no line is held: nobody could let it go. What was held is again once it is on. */
  on(): boolean;
  lines: Pick<WorkLinesHost, "registry">;
  places: Pick<LinePlaces, "ofThread">;
  store: Pick<Store, "bot" | "botByThread" | "group"> & { readonly groups: readonly GroupRecord[] };
  operators: Pick<BotOperators, "isOperator">;
  roomHeld(group: GroupRecord, botId: string): boolean;
  language(threadId: string): string | undefined;
  /** What waited may go on: messages, runs and handed-on work. */
  goOn(): void;
  /** A conversation the operator had is the bot's again. */
  returned(threadId: string): void;
}

/** What says where a run will work, before it has a conversation. */
export interface RunPlaces {
  channel(run: RoutineRun): { thread: string } | { key: LineKey } | null;
  conversation(run: RoutineRun): string | null;
  person(run: RoutineRun): string | null | undefined;
}

export function createLineHoldsHost({ on, lines, places, store, operators, roomHeld, language, goOn, returned }: LineHoldsHostDeps) {
  const released: LineActionsDeps["released"] = ({ id }) => {
    // Whoever asked is told first: this can be found out in the middle of asking whether a turn may start.
    queueMicrotask(() => {
      if (holds.held(id) === null) for (const { thread, endedAt } of lines.registry()?.sessionsOf(id) ?? []) if (endedAt === null) returned(thread);
      goOn();
    });
  };
  const holds = createLineHolds({
    registry: () => (on() ? lines.registry() : null),
    lineOf: (threadId) => { const bot = store.botByThread(threadId); return bot ? places.ofThread(threadId, bot.id) : null; },
    roomHeld: ({ ref, bot }) => { const group = ref === null ? null : store.group(ref); return Boolean(group && roomHeld(group, bot)); },
    anyRoomHeld: () => store.groups.some(({ holds: held }) => held !== undefined && Object.keys(held).length > 0),
    operates: (botId, person) => operators.isOperator(botId, personOperator(person)),
    released,
  });
  const clock = setInterval(() => { try { holds.look(); } catch (error) { console.error(`work lines: could not look at who keeps a line (${error instanceof Error ? error.name : "error"})`); } }, LOOK_MS);
  clock.unref?.();
  return {
    holds, released,
    heldLine: holds.heldLine,
    /** The key of whoever took the line of this conversation over. */
    keeperOf(botId: string, threadId: string): string | null {
      const line = on() ? places.ofThread(threadId, botId) : null;
      return line === null ? null : holds.takenBy(line)?.person ?? null;
    },
    /** Whoever the line was with has gone on to another bot: nobody keeps it any more. */
    giveBack(threadId: string): void {
      const bot = on() ? store.botByThread(threadId) : undefined, id = bot ? places.ofThread(threadId, bot.id) : null, line = id === null ? null : lines.registry()?.line(id);
      if (line && holds.giveBack(line.id)) released(line);
    },
    /** Whether the line this run works in is held: that of its conversation, or of the one it would open. */
    heldRun(run: RoutineRun, { channel, conversation, person }: RunPlaces): boolean {
      if (!on() || !holds.any() || run.target === "room-goal") return false;
      const joined = run.threadId ?? (run.batchRef === undefined ? conversation(run) : null);
      const at = joined ? { thread: joined } : run.batchRef !== undefined ? channel(run) : { key: { bot: run.botId, origin: "person", source: "", ref: person(run) ?? null } as const };
      if (!at) return false;
      if ("thread" in at) return holds.heldLine(at.thread) !== null;
      const line = lines.registry()?.lineAt(at.key);
      return Boolean(line && holds.held(line.id) !== null);
    },
    /** Refused as a paused bot's turn is, so whatever asked for it tries again later. */
    assertFree(threadId: string): void {
      const held = holds.heldLine(threadId);
      if (held) throw Object.assign(new Error(serverLine(language(threadId), held === "taken" ? "server.lineTaken" : "server.linePaused")), { status: 409, code: BOT_HELD_CODE });
    },
    close(): void { clearInterval(clock); },
  };
}

export type LineHoldsHost = ReturnType<typeof createLineHoldsHost>;

export interface LineActionsHostDeps {
  lines: Pick<WorkLinesHost, "registry">;
  places: Pick<LinePlaces, "sessionsOf">;
  access: Pick<LineAccess, "reachLine" | "allows" | "opens">;
  held: LineHoldsHost;
  store: Pick<Store, "bot" | "groupByThread" | "appendMessage" | "messagesFor">;
  personName(key: string): string | null | undefined;
  threadBusy(botId: string, threadId: string): boolean;
  /** The member a room's turn is of now. */
  roomSpeaker(threadId: string): string | undefined;
  interruptMember(groupId: string, botId: string): Promise<void>;
  stopThread(botId: string, threadId: string, by?: ResolvedSender): Promise<void>;
  takeOver(botId: string, threadId: string, by?: ResolvedSender): Promise<void>;
  /** The work this conversation handed on and waits for. */
  handedOn(threadId: string): readonly { botId: string; groupId?: string }[];
  /** Ends a session of work, with what is still owed in it. */
  endSession(threadId: string, person: string | null): void;
  setRoomHold(groupId: string, botId: string, held: boolean): unknown;
  send(input: DirectSendInput): Promise<unknown>;
  drain(): void;
  /** A short session beside the line's own, which works: it ends with its turn. */
  answers(threadId: string): boolean;
  /** What one conversation read of outside comes with what is said from it in another. */
  inherit?(from: string, to: string): void;
  /** What whoever took the line wrote there on the web goes to who the line is with, where they wrote from. */
  outside?(botId: string, threadId: string, message: Message): void;
  /** The conversation has lines no turn read. */
  wrote(bot: BotRecord, threadId: string): void;
}

const KINDS = { guide: "guided", pause: "paused", resume: "resumed", cancel: "cancelled", take: "taken", return: "returned" } as const satisfies Record<LineAct, LineEventKind>;

/** The conversations of a line that did not end. Last, the one words go to: never a short one beside another; then where its
 * people wrote last, before where the bot worked last: a routine's conversation is of the same line. */
export function openSessionsOf({ store, places, answers }: Pick<LineActionsHostDeps, "places" | "answers"> & { store: Pick<Store, "bot"> }, line: Line): string[] {
  const last = (thread: string) => { const task = taskIn(store.bot(line.bot)?.tasks, thread); return [answers(thread) ? 0 : 1, task?.askedAt ?? 0, task?.updatedAt ?? 0] as const; };
  const open = places.sessionsOf(line).filter(({ endedAt }) => endedAt === null).map(({ thread }) => ({ thread, at: last(thread) }));
  return open.sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.at[2] - b.at[2]).map(({ thread }) => thread);
}

export function createLineActionsHost(deps: LineActionsHostDeps): LineActionsWithCan {
  const { store, held, access, personName } = deps;
  const nameOf = (person: string): ResolvedSender => ({ name: personName(person) ?? "", id: person });

  async function guide(words: Guidance): Promise<void> {
    const { line: { bot, id }, thread, text, how, who } = words;
    if (who.thread !== undefined) deps.inherit?.(who.thread, thread);
    const from = how === "bot" ? bot : who.bot, sender: ResolvedSender = from === undefined ? nameOf(who.person!) : { name: store.bot(from)?.name ?? "" };
    if (how === "person") { await deps.send({ botId: bot, threadId: thread, text, sender, trigger: { kind: "user", label: sender.name }, personPresent: true }); return; }
    // Security invariant: a guided turn acts for nobody. The operator's own accounts are not lent to it, and it is no
    // request of the person whose line it is: both follow from `relayed` (turn-actor.ts, peer-provenance.ts).
    const row = { role: "user", kind: "text", text, sender, relayed: true, operator: from === undefined ? "person" : "bot" } as const satisfies Omit<Message, "id" | "at">;
    if (held.holds.held(id) === "taken") {
      const written = store.appendMessage(thread, row);
      // Only their own words, typed on the web: not another operator's, nor what a bot wrote for them.
      if (who.thread === undefined && who.person !== undefined && held.holds.takenBy(id)?.person === who.person) deps.outside?.(bot, thread, written);
      const owner = store.bot(bot);
      if (owner) deps.wrote(owner, thread);
      return;
    }
    queueSteeredMessage(bot, thread, text, { sender, operator: row.operator, trigger: { kind: "user", label: sender.name }, prompt: `${lineNote(row, PRIVATE_CHAT)}\n${text}` });
    deps.drain();
  }

  return createLineActions({
    line: (id) => deps.lines.registry()?.line(id) ?? null,
    allows: access.allows, reachLine: access.reachLine, holds: held.holds,
    openSessions: (line, who) => openSessionsOf({ ...deps, places: { sessionsOf: (one) => deps.places.sessionsOf(one).filter((session) => access.opens(who, one, session)) } }, line),
    working: (botId, threadId) => (store.groupByThread(threadId) ? deps.roomSpeaker(threadId) === botId : deps.threadBusy(botId, threadId)),
    // In a room its members' hand-offs share the conversation: stopping one member is the room's own to say.
    handedOn: (threadId) => !store.groupByThread(threadId) && deps.handedOn(threadId).length > 0,
    takeOver: (botId, threadId, person) => deps.takeOver(botId, threadId, person === undefined ? undefined : nameOf(person)),
    async stop(botId, threadId, person) {
      const room = store.groupByThread(threadId);
      if (room) await deps.interruptMember(room.id, botId);
      else await deps.stopThread(botId, threadId, person === undefined ? undefined : nameOf(person));
    },
    // Ended first in the registry, which keeps the first who did it.
    end(threadId, person, by) { dropQueuedMessages(threadId); deps.lines.registry()?.endSession(threadId, "cancelled", undefined, by); deps.endSession(threadId, person ?? null); },
    holdRoom: ({ ref, bot }, on) => { deps.setRoomHold(ref!, bot, on); },
    guide,
    released: held.released,
    flush(botId, threads) {
      for (const thread of threads) if (appendQueuedMessages(store, botId, thread)) { const owner = store.bot(botId); if (owner) deps.wrote(owner, thread); }
    },
    acted(line, action, who, thread) {
      // The end of its sessions says it already.
      if (action === "cancel" && line.origin !== "person" && line.origin !== "room") return;
      try { deps.lines.registry()?.recordLine({ line: line.id, kind: KINDS[action], actor: doneBy(who, line.bot), ...(thread === null ? {} : { thread }) }); }
      catch (error) { console.error(`work lines: what was done to one was not kept (${error instanceof Error ? error.name : "error"})`); }
    },
  });
}
