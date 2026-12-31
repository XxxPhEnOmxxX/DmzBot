// The front of a bot's work (ADR 0034, item 3): the conversation someone talks with it in, that of a person, of a room or
// of another bot's link. What its turns are told of the lines behind it, how they read and act on one, and what does
// not fit where their answer goes. All of it is there only with `features.singleLine`.
import { audienceMember } from "../audience.ts";
import { cameByMessenger } from "../messenger-lines.ts";
import type { DemandCommands } from "../demands/commands.ts";
import { type DemandBoard, DEMANDS_ROWS, NO_BOARD } from "../demands/prompt.ts";
import type { DemandAsker } from "../demands/view.ts";
import type { ComeBackTurn } from "./come-backs.ts";
import type { DemandsTurn } from "../routes/internal-demands.ts";
import { createInternalLinesRoutes, type LinesTurn } from "../routes/internal-lines.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { dropQueuedMessages } from "../steer-queue.ts";
import type { PromptPart } from "../system-prompt.ts";
import type { Message, Store } from "../store.ts";
import { taskIn } from "../thread-lookup.ts";
import type { Asker } from "../work-lines/access.ts";
import { BOARD_LINES, createBoard, stateNow } from "../work-lines/board.ts";
import { createReplyRoutes, type ReplyRoute, routeNote, WEB_ROUTE } from "../work-lines/reply-route.ts";
import { createLineAccessHost, type LineAccessHostDeps } from "./line-access-host.ts";

/** Its id is what puts it in the prompt's volatile half: it changes whenever a line does. */
const PART = { id: "lines-now", label: "Work under way" } as const;

/** What a demand needs said before there is one: the same for every turn, so it stays in the prompt's stable half. */
const KEEPS_OPEN = { id: "keeps-open", label: "Leaving work open",
  text: "\n\nYour answer closes what you were asked. If a step is left, yours, the person's or someone else's, keep it open with demands before you end: what is missing, who owes it and when to look again." } as const satisfies PromptPart;

/** What is still open (host/demand-board-host.ts). */
export interface FrontDemands {
  demandBoard(who: DemandAsker): DemandBoard;
  internal(turn: DemandsTurn): RouteHandler;
  runDemand: DemandCommands["runDemand"];
  /** This demand is in a line that is theirs only as an operator. */
  crosses(who: DemandAsker, id: string): boolean;
}

export interface LineFrontDeps extends Omit<LineAccessHostDeps, "stateOf"> {
  store: LineAccessHostDeps["store"] & Pick<Store, "groupByThread" | "setTaskAskedAt">;
  /** The people whose own words a turn answers (host/turn-actor.ts). */
  askersOf(threadId: string, generation: string): readonly string[];
  /** A stranger's words come in there, by a key or by a link, whoever's conversation it is. */
  outside(threadId: string): boolean;
  /** Something waits for its turn in this conversation. */
  waits(botId: string, threadId: string): boolean;
  /** The conversation this person comes back to with the bot. */
  mainOf(person: string, botId: string): string | undefined;
  /** The messengers this server has a connection for, which of them a line sent with this id came by, and whether files may
   * go where the last one of this conversation came from. */
  messengers?: LineAccessHostDeps["messengers"] & { routes: readonly ReplyRoute[]; cameBy(sendId: string): string | null; files(botId: string, threadId: string): boolean };
  readAcross(threadId: string): void;
  inherit(from: string, to: string): void;
}

export function createLineFront(deps: LineFrontDeps) {
  const { on, lines, places, store, actions } = deps;
  const stateOf: LineAccessHostDeps["stateOf"] = ({ bot }, thread) => stateNow(lines.registry()?.stateOf(thread) ?? null, store.botByThread(thread)?.id === bot && deps.waits(bot, thread));
  const { access, act, routes: web, nameOf, notes, page, counted, sessionsOf } = createLineAccessHost({ ...deps, actions: { ...actions, inherit: deps.inherit }, stateOf });
  let demands: FrontDemands | undefined;
  const heldNow = ({ id }: { id: string }) => actions.held.holds.held(id);
  const openedBy = (threadId: string) => taskIn(store.botByThread(threadId)?.tasks, threadId)?.openedBy;
  const lineOf = (botId: string, threadId: string): string | null => (on() ? places.ofThread(threadId, botId) : null);

  /** Security invariant: a turn that is not one person's own request, or a linked bot's, is for nobody, and nobody
   * operates a bot. */
  function askerOf({ botId, threadId, generation }: { botId: string; threadId: string; generation: string }): Asker {
    const opened = openedBy(threadId);
    if (opened?.kind === "link") return { bot: opened.botId, thread: threadId };
    if (store.botByThread(threadId)?.id !== botId && !store.groupByThread(threadId)) return {};
    const [person, ...others] = deps.askersOf(threadId, generation);
    return { ...(person !== undefined && !others.length ? { person } : {}), thread: threadId };
  }
  /** The conversation of a link whose other bot operates this one. */
  function connected(threadId: string): boolean {
    const bot = store.botByThread(threadId), opened = openedBy(threadId);
    return on() && bot != null && opened?.kind === "link" && access.operates({ bot: opened.botId, thread: threadId }, bot.id);
  }

  const replies = createReplyRoutes({ registry: () => (on() ? lines.registry() : null) });
  for (const route of deps.messengers?.routes ?? []) replies.registerRoute(route);
  const board = createBoard({
    linesOf: places.linesOf, sessionsOf, stateOf, shows: access.shows, heldNow,
    ownLine: (botId, threadId) => places.ofThread(threadId, botId),
    mainOf: ({ origin, ref, bot }) => (origin === "person" && ref !== null ? deps.mainOf(ref, bot) ?? null : null),
  });
  /** Who a turn reads and changes demands for; null where none are for it. Security invariant: a stranger's call may come
   * into a person's conversation, whose line it is not of. */
  function demandAsker(botId: string, threadId: string, generation: string): DemandAsker | null {
    if (!on() || deps.outside(threadId) || (openedBy(threadId)?.kind === "link" && !connected(threadId))) return null;
    return { ...askerOf({ botId, threadId, generation }), self: botId };
  }
  /** Work that another bot handed on in a person's or a room's line is told nothing else of it. */
  function demandsFor(botId: string, threadId: string, generation: string): DemandBoard {
    const opened = openedBy(threadId), origin = lines.registry()?.lineOfThread(threadId)?.origin;
    const who = opened && opened.kind !== "link" && (origin === undefined || origin === "person" || origin === "room") ? null : demandAsker(botId, threadId, generation);
    return who && demands ? demands.demandBoard(who) : NO_BOARD;
  }
  /** Where its answer goes, with what this bot's link there lets out. */
  function wayOf(botId: string, threadId: string, line: string): ReplyRoute {
    const way = replies.replyRoute(line);
    return way.channel === WEB_ROUTE.channel || deps.messengers?.files(botId, threadId) !== false ? way : { ...way, supports: { ...way.supports, attachment: false } };
  }

  /** Work handed on, an event's subject and a stranger's call have a session, not a front. */
  function boardFor(botId: string, threadId: string, generation: string, { threads: skip, rows }: DemandBoard): string {
    const beside = { skip, max: Math.min(BOARD_LINES, DEMANDS_ROWS - rows) };
    if (openedBy(threadId)?.kind === "link") return connected(threadId) ? board.boardFor(botId, askerOf({ botId, threadId, generation }), beside) : "";
    if (openedBy(threadId) || deps.outside(threadId)) return "";
    const origin = lines.registry()?.lineOfThread(threadId)?.origin;
    const front = store.groupByThread(threadId) ? true : (origin === undefined || origin === "person" || origin === "room") && audienceMember(deps.audienceOf(threadId)) !== null;
    const who = front ? askerOf({ botId, threadId, generation }) : {};
    return who.person === undefined ? "" : board.boardFor(botId, who, beside);
  }

  function now(botId: string, threadId: string, generation: string): PromptPart {
    try {
      const open = demandsFor(botId, threadId, generation), line = deps.outside(threadId) ? null : lineOf(botId, threadId);
      return { ...PART, text: open.text + boardFor(botId, threadId, generation, open) + (line === null ? "" : routeNote(wayOf(botId, threadId, line))) };
    } catch (error) {
      console.error(`work lines: a turn starts without what is under way (${error instanceof Error ? error.name : "error"})`);
      return { ...PART, text: "" };
    }
  }

  const internal = createInternalLinesRoutes({
    on, readable: () => lines.registry() !== null, askerOf, linesOf: places.linesOf, sessionsOf, stateOf, shows: access.shows, allows: access.allows, reachLine: access.reachLine,
    heldNow, nameOf, act, personName: (key) => deps.personName(key) ?? "", notes, page, readAcross: deps.readAcross, inherit: deps.inherit,
  });

  return {
    web, connected, lineOf, access, counted,
    routes: replies,
    /** The host of the demands asks who may read a line, so it comes after this one. */
    withDemands(one: FrontDemands): void { demands = one; },
    /** A demand `person` opens for themselves with this bot, as they would at the screen; false where it cannot be.
     *  `heard`: the conversation that holds another's words the title is taken from. */
    openDemand: (person: string, botId: string, title: string, heard?: string): boolean => demands?.runDemand({ person }, { do: "create", title, bot: botId }, heard).ok === true,
    /** For what else a turn keeps open (come-backs.ts); null where no demands are for it. */
    demandTurn({ botId, threadId, generation }: { botId: string; threadId: string; generation: string }): ComeBackTurn | null {
      const who = demandAsker(botId, threadId, generation);
      return who && demands ? { who, runDemand: demands.runDemand } : null;
    },
    /** Whether a call of the tool changes a demand of another line. */
    demandElsewhere({ botId, threadId, generation }: { botId: string; threadId: string; generation: string }, { action, id, to }: Record<string, unknown>): boolean {
      const who = action === "list" || action === "read" ? null : demandAsker(botId, threadId, generation);
      return who !== null && demands !== undefined && [id, action === "link" ? to : undefined].some((one) => typeof one === "string" && demands!.crosses(who, one.trim()));
    },
    /** What a turn's prompt says of this: how work is left open, and then, in the volatile half, what is; none of it while off. */
    parts(botId: string, threadId: string, generation: string): PromptPart[] { return on() ? [KEEPS_OPEN, now(botId, threadId, generation)] : []; },
    /** The words of whoever this conversation is with went into it. */
    personAsked(botId: string, threadId: string, message: Pick<Message, "at"> & Partial<Pick<Message, "sendId" | "relayed">>): void {
      store.setTaskAskedAt(botId, threadId, message.at);
      if (message.relayed) return;
      const by = cameByMessenger(message) ? deps.messengers?.cameBy(message.sendId!) ?? null : WEB_ROUTE.channel, line = by === null ? null : lineOf(botId, threadId);
      if (line !== null) replies.arrivedBy(line, by!);
    },
    /** Ends a session of work for the server itself, or for a person who may do it by another way than its line. */
    async endSession(botId: string, threadId: string, person: string | null): Promise<void> {
      if (actions.threadBusy(botId, threadId)) await actions.stopThread(botId, threadId, person === null ? undefined : { name: deps.personName(person) ?? "", id: person });
      dropQueuedMessages(threadId);
      actions.endSession(threadId, person);
    },
    internal: (turn: LinesTurn): RouteHandler => async (request) => {
      const done = await internal(turn)(request);
      return done !== PASS || !demands ? done : await demands.internal({ who: demandAsker(turn.botId, turn.threadId, turn.generation), thread: turn.threadId, active: turn.active, readBody: turn.readBody })(request);
    },
  };
}

export type LineFront = ReturnType<typeof createLineFront>;
