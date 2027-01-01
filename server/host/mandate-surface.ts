// What gives and shows the mandate, over this server's records (2026-12-14-28): the person's routes and the confirm card
// of a widening asked by conversation.
import { webhookVisible, routineRunVisible, routineVisible, type VisibleSet } from "../bot-visibility.ts";
import type { RoutineRun } from "../routines.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAutomationActivityRoutes } from "../routes/automation-activity.ts";
import { createAutomationMandateRoutes, type AutomationMandateRouteDeps } from "../routes/automation-mandate.ts";
import { conversationLanguage } from "../server-lines.ts";
import type { Store } from "../store.ts";
import { type AutomationAuthority, editorOf } from "./automation-authority.ts";
import { followUpCounts, followUpOf, ownResults } from "./automation-followup.ts";
import type { AutomationLog } from "./automation-log.ts";
import type { MandateHost } from "./mandate.ts";
import { createMandateChoice } from "./mandate-choice.ts";
import { createMandateTool } from "./mandate-tool.ts";
import { createPendingTool, type PendingTurn } from "./pending-tool.ts";
import { createTake, type TakeDeps } from "./take.ts";
import { createAutomationConfirmRoutes } from "../routes/automation-confirm.ts";
import { createAutomationTakeRoutes } from "../routes/automation-take.ts";

export interface MandateSurfaceDeps {
  mandates: MandateHost;
  sourceTools: AutomationMandateRouteDeps["sourceTools"];
  log: Pick<AutomationLog, "events">;
  authority: Pick<AutomationAuthority, "item" | "subjectOf" | "mustTake">;
  /** The manager's own update of one of the three, as its screen route does it. */
  change: TakeDeps["change"];
  turns: { ownLineOf(threadId: string, generation: string): string | null; askersOf(threadId: string, generation: string): readonly string[] };
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage" | "groupByThread">;
  privateTo(threadId: string): string | null;
  nameOf(key: string): string | null | undefined;
  botName?(botId: string): string | undefined;
  visible(auth: RequestAuth): VisibleSet;
  routines(): readonly Parameters<typeof routineVisible>[0][];
  webhooks(): readonly Parameters<typeof webhookVisible>[0][];
  apps(id: string): { botId: string } | null;
  runs(): readonly RoutineRun[];
  channels: Pick<EventChannels, "get" | "confirm">;
  channelSeen(auth: RequestAuth, channel: NonNullable<ReturnType<EventChannels["get"]>>): boolean;
  readOutside?: (threadId: string) => boolean;
}

/** How many results the Automations screen gets of an automation whose runs its lists do not show: a page of the view,
 * no limit on use. */
const SCREEN_RESULTS = 20, SCREEN_ANSWER_CHARS = 2_000;

export function createMandateSurface(deps: MandateSurfaceDeps) {
  const personOf = (auth: RequestAuth) => editorOf(auth)?.person;
  const byId = <T extends object>(list: readonly T[], id: string) => list.find((one) => (one as { id?: string }).id === id);

  /** Whether this person's Automations list shows it. */
  function sees(auth: RequestAuth, id: string): boolean {
    const channel = deps.channels.get(id);
    if (channel) return deps.channelSeen(auth, channel);
    const seen = deps.visible(auth);
    const routine = byId(deps.routines(), id);
    if (routine) return routineVisible(routine, seen);
    const webhook = byId(deps.webhooks(), id);
    if (webhook) return webhookVisible(webhook, seen);
    const app = deps.apps(id);
    return Boolean(app && seen.bot(app.botId) && seen.automationShown(app as never));
  }

  /** Security: what the work of a channel trigger waits for is answered by who answers for it, who is in none of the
   * lists above, while they still see its bot. Of the yes or no alone: it shows them nothing its runs said, and what it
   * may do alone is changed only where the trigger is turned on. */
  function answers(auth: RequestAuth, id: string): boolean {
    if (sees(auth, id)) return true;
    const one = deps.authority.subjectOf(id)?.kind === "messenger-trigger" ? item(id) : undefined;
    return Boolean(one && one.createdBy === personOf(auth) && deps.visible(auth).bot(one.botId));
  }

  /** Whether this person sees it only in summary: the follow-up then tells them how many, and nothing else. */
  function summary(auth: RequestAuth, id: string): boolean {
    const one = byId(deps.routines(), id) ?? byId(deps.webhooks(), id) ?? deps.apps(id);
    return Boolean(one && deps.visible(auth).automationLevel(one as never) === "summary");
  }

  /** The results of their own automation that this person's lists do not show. */
  function results(auth: RequestAuth, id: string) {
    const person = personOf(auth), seen = deps.visible(auth);
    return person ? ownResults(id, person, deps.runs(), (run) => routineRunVisible(run, seen), SCREEN_RESULTS, SCREEN_ANSWER_CHARS) : [];
  }

  /** The same list, where a summary is enough. */
  function listed(auth: RequestAuth, id: string): boolean {
    const seen = deps.visible(auth);
    const one = byId(deps.routines(), id) ?? byId(deps.webhooks(), id) ?? deps.apps(id);
    return Boolean(one && seen.automationShown(one as never));
  }

  const item = (id: string) => deps.authority.item(id);
  const take = createTake({
    authority: deps.authority, seen: listed, change: deps.change, unattended: (turn) => deps.mandates.unattended(turn) !== null, ownLineOf: deps.turns.ownLineOf, askersOf: deps.turns.askersOf,
    privateTo: deps.privateTo, inRoom: (threadId) => Boolean(deps.store.groupByThread(threadId)), nameOf: deps.nameOf, language: conversationLanguage, personOf, store: deps.store,
  });
  const tool = createMandateTool({
    mandates: deps.mandates, item, ownLineOf: deps.turns.ownLineOf, askersOf: deps.turns.askersOf, privateTo: deps.privateTo,
    inRoom: (threadId) => Boolean(deps.store.groupByThread(threadId)), readOutside: deps.readOutside, language: conversationLanguage, personOf, store: deps.store,
    nameOf: (botId) => deps.botName?.(botId),
  });
  const pending = createPendingTool({
    mandates: deps.mandates, item, sees, unattended: (turn) => deps.mandates.unattended(turn) !== null, ownLineOf: deps.turns.ownLineOf, askersOf: deps.turns.askersOf,
    privateTo: deps.privateTo, inRoom: (threadId) => Boolean(deps.store.groupByThread(threadId)), readOutside: deps.readOutside, language: conversationLanguage, personOf, store: deps.store,
  });
  /** What a bot's trigger request or a person's card answer is about besides the automation itself. */
  const asked = {
    fromTool: (request: Parameters<typeof take.fromTool>[0], turn: PendingTurn) => take.fromTool(request, turn) ?? pending.fromTool(request, turn),
    answer: (args: Parameters<typeof take.answer>[0]) => pending.answer(args) ?? take.answer(args),
  };
  /** What a turn's trigger_info says of one automation's unattended work; `follows` answers whom to tell (team-routines.ts). */
  function followUp(id: string, follows: (item: Parameters<VisibleSet["automationLevel"]>[0]) => { person: string; summary: boolean; sees(run: RoutineRun): boolean } | null, turn?: PendingTurn) {
    const item = byId(deps.routines(), id) ?? byId(deps.webhooks(), id) ?? deps.apps(id);
    const to = item && follows(item as Parameters<VisibleSet["automationLevel"]>[0]);
    if (!to) return null;
    const records = { events: deps.log.events(), pendings: deps.mandates.pendings() };
    if (!to.summary) return followUpOf(id, to.person, { ...records, runs: deps.runs(), seen: to.sees, answerable: Boolean(turn) && pending.answering(turn!, id) === to.person });
    const counts = followUpCounts(id, records);
    return counts.waiting || counts.refused ? counts : null;
  }

  return {
    followUp,
    sees,
    asked,
    choice: createMandateChoice({ tool, item, get: (id) => deps.mandates.get(id), unattended: (turn) => deps.mandates.unattended(turn) !== null }),
    routes: [
      createAutomationMandateRoutes({ item, sees, summary, personOf, nameOf: (key) => deps.nameOf(key) ?? null, mandates: deps.mandates, sourceTools: deps.sourceTools }),
      createAutomationActivityRoutes({ item, sees, answers, summary, results, personOf, events: deps.log.events, mandates: deps.mandates }),
      createAutomationTakeRoutes({ take }),
      createAutomationConfirmRoutes({ item, sees, personOf, confirm(id, seen, person) {
        const kind = deps.authority.subjectOf(id)?.kind;
        if (kind === "channel") return deps.channels.confirm(id, seen, person);
        if (kind === "routine" || kind === "webhook" || kind === "app") return deps.change(kind, id, {}, { person, confirms: seen });
        throw Object.assign(new Error("no such automation"), { status: 404 });
      } }),
    ],
    tool,
  };
}
