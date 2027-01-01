// The tool `studio` (2026-12-27-91) over this server's own parts: the Studio's executor and reading, who reads each
// conversation, where each turn came from, and what a turn nobody began is refused with.
import { createHash } from "node:crypto";
import { join } from "node:path";

import { botOwner } from "../../shared/bot-owner.ts";
import { appendDecision } from "../decision-log.ts";
import type { BotOperators } from "../identity/bot-operators.ts";
import type { Org } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createInternalStudioRoutes } from "../routes/internal-studio.ts";
import type { RouteHandler } from "../routes/pass.ts";
import type { Store } from "../store.ts";
import { cardMarks, watchCards } from "../studio/card-marks.ts";
import { createAskList, groupAsk, releaseAsk } from "../studio/asks.ts";
import { createStudioRequests, type StudioTurn } from "../studio/requests.ts";
import { createUndoneCards } from "../studio/undone-cards.ts";
import { createThreadReaders } from "../studio/thread-readers.ts";
import { unitLine } from "../unit-grants.ts";
import type { UserError } from "../user-errors.ts";
import type { AgentDenials, DeniedTurn } from "./agent-denials.ts";
import { askerOf } from "./event-channel-view.ts";
import type { StudioHost } from "./studio-host.ts";
import type { createTurnActors } from "./turn-actor.ts";

export interface StudioToolHostDeps {
  dataDir: string;
  studio: StudioHost["tool"];
  store: Pick<Store, "bot" | "botByThread" | "groupByThread" | "messagesFor" | "appendMessage" | "patchMessage" | "onChange">;
  identity: { org: Pick<Org, "read">; people: Pick<PeopleDirectory, "everyone" | "isActive">; botOperators: Pick<BotOperators, "list"> };
  turns: Pick<ReturnType<typeof createTurnActors>, "beganBy" | "turnActorOf">;
  /** Whether the conversation holds content from outside (host/turn-taint.ts). */
  readOutside(threadId: string): boolean;
  denials: Pick<AgentDenials, "deny">;
  language(person: string): string | undefined;
  /** Why the card's own answer would refuse a yes of this request's person, or null (server/index.ts). */
  cardRefusal(auth: RequestAuth, threadId: string, requestId: string): string | null;
}

/** What the internal block of one call hands in. */
export interface StudioCall {
  capability: DeniedTurn & { generation: string };
  /** Throws once the turn that asks is over. */
  requireActive(): void;
  readBody(): Promise<unknown>;
  closed(): UserError | null;
  /** Whether the conversation is still this bot's. */
  owns(botId: string, threadId: string): boolean;
}

export function createStudioToolHost({ dataDir, studio, store, identity, turns, readOutside, denials, language, cardRefusal }: StudioToolHostDeps) {
  // The cards a turn applies at once, outside the executor.
  const mark = cardMarks({ marks: studio.marks, turns });
  // A card that carries its change (the groups card) is also told when that change is undone elsewhere.
  watchCards((card) => {
    if (card.change && card.undoable) studio.changes.carded(card.change, card);
    mark(card);
  });
  const readersOf = createThreadReaders({
    people: () => identity.people.everyone().filter(({ state }) => state === "active").map(({ key }) => key),
    reads: (person, threadId) => studio.viewer(person)?.visible.thread(threadId) === true,
    botsOf: (threadId) => store.groupByThread(threadId)?.memberIds ?? [store.botByThread(threadId)].flatMap((bot) => (bot ? [bot.id] : [])),
    operators: identity.botOperators.list,
    seesBot: (person, botId) => studio.viewer(person)?.visible.bot(botId) === true,
  });
  const ownerOf = (botId: string): string | null => {
    const bot = store.bot(botId), owner = bot && botOwner(bot);
    return owner && isPersonKey(owner) ? owner : null;
  };
  const requests = createStudioRequests({ ownerOf, history: studio.history, changes: studio.changes, operations: studio.operations, viewer: studio.viewer, read: studio.read, readersOf, unitsAbove: (botId) => unitLine(identity.org.read().units, store.bot(botId)?.unitId), store, carded: createUndoneCards({ changes: studio.changes, store, also: studio.marks.carded }), language });
  const waiting = createAskList({
    file: join(dataDir, "studio-asks.json"), onChange: (listener) => void store.onChange(listener), refusal: cardRefusal,
    pending: (ask) => {
      const card = store.messagesFor(ask.threadId).find(({ card }) => card?.requestId === ask.requestId)?.card;
      return card?.orgRequest ? groupAsk(ask) : card?.mcpRequest ? releaseAsk(ask) : requests.pending(ask);
    },
  });
  studio.asks.serve(waiting.of);

  return {
    undo: requests.undo,
    /** The mark whose notice a screen of theirs may have missed while its stream was ended, while it still stands. */
    missed: (person: string) => studio.marks.missed(person, ({ change, undo }) => Boolean(change && studio.changes.find(change)?.undoneAt)
      || Boolean(undo?.requestId && undo.threadId && store.messagesFor(undo.threadId).find(({ card }) => card?.requestId === undo.requestId)?.card?.undone)),
    /** Null when the card is not of this tool, and only then: the next host is asked. */
    answer: ({ auth, ...args }: { threadId: string; requestId: string; behavior: string; auth: RequestAuth }) => requests.answer({ ...args, person: askerOf(auth) }),
    internal(call: StudioCall): RouteHandler {
      const { botId, threadId, generation, actor } = call.capability;
      const turn = (): StudioTurn => {
        call.requireActive();
        const bot = store.bot(botId)!, person = actor && identity.people.isActive(actor) ? actor : null;
        return {
          botId, threadId, person, owner: ownerOf(botId), origin: call.owns(botId, threadId) ? turns.beganBy(threadId, generation) : "nobody", readOutside: readOutside(threadId),
          ...(store.groupByThread(threadId) ? { from: { botId, name: bot.name, color: bot.color } } : {}),
        };
      };
      return createInternalStudioRoutes({
        requests: {
          look: requests.look,
          // An engine that starts again within a turn may count its calls from the beginning: the same call is the same words too.
          submit: (now, body) => requests.submit(now.callId ? { ...now, callId: createHash("sha256").update(JSON.stringify([generation, now.callId, body])).digest("hex").slice(0, 32) } : now, body),
        },
        turn, readBody: call.readBody, closed: call.closed,
        deny: () => denials.deny(call.capability, "org.manage", "actor-lacks", "POST /api/internal/studio"),
        decided: (_turn, done) => { if ("requestId" in done) appendDecision(dataDir, { threadId, requestId: done.requestId, botId, tool: "studio", summary: done.detail, ...(done.applied ? { decision: "auto-approved" as const, source: "profile" as const } : { decision: "card-shown" as const, source: "no-grant" as const }) }); },
      });
    },
  };
}
