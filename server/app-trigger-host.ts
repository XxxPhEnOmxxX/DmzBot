// Wires app-event automations into the server: the manager, the routes the app and the bot tools use, and the chat
// receipts. No event service is connected, so they are unavailable. index.ts builds it once and hands it what it needs.
import { automationForViewer, summarized, type VisibleSet } from "./bot-visibility.ts";
import { AUTHOR_ONLY, editorOf, type AutomationAuthority, type Editor } from "./host/automation-authority.ts";
import type { FollowUpCounts, FollowUpSummary } from "./host/automation-followup.ts";
import type { ServerResponse } from "node:http";

import { botMayWatchApp, type AppEventCatalog } from "../shared/app-triggers.ts";
import { accountLimit, type ConnectorScopes } from "../shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../shared/wire.ts";
import { appEventCatalog, appLabel } from "./app-event-catalog.ts";
import { noEventService, type AppTriggerBroker } from "./app-trigger-broker.ts";
import { AppTriggerRequestService, type AppTriggerRequestStore } from "./app-trigger-requests.ts";
import { AppTriggerError, AppTriggerManager, type AppTriggerPatch } from "./app-triggers.ts";
import type { AppTrigger } from "../shared/app-triggers.ts";
import type { WebhookTrigger } from "../shared/webhooks.ts";
import type { RosterMember } from "./peer-roster.ts";
import type { RequestAuth } from "./request-auth.ts";
import type { Routine, RoutineManager, RoutineRun } from "./routines.ts";
import { PASS, type RouteContext, type RouteHandler } from "./routes/table.ts";
import { listTriggers, triggerTarget, withFollowUp } from "./trigger-tools.ts";
import { addressFor } from "./webhook-address.ts";
import type { WebhookManager } from "./webhooks.ts";

type Bot = RosterMember & {
  color: string; composio?: boolean;
  connectorTools?: Record<string, ConnectorToolGrant>; connectorScopes?: ConnectorScopes;
};
type Connected = Record<string, { connected: boolean; accounts: Array<{ id: string; alias?: string; status: string }> }>;
import type { KeptChanges } from "./kept-changes.ts";

export interface AppTriggerHostDeps {
  /** Whether the person of this conversation sees it whole (ADR 0027), for the receipts of the bot's changes. */
  whole?: (item: AppTrigger, threadId: string) => boolean;
  kept?: KeptChanges;
  /** Server mode only. */
  authority?: AutomationAuthority;
  file?: string;
  store: AppTriggerRequestStore & { bot(id: string): Bot | null | undefined };
  /** "self-hosted" when the owner saved their own Composio key, which app events do not support. */
  connectionMode: () => "self-hosted" | "unavailable";
  connectedApps: () => Promise<Connected>;
  routines: () => RoutineManager;
  webhooks: WebhookManager;
  /** Where webhook addresses start: this computer's receiver, or the workspace's public address. */
  webhookBase: () => string;
  canChooseEventThread?: (botId: string, threadId: string) => boolean;
  botState: (botId: string) => "ready" | "busy" | "missing";
  timeZone: () => string;
  visible: (auth: RequestAuth) => VisibleSet;
  emit: (frame: Record<string, unknown>) => void;
  audit: (row: { threadId: string; requestId: string; botId: string; botName: string; tool: string; summary: string }) => void;
  broker?: AppTriggerBroker;
}

export interface InternalTriggerContext {
  from: Bot;
  threadId: string;
  ownsThread: (botId: string, threadId: string) => boolean;
  /** A run a webhook or app event started, or work one handed on. */
  outsideDriven: () => boolean;
  canCommit: () => boolean;
  /** Each listed automation with its mandate, where the person of this turn is its responsible. */
  mandated?<T extends { id: string }>(list: readonly T[]): T[];
  /** Whether this turn may know of the routine: on a Team Cloud one that lives in someone's private chat only in theirs. */
  routineShown?: (routine: Routine) => boolean;
  automationKnown: (item: { createdBy?: string; groupId?: string }) => boolean;
  /** What was refused or waits on an automation, for this turn's person; null when it is not theirs to follow. */
  followUp?(id: string): FollowUpSummary | FollowUpCounts | null;
  /** Server mode: which runs this turn may be told of, and each item without what is its author's alone. */
  seen: {
    routine<T extends Routine>(routine: T): T;
    automation<T extends WebhookTrigger | AppTrigger>(item: T): T;
    run(run: RoutineRun): boolean;
  };
  /** Server mode: whoever asked for this turn. */
  by?: Editor;
}

/** Whether events of the person's apps can be watched: no event service is connected. The prompt, the bot's tools and the web follow it. */
export function appEventService(mode: "self-hosted" | "unavailable"): { available: true } | { available: false; reason: "self-hosted" | "unavailable" } {
  return { available: false, reason: mode === "self-hosted" ? "self-hosted" : "unavailable" };
}

function status(error: unknown): number {
  return error instanceof AppTriggerError ? error.status : typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : 400;
}

export function createAppTriggerHost(deps: AppTriggerHostDeps) {
  const broker = deps.broker ?? noEventService;
  const service = () => appEventService(deps.connectionMode());
  const manager = new AppTriggerManager({
    file: deps.file, authority: deps.authority,
    broker,
    service,
    connectedApps: deps.connectedApps,
    botState: deps.botState, canChooseEventThread: deps.canChooseEventThread,
    accountLimit: (botId, app) => accountLimit(deps.store.bot(botId)?.connectorScopes, app),
    runs: {
      enqueue: (input) => deps.routines().enqueueWebhook(input),
      merge: (triggerId, eventId, sameConversation, merge, resultsThreadId, data) => deps.routines().mergeIntoQueuedRun(triggerId, eventId, sameConversation, merge, resultsThreadId, data),
      receipt: (triggerId, eventId) => deps.routines().webhookRunReceipt(triggerId, eventId),
      pending: (triggerId) => deps.routines().activeWebhookRunCount(triggerId),
      cancelQueued: (triggerId, message) => deps.routines().cancelQueuedWebhook(triggerId, message),
    },
    emit: deps.emit,
  });
  const requests = new AppTriggerRequestService({ store: deps.store, triggers: manager, botName: (botId) => deps.store.bot(botId)?.name ?? "the bot", whole: deps.whole, kept: deps.kept });

  const unavailableText = (reason: "self-hosted" | "unavailable" | "off") => reason === "self-hosted"
    ? "App events need DmzBot's connected apps. This server uses its own Composio key, so a bot cannot watch apps here yet: use a schedule that checks the app, a webhook or a channel."
    : "Connected apps are not set up here, so a bot cannot watch apps yet: use a schedule that checks the app, a webhook or a channel.";

  async function catalog(bot: Bot, app?: string, search?: string): Promise<AppEventCatalog> {
    const current = service();
    if (!current.available) return { apps: [], notConnected: [], unavailable: unavailableText(current.reason) };
    const connected = await deps.connectedApps();
    const result = await appEventCatalog({ broker, connected, bot, app, search });
    const wanted = app?.trim().toLowerCase();
    if (wanted && !result.apps.length && connected[wanted]?.connected) {
      if (!botMayWatchApp(bot, wanted)) return { ...result, unavailable: `${bot.name} has not been given access to ${appLabel(wanted)}. Ask the person to allow it under the bot's Access settings.` };
      if (accountLimit(bot.connectorScopes, wanted)) return { ...result, unavailable: `None of the ${appLabel(wanted)} accounts ${bot.name} may use is connected and working. Ask the person to reconnect one, or to allow another under the bot's Access settings.` };
    }
    return result;
  }

  /** The person's side: /api/app-triggers. Reads follow what this viewer may see; changes need the owner. */
  const routes: RouteHandler = async ({ req, res, url, path, method, auth, json, readBody }: RouteContext) => {
    if (!path.startsWith("/api/app-triggers")) return PASS;
    try {
      if (path === "/api/app-triggers" && method === "GET") {
        return json(res, 200, snapshotFor(auth));
      }
      if (path === "/api/app-triggers/events" && method === "GET") {
        const bot = deps.store.bot(url.searchParams.get("botId") ?? "");
        if (!bot || !deps.visible(auth).bot(bot.id)) return json(res, 404, { error: "no such bot" });
        return json(res, 200, await catalog(bot));
      }
      if (path === "/api/app-triggers/sync" && method === "POST") {
        await manager.reconcile();
        return json(res, 200, snapshotFor(auth));
      }
      if (path === "/api/app-triggers" && method === "POST") {
        const body = (await readBody(req)) as Record<string, unknown>;
        const bot = deps.store.bot(typeof body.botId === "string" ? body.botId : "");
        if (!bot || !deps.visible(auth).bot(bot.id)) return json(res, 404, { error: "no such bot" });
        deps.authority?.mayWire("app", [bot.id], editorOf(auth));
        const app = typeof body.app === "string" ? body.app.trim().toLowerCase() : "";
        if (!botMayWatchApp(bot, app)) return json(res, 403, { error: `${bot.name} has not been given access to ${appLabel(app)}. Allow it in the bot's Access settings first.` });
        const trigger = await manager.create({
          botId: bot.id, name: String(body.name ?? ""), prompt: String(body.prompt ?? ""), app, event: String(body.event ?? ""),
          ...(typeof body.account === "string" ? { account: body.account } : {}),
          ...(body.filter && typeof body.filter === "object" ? { filter: body.filter as never } : {}),
          ...(body.config && typeof body.config === "object" ? { config: body.config as Record<string, unknown> } : {}),
          ...(body.runOn === "cloud" ? { runOn: "cloud" as const } : {}),
          ...(body.sameConversation === true ? { sameConversation: true } : {}),
        }, editorOf(auth));
        return json(res, 201, { trigger });
      }
      const match = path.match(/^\/api\/app-triggers\/([\w-]+)(?:\/(test))?$/);
      if (!match) return PASS;
      const id = match[1]!;
      // Someone else's does not exist for who does not manage bots.
      const known = manager.get(id), seen = deps.visible(auth);
      if (known && !(seen.bot(known.botId) && seen.automationShown(known))) return json(res, 404, { error: "no such automation" });
      if (match[2] === "test" && method === "POST") {
        const result = await manager.runNow(id, editorOf(auth));
        return result ? json(res, 202, result) : json(res, 404, { error: "no such automation" });
      }
      if (!match[2] && method === "PATCH") {
        const body = (await readBody(req)) as Record<string, unknown>;
        const patch: AppTriggerPatch = {
          ...(typeof body.preferredThreadId === "string" || body.preferredThreadId === null ? { preferredThreadId: body.preferredThreadId } : {}),
          ...(typeof body.name === "string" ? { name: body.name } : {}),
          ...(typeof body.prompt === "string" ? { prompt: body.prompt } : {}),
          ...(body.runOn === "computer" || body.runOn === "cloud" ? { runOn: body.runOn } : {}),
          ...(body.filter === null || (body.filter && typeof body.filter === "object") ? { filter: body.filter as never } : {}),
          ...(body.config && typeof body.config === "object" ? { config: body.config as Record<string, unknown> } : {}),
          ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
          ...(typeof body.sameConversation === "boolean" ? { sameConversation: body.sameConversation } : {}),
        };
        const editor = editorOf(auth), by = editor && known && summarized(known, seen) ? { ...editor, summaryOnly: true as const } : editor;
        const trigger = await manager.update(id, patch, {}, by);
        return trigger ? json(res, 200, { trigger: automationForViewer(trigger, seen) }) : json(res, 404, { error: "no such automation" });
      }
      if (!match[2] && method === "DELETE") {
        return await manager.remove(id) ? json(res, 200, { ok: true }) : json(res, 404, { error: "no such automation" });
      }
      return PASS;
    } catch (error) {
      return json(res, status(error), { error: error instanceof Error ? error.message : String(error) });
    }
  };

  const snapshotFor = (auth: RequestAuth) => {
    const seen = deps.visible(auth), snapshot = manager.snapshot();
    const shown = snapshot.triggers.filter((trigger) => seen.bot(trigger.botId) && seen.automationShown(trigger));
    // What came in and why it failed are its author's alone.
    const own = new Set(shown.filter((trigger) => !seen.anothersRoutine(trigger)).map((trigger) => trigger.id));
    return { ...snapshot, triggers: shown.map((trigger) => automationForViewer(trigger, seen)), attempts: snapshot.attempts.filter((attempt) => own.has(attempt.triggerId)) };
  };

  /** The bot's side: trigger_info list and events, for the bot whose turn holds the capability. */
  const internalRoutes = (context: InternalTriggerContext): RouteHandler => async ({ res, url, path, method, json }: RouteContext) => {
    if (method !== "GET" || (path !== "/api/internal/triggers" && path !== "/api/internal/trigger-events")) return PASS;
    if (!context.ownsThread(context.from.id, context.threadId)) return json(res, 403, { error: "source conversation does not belong to sender" });
    if (path === "/api/internal/trigger-events") {
      try {
        return json(res, 200, await catalog(context.from, url.searchParams.get("app") ?? undefined, url.searchParams.get("search") ?? undefined));
      } catch (error) {
        return json(res, 200, { error: `The events could not be listed: ${error instanceof Error ? error.message : String(error)}` });
      }
    }
    const target = triggerTarget(context.from, url.searchParams.get("forBotId") ?? undefined, (id) => deps.store.bot(id));
    if ("error" in target) return json(res, target.status, { error: target.error });
    const ownerId = target.forBot?.botId ?? context.from.id;
    const listing = withFollowUp(listTriggers({
      botId: ownerId, triggerId: url.searchParams.get("triggerId") ?? undefined, routines: deps.routines().listRoutines().filter((routine) => context.routineShown?.(routine) ?? true).map((routine) => context.seen.routine(routine)),
      webhooks: deps.webhooks.list().filter(context.automationKnown).map((webhook) => context.seen.automation(webhook)), appTriggers: manager.list().filter(context.automationKnown).map((trigger) => context.seen.automation(trigger)),
      runs: deps.routines().listRuns().filter((run) => context.seen.run(run)), timeZone: deps.timeZone(), now: Date.now(),
    }), context.followUp);
    if (context.mandated) {
      if (listing.triggers) listing.triggers = context.mandated(listing.triggers);
      if (listing.trigger) listing.trigger = context.mandated([listing.trigger])[0];
    }
    const shown = listing.trigger;
    if (url.searchParams.get("includeAddress") !== "1" || !shown) return json(res, 200, listing);
    if (shown.kind !== "webhook") return json(res, 200, { ...listing, trigger: { ...shown, addressRefused: "Only an automation another app sends to (a webhook) has an address." } });
    const owner = deps.store.bot(ownerId);
    // Nor is the address of one this turn's person only sees in summary.
    const hook = deps.webhooks.list().find((one) => one.id === shown.id);
    if (hook && "contentHidden" in context.seen.automation(hook)) return json(res, 200, { ...listing, trigger: { ...shown, addressRefused: AUTHOR_ONLY } });
    const address = owner ? addressFor({ from: context.from, owner, outsideDriven: context.outsideDriven(), by: context.by }, deps.webhooks, shown.id, deps.webhookBase()) : {};
    return json(res, 200, { ...listing, trigger: { ...shown, ...address } });
  };

  /** trigger create (when=app_event) and every change to one: applies at once and leaves the receipt card. */
  async function submit(res: ServerResponse, json: RouteContext["json"], input: InternalTriggerContext & {
    operation: { action: string; trigger?: unknown; triggerId?: string; changes?: unknown };
    forBot?: { botId: string; name: string };
    sender?: { botId: string; name: string; color: string };
  }): Promise<void> {
    const owner = deps.store.bot(input.forBot?.botId ?? input.from.id);
    const current = service();
    if (input.operation.action === "create" && !current.available) return json(res, 409, { error: unavailableText(current.reason) });
    const app = input.operation.action === "create" && input.operation.trigger && typeof input.operation.trigger === "object"
      ? String((input.operation.trigger as { app?: unknown }).app ?? "").toLowerCase() : "";
    if (owner && app && !botMayWatchApp(owner, app)) {
      return json(res, 403, { error: `${owner.name} has not been given access to ${appLabel(app)}. Ask the person to allow it under the bot's Access settings; do not retry until they have.` });
    }
    try {
      const applied = await requests.submit({ botId: input.from.id, threadId: input.threadId, operation: { ...input.operation, forBot: input.forBot }, from: input.sender, canCommit: input.canCommit, by: input.by });
      deps.audit({ threadId: input.threadId, requestId: applied.requestId, botId: input.from.id, botName: input.from.name,
        tool: applied.action === "create" ? "create_trigger" : "manage_trigger", summary: applied.summary });
      return json(res, 201, applied);
    } catch (error) {
      return json(res, status(error), { error: error instanceof Error ? error.message : String(error) });
    }
  }

  const runRefusal = (run: { webhookId?: string; eventSource?: string }) => (run.eventSource === "app" && run.webhookId ? manager.runRefusal(run.webhookId) : null);
  return {
    manager,
    routes,
    internalRoutes,
    submit,
    undo: (args: { botId: string; threadId: string; requestId: string; by?: Editor }) => requests.undo(args),
    isApp: (id: string) => manager.get(id) !== null,
    /** For the run scheduler, right before a queued run starts: why this app-event run may not. */
    runRefusal,
    /** The same check right before the run's turn is sent, since its setup awaits and the bot can lose the account meanwhile. */
    turnRefusal: (threadId: string, runId: string | undefined) => {
      const run = runId ? deps.routines().runForThread(threadId) : null;
      return run && run.id === runId ? runRefusal(run) : null;
    },
    start: () => manager.start(),
    stop: () => manager.stop(),
    /** Access to the service changed (the desktop handed its token over, or a Cloud registered). */
    wake: () => manager.wake(),
  };
}
