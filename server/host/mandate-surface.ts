// What gives and shows the mandate, over this server's records (2026-12-14-28): the person's routes and the confirm card
// of a widening asked by conversation.
import { webhookVisible, routineVisible, type VisibleSet } from "../bot-visibility.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createAutomationActivityRoutes } from "../routes/automation-activity.ts";
import { createAutomationMandateRoutes } from "../routes/automation-mandate.ts";
import { conversationLanguage } from "../server-lines.ts";
import type { Store } from "../store.ts";
import { type AutomationAuthority, editorOf } from "./automation-authority.ts";
import { followUpOf } from "./automation-followup.ts";
import type { AutomationLog } from "./automation-log.ts";
import type { MandateHost } from "./mandate.ts";
import { createMandateChoice } from "./mandate-choice.ts";
import { createMandateTool } from "./mandate-tool.ts";
import { createTake, type TakeDeps } from "./take.ts";
import { createAutomationTakeRoutes } from "../routes/automation-take.ts";

export interface MandateSurfaceDeps {
  mandates: MandateHost;
  log: Pick<AutomationLog, "events">;
  authority: Pick<AutomationAuthority, "item" | "subjectOf" | "mustTake">;
  /** The manager's own update of one of the three, as its screen route does it. */
  change: TakeDeps["change"];
  turns: { ownLineOf(threadId: string, generation: string): string | null; askersOf(threadId: string, generation: string): readonly string[] };
  store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage" | "groupByThread">;
  privateTo(threadId: string): string | null;
  nameOf(key: string): string | null | undefined;
  visible(auth: RequestAuth): VisibleSet;
  routines(): readonly Parameters<typeof routineVisible>[0][];
  webhooks(): readonly Parameters<typeof webhookVisible>[0][];
  apps(id: string): { botId: string } | null;
  channels: Pick<EventChannels, "get">;
  channelSeen(auth: RequestAuth, channel: NonNullable<ReturnType<EventChannels["get"]>>): boolean;
  readOutside?: (threadId: string) => boolean;
}

export function createMandateSurface(deps: MandateSurfaceDeps) {
  const personOf = (auth: RequestAuth) => editorOf(auth)?.person;
  const byId = <T extends object>(list: readonly T[], id: string) => list.find((one) => (one as { id?: string }).id === id);

  /** Whether this person's Automations list shows it. */
  function sees(auth: RequestAuth, id: string): boolean {
    const channel = deps.channels.get(id);
    if (channel) return deps.channelSeen(auth, channel);
    const seen = deps.visible(auth);
    const routine = byId(deps.routines(), id);
    if (routine) return routineVisible(routine, seen) && seen.followedUp(routine);
    const webhook = byId(deps.webhooks(), id);
    if (webhook) return webhookVisible(webhook, seen) && seen.followedUp(webhook);
    const app = deps.apps(id);
    return Boolean(app && seen.bot(app.botId) && seen.followedUp(app as never));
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
  });
  /** What a turn's trigger_info says of one automation's unattended work; `follows` answers whom to tell (team-routines.ts). */
  function followUp(id: string, follows: (item: Parameters<VisibleSet["followedUp"]>[0]) => string | null) {
    const item = byId(deps.routines(), id) ?? byId(deps.webhooks(), id) ?? deps.apps(id);
    const person = item && follows(item as Parameters<VisibleSet["followedUp"]>[0]);
    return person ? followUpOf(id, person, { events: deps.log.events(), pendings: deps.mandates.pendings() }) : null;
  }

  return {
    followUp,
    sees,
    take,
    choice: createMandateChoice({ tool, item, get: (id) => deps.mandates.get(id), unattended: (turn) => deps.mandates.unattended(turn) !== null }),
    routes: [
      createAutomationMandateRoutes({ item, sees, personOf, nameOf: (key) => deps.nameOf(key) ?? null, mandates: deps.mandates }),
      createAutomationActivityRoutes({ item, sees, personOf, events: deps.log.events, mandates: deps.mandates }),
      createAutomationTakeRoutes({ take }),
    ],
    tool,
  };
}
