import type { ServerResponse } from "node:http";

import { ROOM_VIEW_ONLY } from "../../shared/app.ts";
import { isPersistentQuestionCard } from "../../shared/ask-question.ts";
import type { WidgetAction } from "../../shared/widget.ts";
import { parseFollowUp } from "../../shared/follow-up.ts";
import { APP_MENTIONS_MAX, parseAppMentions } from "../../shared/app-mentions.ts";
import { personWait } from "../../shared/person-wait.ts";
import type { ResolvedSender } from "../../shared/wire.ts";
import { admit } from "../admission.ts";
import { dismissQuestionCard } from "../card-dismissal.ts";
import { AppMessageRate, appContextBlock, prepareAppMessage } from "../chat-apps.ts";
import { prepareWidgetPress, reopenCancelledPress } from "../chat-widgets.ts";
import type { ModelSelection, RequestOutcome, SteerOutcome } from "../contracts.ts";
import { parseDataContext, type DataContext } from "../data-context.ts";
import { OPEN_PAGE_BAD, openPageBlock } from "../open-page.ts";
import { BROWSER_PAGE_BAD, browserPageBlock } from "../browser-page.ts";
import { carriesFileComment, preparePointed } from "../pointed.ts";
import type { Handoffs } from "../delta-context.ts";
import type { OneOnOneGoals } from "../host/one-on-one-goals.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import { spokenLineFields } from "../live-call-record.ts";
import { messageTextRefusal } from "../message-text.ts";
import { stopReachesLiveTurn } from "../person-stops.ts";
import type { ReplyTarget } from "../replies.ts";
import type { McpCardAnswer } from "../host/mcp-requests.ts";
import type { EventChannelCards } from "../host/event-channel-cards.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { RoutineManager } from "../routines.ts";
import { acceptedSendMatch, parseSendId } from "../send-idempotency.ts";
import type { DirectApp, DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import type { StudioFocusHost } from "../host/studio-focus-host.ts";
import { personKey } from "../person-key.ts";
import {
  cancelSteeredMessage, holdSteeredQueue, queuedPointed, queuedPrompt, queuedSteeredMessage, queuedSteerSender, restoreHeldSteeredQueue, settleHeldSteeredQueue,
} from "../steer-queue.ts";
import { routeRunOwners, type Actor, type RouteRunOwners } from "../host/run-owner.ts";
import type { BotRecord, GroupRecord, Message, Store } from "../store.ts";
import { extractSteerImages } from "../turn-images.ts";
import { followupFacts, helperFollowup, helperFollowupBody, mayFollowUp } from "../helper-followup.ts";
import type { UsageTrigger } from "../usage-ledger.ts";
import { forgetSendingSession, noteSendingSession } from "../sending-sessions.ts";
import { noteTypedSend } from "../typed-sends.ts";
import { engineSessionOutdated, startFresh } from "../fresh-start.ts";
import { parseMentionPicks } from "../../shared/room-mentions.ts";
import { pinnedClientThreadGuard } from "./pinned-client-thread.ts";
import { missingInstanceRefusal, refusalBody, refusalText, userError, userErrorFields, userErrorThrown } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";
import type { ReviewReport } from "../skill-review.ts";
import { refineFocus } from "../review-signals.ts";
import { objectBody } from "../harness/http.ts";

type RunningInstance = ReturnType<ProviderRegistry["get"]>;

type SkillResolution =
  | { claimed: false }
  | { claimed: true; status: number; error: string }
  | { claimed: true; outcome: "allowed-once" | "rejected"; alreadySettled?: true; settlementPending?: true; message?: string };

type CardAnswer = { botId: string; botName?: string; threadId: string; requestId: string; behavior: string };

type Behavior = "allow" | "deny" | "answer";

/** What an MCP card asks of whoever answers it (host/mcp-requests.ts). */
const mcpCardAnswerer = (auth: RequestAuth) => ({
  manages: may(auth, "connectors.manage"), network: may(auth, "agents.network"),
  ...(auth.kind === "session" && !auth.session.token ? { browser: true, person: auth.session.userId } : {}),
});

export interface BotMessageRouteDeps {
  store: Pick<Store,
    | "activeLeaf" | "activePath" | "appendMessage" | "bot" | "botByThread" | "bots" | "groupByThread" | "messagesFor"
    | "patchMessage" | "patchTask" | "projectBotForTask" | "setActiveLeaf" | "taskByThread" | "tasks">;
  registry: Pick<ProviderRegistry, "get">;
  /** A person's own words went into the conversation (host/line-front.ts). */
  personAsked(botId: string, threadId: string, message: Message): void;
  /** On a Team Cloud shared bot chat: true when a line @-tags teammates without tagging the bot, so the line is posted without waking the bot. */
  skipBotForPersonMention?(bot: BotRecord, threadId: string, text: string, mentions?: readonly string[]): boolean;
  routines(): RoutineManager | null;
  reviewSkillsNow?(botId: string, threadId: string, focus?: string, later?: (report: ReviewReport) => void): Promise<ReviewReport> | null;
  reviewSkillsLine?(botId: string, threadId: string, state: "started" | "nothing" | "queued" | "failed"): void;
  handoffs: Pick<Handoffs, "current" | "steered">;
  /** The turn running in a thread now, as its runtime events name it. */
  liveTurn(threadId: string): string | undefined;
  directTurnDispatchClaims: { get(threadId: string): { threadId: string } | undefined };
  groupSpeakers: ReadonlyMap<string, { botId: string }>;
  DirectSendRefused: abstract new (...args: never[]) => { readonly status: number; readonly body: Record<string, unknown> };
  acceptDirectSend(input: DirectSendInput): Promise<DirectSendReceipt>;
  directSendRefusal(botId: string, threadId: string): { status: number; body: Record<string, unknown> } | null;
  startTurn(botId: string, text: string, opts?: {
    threadId?: string; replyTo?: Message; sendId?: string; sender?: ResolvedSender; trigger?: UsageTrigger;
    dataContext?: DataContext; compactOnly?: boolean; cardContinuation?: boolean; editedMessageId?: string; app?: DirectApp;
  }): Promise<Message>;
  /** Retry on a line a caller sent through the Bot API, run as that call ran (bot-api-host.ts); null for any other line. */
  botApiRetry?(botId: string, threadId: string, source: Message, sendId?: string): Promise<Message | null>;
  usageTriggerFor(auth: RequestAuth): UsageTrigger;
  messageSender(auth: RequestAuth): ResolvedSender | undefined;
  /** What was selected on the Studio's map with a message (host/studio-focus-host.ts). */
  studioFocus?: Pick<StudioFocusHost, "accept" | "lead" | "label">;
  cardAnswerRefusal(auth: RequestAuth, threadId: string, requestId: string, behavior: string): string | null;
  /** Whether the caller may add to the card's bot's command rules; without it "remember" is allow once. */
  mayRememberCommand(auth: RequestAuth, threadId: string, requestId: string): boolean;
  commandRememberRefusal(auth: RequestAuth, threadId: string, requestId: string, behavior: string): string | null;
  requestBehavior(value: unknown): Behavior | null;
  requestedTaskBot(botId: string, rawThreadId: unknown): BotRecord;
  /** Server mode: the sender's own conversation for a message that names none (host/own-conversation.ts). */
  ownConversation(auth: RequestAuth, bot: BotRecord): string | undefined;
  botForThread(botId: string, threadId: string): BotRecord | null;
  threadBusy(botId: string, threadId: string): boolean;
  activeGroupTurnForBot(botId: string, threadId?: string): { group: GroupRecord; threadId: string } | null;
  runningTurnInstance(bot: BotRecord | null | undefined, threadId: string): RunningInstance;
  engineSteersImages(instance: RunningInstance | undefined): boolean;
  resolveReplyTarget(threadId: string, value: unknown): Message | undefined;
  turnSelection(botId: string, threadId: string): ModelSelection | undefined;
  clearUnattended(threadId: string): void;
  drainQueuedSends(): void;
  answeringCardAs(auth: RequestAuth, threadId: string, requestId: string, work: () => Promise<unknown>): Promise<void>;
  resolveAndSendTrust(res: ServerResponse, threadId: string, requestId: string, behavior: Behavior): boolean;
  resolveAndSendTeamSetup(res: ServerResponse, args: { botId: string; threadId: string; requestId: string; behavior: string; auth: RequestAuth }, ownerReview: boolean): Promise<boolean>;
  resolveAndSendMcp(res: ServerResponse, args: McpCardAnswer): Promise<boolean>;
  /** A card about an entry channel; null when it is another kind. */
  answerChannelCard: EventChannelCards["respond"];
  answerOrgCard?(args: { threadId: string; requestId: string; behavior: string; message?: string; auth: RequestAuth }): { status: number; body: Record<string, unknown> } | Promise<{ status: number; body: Record<string, unknown> } | null> | null;
  resolveAndSendRoutine(res: ServerResponse, args: CardAnswer): boolean;
  resolveAndSendProfile(res: ServerResponse, args: CardAnswer): boolean;
  resolveAndSendModel(res: ServerResponse, args: CardAnswer): boolean;
  resolveSkillRequest(args: CardAnswer & { behavior: Behavior; reviewedSha256?: string; decisions?: Record<string, "allow" | "deny">; reviewedSha256ByStage?: Record<string, string> }): SkillResolution;
  sendSkillResolution(res: ServerResponse, result: SkillResolution, threadId: string, requestId: string): boolean;
  answerRequest(
    threadId: string, instanceId: string, requestId: string, behavior: Behavior, message?: string,
    decidedFor?: { id: string; name: string }, always?: boolean, rememberCommand?: boolean,
  ): Promise<RequestOutcome>;
  deliverLateQuestionAnswer(auth: RequestAuth, threadId: string, requestId: string, answer: string, cardMessage: Message, owner: BotRecord): Promise<{ queued: boolean }>;
  stopThreadForPerson(botId: string, threadId: string, by?: ResolvedSender): Promise<void>;
  /** Whoever asked owns the run, where several people write. */
  runOwners?: RouteRunOwners;
  runActor?(auth: RequestAuth): Actor;
  cancelDirectTurnDispatch(botId: string, expectedThreadId?: string): unknown;
  revokeInternalCapabilitiesForThread(threadId: string): void;
  cancelGroupTurnOperations(groupId: string, threadId: string, outcome: undefined, by: Actor): ReadonlySet<string> | undefined;
  closeOpenApprovals(threadId: string, keepSkillBatches: undefined, kept: ReadonlySet<string> | undefined): void;
  /** The outcome of a card the harness raised itself (a quota-switch offer); undefined for any other card. */
  harnessCardOutcome(threadId: string, requestId: string, behavior: Behavior, message: unknown): Promise<string | undefined>;
  /** What a press on one of the bot's own server-built cards is about, from the server's records; null leaves the press the person's plain answer. */
  pressRecords(bot: BotRecord, action: WidgetAction): string | null;
  /** A press the server answers itself, with no turn: handled, refused (not the owner or an admin), or null for an ordinary press. */
  serverPress(bot: BotRecord, threadId: string, messageId: string, action: WidgetAction, auth: RequestAuth): "handled" | "refused" | "someone-elses" | null;
  /** The conversation an answer to this card belongs to: a run's own, for the copy its automation posted in a chat. */
  answeredIn(threadId: string, requestId: string): string;
  goals: Pick<OneOnOneGoals, "start">;
  /** A Team Cloud: the person's reply to a line in their own inbox goes back where that line came from, with no turn
   * here; null for any other message. */
  /** On a team: the name of whoever connects its AI; empty until they have opened the team. */
  teamAiOwnerName?(): string;
  inboxReply?(auth: RequestAuth, threadId: string, replyToId: string, text: string, line: { sendId?: string; sender?: ResolvedSender }): { status: number; message?: Message; error?: string } | null;
  /** A typed line that answers a bot's question card; null sends it as usual. */
  typedCardAnswer?(auth: RequestAuth, threadId: string, text: string, target: Message | undefined, line: { sendId?: string; sender?: ResolvedSender }): Promise<{ status: number; message?: Message; error?: string } | null>;
}

/** Plain-send option: `answer: "never"` keeps the line from answering a card, and refuses while one waits. */
const ANSWER_NEVER = "never";
const WAITING_CARD_KINDS: ReadonlySet<string> = new Set(["question", "approval", "password", "sign-in"]);

/** A question, approval, sign-in or credential request still open in this conversation. */
const waitsOnCard = (messages: readonly Message[]): boolean =>
  messages.some((message) => {
    const wait = personWait(message);
    return wait !== null && WAITING_CARD_KINDS.has(wait.kind);
  });

const CARD_WAITING_BODY = {
  error: "a question, approval, sign-in or credential request is waiting in this conversation, so nothing was sent; answer it, then send again",
  code: "card_waiting",
};

const CONTEXT_BREAKDOWN_WAIT_MS = 5_000;

const reviewLineState = (report: ReviewReport): "nothing" | "queued" | "failed" | null =>
  report.state === "applied" ? null : report.state === "nothing" ? "nothing" : report.state === "queued" || report.state === "deferred" ? "queued" : "failed";

const personOf = (auth: RequestAuth): string | null => (auth.kind === "session" ? personKey(auth.session) : null);

export function createBotMessageRoutes(deps: BotMessageRouteDeps): RouteHandler {
  const {
    store, registry, handoffs, liveTurn, directTurnDispatchClaims, groupSpeakers,
    DirectSendRefused,
    acceptDirectSend, directSendRefusal, startTurn, usageTriggerFor, messageSender,
    cardAnswerRefusal, commandRememberRefusal, requestBehavior, requestedTaskBot, botForThread, threadBusy,
    activeGroupTurnForBot, runningTurnInstance, engineSteersImages, resolveReplyTarget,
    turnSelection, clearUnattended, drainQueuedSends, answeringCardAs, resolveAndSendTrust, resolveAndSendTeamSetup, resolveAndSendMcp, answerChannelCard, answerOrgCard,
    resolveAndSendRoutine, resolveAndSendProfile, resolveAndSendModel, resolveSkillRequest, sendSkillResolution, answerRequest,
    deliverLateQuestionAnswer, stopThreadForPerson, cancelDirectTurnDispatch, revokeInternalCapabilitiesForThread,
    cancelGroupTurnOperations, closeOpenApprovals, harnessCardOutcome, pressRecords, serverPress, answeredIn, goals,
  } = deps; const owners = routeRunOwners(deps.runOwners, deps.runActor);
  const pinnedClientThread = pinnedClientThreadGuard(store);
  /** Security: a bot's own shell must never approve its own card, so only a person who may set a team up counts. */
  const teamReview = (auth: RequestAuth) => auth.kind === "session" && may(auth, "bots.manage") && may(auth, "bots.trust");
  const channelCard = (threadId: string, requestId: string) => store.messagesFor(threadId).some(({ card }) => card?.requestId === requestId && card.channelRequest);
  /** widget -> sendId of a press on its way in: a second tap before acceptance must not send a second answer. */
  const pressesInFlight = new Map<string, string | undefined>();
  const appMessageRate = new AppMessageRate();
  const route: RouteHandler = async (ctx) => {
    const { req, res, path, method, auth, json, readBody } = ctx;
    let m: RegExpMatchArray | null = null;
    const requirePinnedClientThread = pinnedClientThread(auth);
    const routines = deps.routines();
    m = path.match(/^\/api\/bots\/([\w-]+)\/messages$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json(res, 400, { error: "body must be a JSON object" });
      }
      const pressed = body.widgetAction !== undefined && body.widgetAction !== null;
      const fromAnApp = body.appMessage !== undefined && body.appMessage !== null;
      if (pressed && fromAnApp) return json(res, 400, { error: "send widgetAction or appMessage, not both" });
      if (body.answer !== undefined && body.answer !== ANSWER_NEVER) {
        return json(res, 400, { error: `answer must be "${ANSWER_NEVER}" when set` });
      }
      const answerNever = body.answer === ANSWER_NEVER;
      if (answerNever && (pressed || fromAnApp)) {
        return json(res, 400, { error: `answer: "${ANSWER_NEVER}" applies only to a typed message` });
      }
      const pointing = body.pointed !== undefined && body.pointed !== null;
      if (pointing && (pressed || fromAnApp)) return json(res, 400, { error: "only a typed message can carry what the person pointed at" });
      const pageOpen = body.openPage !== undefined && body.openPage !== null;
      const focusSent = body.studioFocus !== undefined && body.studioFocus !== null;
      if ((pageOpen || focusSent) && (pressed || fromAnApp)) return json(res, 400, { error: "only a typed message can carry the page the person has open, or what they selected on the map" });
      const browserPageSent = body.page !== undefined && body.page !== null;
      if (browserPageSent && (pressed || fromAnApp)) return json(res, 400, { error: "only a typed message can carry a page from the browser" });
      const followUp = parseFollowUp(body.followUp);
      if (followUp === null) return json(res, 400, { error: "followUp must be steer, queue or restart" });
      const mentions = parseMentionPicks(body.mentions);
      if (mentions === null) return json(res, 400, { error: "mentions must be a list of up to 20 bot ids" });
      const apps = parseAppMentions(body.apps);
      if (apps === null) return json(res, 400, { error: `apps must be a list of up to ${APP_MENTIONS_MAX} app slugs` });
      if (followUp && (pressed || fromAnApp)) return json(res, 400, { error: "only a typed message can choose how it meets the running turn" });
      const textRefused = pressed || fromAnApp ? null : messageTextRefusal(body.text);
      if (textRefused) return json(res, 400, { error: textRefused });
      const typed = pressed || fromAnApp ? "" : String(body.text ?? "").trim();
      if (!pressed && !fromAnApp && !typed && !carriesFileComment(body.pointed)) return json(res, 400, { error: "text required" });
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, userError("serverError.bot.missing"));
      if (body.threadId !== undefined && (typeof body.threadId !== "string" || !/^[\w-]+$/.test(body.threadId))) {
        return json(res, 400, { error: "threadId must be a task id" });
      }
      if (body.mode !== undefined && body.mode !== "chat" && body.mode !== "goal") return json(res, 400, { error: "mode must be chat or goal" });
      // A message opening the sender's own conversation is not ambiguous, so the older-app guard does not apply to it.
      const own = body.threadId === undefined && !pressed && !fromAnApp ? deps.ownConversation(auth, bot) : undefined;
      if (own === undefined) requirePinnedClientThread(bot.id, body.threadId);
      const threadId = body.threadId ?? own ?? bot.threadId;
      if ((pressed || fromAnApp) && store.groupByThread(threadId)) return json(res, 409, { error: ROOM_VIEW_ONLY });
      if (body.mode === "goal") {
        if (pressed || fromAnApp || pointing || browserPageSent || focusSent) return json(res, 400, { error: "a goal is a plain typed message" });
        if (!store.taskByThread(bot.id, threadId)) return json(res, 404, userError("serverError.chat.missingConversation"));
        const goalRefused = directSendRefusal(bot.id, threadId);
        if (goalRefused) return json(res, goalRefused.status, goalRefused.body);
        const goalSendId = parseSendId(body.sendId);
        const accepted = goalSendId ? acceptedSendMatch(store.messagesFor(threadId), goalSendId, typed, undefined, "goal") : null;
        if (accepted?.kind === "conflict") return json(res, 409, userError("serverError.send.idReused"));
        if (accepted?.kind === "match") return json(res, 202, { ok: true, threadId, message: accepted.message });
        if (answerNever && waitsOnCard(store.activePath(threadId))) return json(res, 409, CARD_WAITING_BODY);
        const message = goals.start(bot.id, threadId, typed, { sendId: goalSendId, sender: messageSender(auth) });
        return json(res, 202, { ok: true, threadId, message });
      }
      const trigger: UsageTrigger = usageTriggerFor(auth);
      // Security invariant: another bot's thread answers like a missing one, before anything reads a widget in it.
      if (pressed && !store.taskByThread(bot.id, threadId)) return json(res, 409, userError("serverError.send.threadChanged"));
      const sendId = parseSendId(body.sendId);
      const press = pressed ? prepareWidgetPress(store, threadId, body.widgetAction, sendId) : null;
      if (press && !press.ok) return json(res, press.status, { error: press.error });
      const answered = press ? serverPress(bot, threadId, press.messageId, press.action, auth) : null;
      if (answered === "handled") return json(res, 202, { ok: true, threadId, handled: true });
      if (answered === "refused") return json(res, 403, userError("serverError.chat.notAllowed"));
      if (answered === "someone-elses") return json(res, 403, userError("serverError.chat.someoneElsesCard"));
      // acceptDirectSend checks these again; nothing awaits between.
      const refused = directSendRefusal(bot.id, threadId);
      if (refused) return json(res, refused.status, refused.body);
      const alreadySent = Boolean(sendId && (store.messagesFor(threadId).some((message) => message.sendId === sendId) || queuedSteeredMessage(bot.id, threadId, sendId)));
      if (answerNever && !alreadySent && waitsOnCard(store.activePath(threadId))) return json(res, 409, CARD_WAITING_BODY);
      const appSent = fromAnApp ? prepareAppMessage(store, threadId, body.appMessage) : null;
      if (appSent && !appSent.ok) return json(res, appSent.status, { error: appSent.error });
      const pointed = pointing ? preparePointed(store, threadId, body.pointed) : null;
      if (pointed && !pointed.ok) return json(res, pointed.status, refusalBody(pointed));
      const openPage = pageOpen ? openPageBlock(store, threadId, body.openPage) : null;
      if (openPage === false) return json(res, 400, { error: OPEN_PAGE_BAD });
      const browserPage = browserPageSent ? browserPageBlock(body.page) : null;
      if (browserPage === false) return json(res, 400, { error: BROWSER_PAGE_BAD });
      const pageAttached = browserPage?.attached === true;
      const focus = focusSent ? deps.studioFocus?.accept(personOf(auth), bot, body.studioFocus) ?? null : null;
      if (focus && !focus.ok) return json(res, focus.status, refusalBody(focus));
      const text = press ? press.text : appSent ? appSent.text : typed;
      const target = resolveReplyTarget(threadId, press ? press.messageId : appSent ? appSent.messageId : body.replyToId);
      const passedBack = !press && !appSent && !pointed && !pageAttached && target ? deps.inboxReply?.(auth, threadId, target.id, text, { sendId, sender: messageSender(auth) }) : null;
      const queuedAgain = Boolean(sendId && queuedSteeredMessage(bot.id, threadId, sendId));
      const typedAnswer = answerNever || passedBack || press || appSent || pointed || pageAttached || queuedAgain ? null : await deps.typedCardAnswer?.(auth, threadId, text, target, { sendId, sender: messageSender(auth) });
      const answeredBack = passedBack ?? typedAnswer;
      if (answeredBack) return json(res, answeredBack.status, answeredBack.message ? { ok: true, threadId, message: answeredBack.message } : refusalText(answeredBack.error ?? ""));
      // Only a real press or reaction, or an app's own words, marks the reply; a typed reply to the same row never does, whatever its words.
      const records = press && target ? pressRecords(bot, press.action) : null;
      const replyTo: ReplyTarget | undefined = press && target ? { ...target, widgetPress: { label: press.label, action: press.action, ...(records ? { records } : {}) } }
        : appSent && target ? { ...target, appMessage: { title: appSent.title, origin: appSent.origin } }
          : target;
      const pressKey = press?.settles ? `${threadId}:${press.messageId}` : undefined;
      if (pressKey && pressesInFlight.has(pressKey) && !(sendId && pressesInFlight.get(pressKey) === sendId)) {
        return json(res, 409, userError("serverError.chat.answerSent"));
      }
      const dataContext = press || appSent ? undefined : parseDataContext(body.dataContext);
      const retried = Boolean(sendId && (store.messagesFor(threadId).some((message) => message.sendId === sendId) || queuedSteeredMessage(bot.id, threadId, sendId)));
      const slot = appSent ? appMessageRate.reserve(`${threadId}:${appSent.messageId}`, sendId) : null;
      if (appSent && !slot) return json(res, 429, userError("serverError.send.appTooMany"));
      const appContext = retried ? null : appContextBlock(store, threadId);
      const context = `${appContext?.block ?? ""}${openPage ?? ""}${pointed?.block ?? ""}${browserPage?.block ?? ""}`;
      const studio = focus?.ids.length ? { ids: focus.ids, block: focus.block } : null;
      const app = context || appSent || pointed || studio
        ? {
            ...(context ? { context } : {}),
            ...(appSent ? { fromApp: { messageId: appSent.messageId, title: appSent.title } } : {}),
            ...(pointed ? { pointed: pointed.refs } : {}),
            ...(pageAttached ? { attachedPage: true as const } : {}),
            ...(studio ? { studio } : {}),
            ...((browserPage || studio) && !pageAttached && !appSent && !pointed && context === (browserPage?.block ?? "") ? { onlyTab: true as const } : {}),
          }
        : undefined;
      const sender = messageSender(auth);
      const refine = !press && !appSent && !pointed && !pageAttached ? refineFocus(text) : null;
      // A resent /refine answers with the line already saved and starts no second review.
      const resent = refine !== null && retried && sendId ? acceptedSendMatch(store.messagesFor(threadId), sendId, text) : null;
      if (resent?.kind === "match") return json(res, 202, { ok: true, threadId, message: resent.message });
      const reviewLine = (report: ReviewReport) => {
        const line = reviewLineState(report);
        if (line) deps.reviewSkillsLine?.(bot.id, threadId, line);
      };
      const review = refine !== null && !retried ? deps.reviewSkillsNow?.(bot.id, threadId, refine || undefined, reviewLine) ?? null : null;
      if (review) {
        const message = store.appendMessage(threadId, {
          role: "user", kind: "text", text,
          ...(sender ? { sender } : {}),
          ...(sendId ? { sendId } : {}),
        });
        deps.reviewSkillsLine?.(bot.id, threadId, "started");
        void review.then(reviewLine, () => deps.reviewSkillsLine?.(bot.id, threadId, "failed"));
        return json(res, 202, { ok: true, threadId, message });
      }
      if (!press && !appSent && !pointed && !pageAttached && deps.skipBotForPersonMention?.(bot, threadId, text, mentions)) {
        if (sendId) {
          const accepted = acceptedSendMatch(store.messagesFor(threadId), sendId, text, replyTo?.id);
          if (accepted.kind === "conflict") return json(res, 409, userError("serverError.send.idReused"));
          if (accepted.kind === "match") return json(res, 202, { ok: true, threadId, message: accepted.message });
        }
        const message = store.appendMessage(threadId, {
          role: "user", kind: "text", text, peopleOnly: true,
          ...(sender ? { sender } : {}),
          ...(replyTo ? { replyToId: replyTo.id } : {}),
          ...(sendId ? { sendId } : {}),
        });
        return json(res, 202, { ok: true, threadId, message });
      }
      // The bot's own shell reaches this route on a headless server so only a
      // paired session proves a person and lifts the webhook block.
      const personPresent = auth.kind === "session";
      if (personPresent && sendId && !press && !appSent) noteTypedSend(threadId, sendId, text);
      const notedSession = auth.kind === "session" && sendId ? noteSendingSession(threadId, sendId, auth.session.id) : false;
      if (pressKey) pressesInFlight.set(pressKey, sendId);
      try {
        const receipt = await acceptDirectSend({
          botId: bot.id, threadId, text, sendId, replyTo, sender, trigger, dataContext, ...(app ? { app } : {}),
          personPresent, admin: owners.admin(auth), ...(press ? { followUp: "queue" as const } : followUp ? { followUp } : {}),
          ...(mentions?.length && !press && !appSent ? { mentions } : {}),
          ...(apps?.length && !press && !appSent ? { apps } : {}),
        });
        press?.settle("queueId" in receipt ? receipt.queueId : undefined);
        appContext?.deliver();
        // An older server ignores `page`; this tells DmzBot the page reached the bot.
        const told = "message" in receipt && deps.studioFocus ? { ...receipt, message: deps.studioFocus.label(personOf(auth), receipt.message) } : receipt;
        return json(res, 202, browserPage ? { ...told, page: true } : told);
      } catch (error) {
        slot?.release();
        if (notedSession) forgetSendingSession(threadId, sendId!);
        if (error instanceof DirectSendRefused) return json(res, error.status, error.body);
        throw error;
      } finally {
        if (pressKey) pressesInFlight.delete(pressKey);
      }
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/queue\/([\w-]+)$/);
    if (m && method === "DELETE") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body?.threadId);
      const queueId = m[2];
      const waiting = queuedSteerSender(bot.id, bot.threadId, queueId);
      const notYours = waiting && owners.removeRefusal(auth, bot.threadId, waiting.sender);
      if (notYours) return json(res, 403, { error: notYours, code: "queued_not_yours" });
      if (!cancelSteeredMessage(bot.id, queueId, bot.threadId)) {
        return json(res, 404, userError("serverError.queue.missing"));
      }
      reopenCancelledPress(store, bot.threadId, queueId);
      return json(res, 200, { ok: true });
    }

    // Steers a queued message into the running turn without interrupting it; engines without live steer keep the queue.
    m = path.match(/^\/api\/bots\/([\w-]+)\/queue\/([\w-]+)\/steer$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body?.threadId);
      // Hold the whole queue atomically: a racing settle drains it or this request steers it, never both.
      const held = holdSteeredQueue(bot.id, bot.threadId, m[2]);
      if (!held) return json(res, 404, userError("serverError.queue.missing"));
      const waitsItsTurn = owners.joinRefusal(auth, bot.threadId, held.items.map((item) => item.sender));
      if (waitsItsTurn) {
        restoreHeldSteeredQueue(held);
        return json(res, 403, { error: waitsItsTurn, code: "waits_its_turn" });
      }
      const prompts = held.items.map((item) => queuedPrompt(item, deps.studioFocus?.lead));
      const currentAtStart = store.projectBotForTask(bot.id, bot.threadId);
      const instance = currentAtStart?.busy ? runningTurnInstance(currentAtStart, bot.threadId) : undefined;
      const engineCanSteer = Boolean(currentAtStart?.busy && instance?.adapter.capabilities.queueing && instance.adapter.steer);
      const steerInput = extractSteerImages(prompts);
      const steerAdmission = admit("direct-busy", {
        carriesImages: !steerInput || steerInput.images.length > 0,
        engineCanSteerImages: Boolean(steerInput) && engineSteersImages(instance),
        engineCanSteer,
      });
      if (steerAdmission.action === "queue" && steerAdmission.blockedBy) {
        restoreHeldSteeredQueue(held);
        return json(res, 200, { ok: true, queued: true, threadId: bot.threadId, blockedBy: steerAdmission.blockedBy });
      }
      const prompt = (steerInput?.texts ?? prompts).join("\n\n");
      const images = steerInput?.images ?? [];
      const steerTarget = handoffs.current(bot.threadId);
      let steered: SteerOutcome = "refused";
      if (steerAdmission.action === "steer" && instance?.adapter.steer) {
        steered = await (images.length > 0
          ? instance.adapter.steer(bot.threadId, prompt, images)
          : instance.adapter.steer(bot.threadId, prompt))
          .catch((): SteerOutcome => "indeterminate");
      }
      // The steer awaited adapter work: re-read every ownership invariant before writing anything.
      const current = store.projectBotForTask(bot.id, bot.threadId);
      // "indeterminate" never restores: the words may already be in the live turn, and a replay would run them twice.
      if (
        (steered === "steered" && current?.busy ||
          steered === "indeterminate" && current) &&
        store.taskByThread(bot.id, bot.threadId)
      ) {
        if (auth.kind === "session") clearUnattended(bot.threadId);
        const messages = held.items.map((item) => store.appendMessage(bot.threadId, {
          role: "user",
          kind: "text",
          text: item.text,
          replyToId: item.replyToId,
          sendId: item.sendId,
          ...(item.dataContext ? { dataContext: item.dataContext } : {}),
          queueId: item.messageId,
          peerAsk: item.peerAsk,
          steered: true,
          sender: item.sender,
          ...spokenLineFields(item.via, item.callId),
          ...(item.fromApp ? { fromApp: item.fromApp } : {}),
          ...queuedPointed(item),
        }));
        const asked = messages.filter((_, index) => !held.items[index]?.unattended && !held.items[index]?.peerAsk).at(-1);
        if (asked) deps.personAsked(bot.id, bot.threadId, asked);
        for (const message of messages) handoffs.steered(bot.threadId, steerTarget, instance?.instanceId, message.id);
        const queueIds = held.items.map((item) => item.messageId);
        settleHeldSteeredQueue(held);
        return json(res, 200, { ok: true, steered: true, threadId: bot.threadId, messages: messages.map((message) => deps.studioFocus?.label(personOf(auth), message) ?? message), queueIds });
      }
      if (steered === "indeterminate") {
        // No destination left: settle, so a restart cannot replay words a dead turn may have run.
        settleHeldSteeredQueue(held);
        if (!store.taskByThread(bot.id, bot.threadId)) {
          throw Object.assign(userErrorThrown("serverError.send.threadGone"), { status: 409 });
        }
        throw Object.assign(userErrorThrown("serverError.bot.missing"), { status: 404 });
      }
      restoreHeldSteeredQueue(held);
      if (current && !current.busy) drainQueuedSends();
      return json(res, 200, { ok: true, queued: true, threadId: bot.threadId });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/helper-followup$/);
    if (m && method === "POST") {
      const bot = store.bot(m[1]!);
      if (!bot?.defaultBot || bot.hidden) return json(res, 404, { ...userError("serverError.setup.dmzbotMissing") });
      if (!mayFollowUp(bot, auth)) return json(res, 403, { ...userError("serverError.setup.dmzbotOwnerOnly") });
      const parsed = helperFollowupBody.safeParse(await readBody(req));
      if (!parsed.success) return json(res, 400, { error: "body must be { ai, apps?, threadId? }" });
      const threadId = parsed.data.threadId ?? bot.threadId;
      if (store.botByThread(threadId)?.id !== bot.id) return json(res, 404, { error: "no such conversation" });
      const connects = auth.kind !== "turn" && may(auth, "connectors.manage") ? undefined : deps.teamAiOwnerName?.();
      const next = helperFollowup(store.messagesFor(threadId), () => followupFacts(bot, parsed.data, store.bots, routines?.listRoutines() ?? [], connects));
      if (!next) return json(res, 409, { ...userError("serverError.setup.noIntroToFollowUp") });
      if ("existing" in next) return json(res, 200, { message: next.existing });
      return json(res, 201, { message: store.appendMessage(threadId, next.append) });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/compact$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body?.threadId);
      await startTurn(bot.id, "Summarize conversation context", {
        threadId: bot.threadId, compactOnly: true, cardContinuation: true, trigger: usageTriggerFor(auth),
      });
      return json(res, 202, { ok: true, threadId: bot.threadId });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/start-fresh$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body?.threadId);
      // Synchronous from here: startTurn flips busy before the next request, so a turn cannot slip past this check.
      if (threadBusy(bot.id, bot.threadId)) return json(res, 409, userError("serverError.chat.busyFresh"));
      return json(res, 200, { ok: true, message: startFresh(store, bot.id, bot.threadId), threadId: bot.threadId });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/skill-review$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body?.threadId);
      const refused = directSendRefusal(bot.id, bot.threadId);
      if (refused) return json(res, refused.status, refused.body);
      const focus = typeof body?.focus === "string" ? body.focus.slice(0, 500) : undefined;
      const report = deps.reviewSkillsNow?.(bot.id, bot.threadId, focus, (later) => {
        const line = reviewLineState(later);
        if (line) deps.reviewSkillsLine?.(bot.id, bot.threadId, line);
      });
      if (!report) return json(res, 409, { error: "Skill review is off." });
      return json(res, 200, { threadId: bot.threadId, ...(await report) });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/context$/);
    if (m && method === "POST") {
      const body = await readBody(req);
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body?.threadId);
      // The engine process answers for the conversation it last read, which the next turn may be about to replace:
      // already when asked, or by a Start fresh, rewind or summary that lands while it counts.
      const stale = () => engineSessionOutdated(store, bot.id, bot.threadId);
      const breakdown = stale() ? null : await registry.get(bot.modelSelection.instanceId)?.adapter
        .contextBreakdown?.(bot.threadId, { signal: AbortSignal.timeout(CONTEXT_BREAKDOWN_WAIT_MS) }) ?? null;
      return json(res, 200, { threadId: bot.threadId, breakdown: stale() ? null : breakdown });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/messages\/([\w-]+)\/edit$/);
    if (m && method === "POST") {
      const messageId = m[2];
      const body = objectBody(await readBody(req));
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body.threadId);
      const textRefused = messageTextRefusal(body.text);
      if (textRefused) return json(res, 400, { error: textRefused });
      const text = String(body.text ?? "").trim();
      if (!text) return json(res, 400, { error: "text required" });
      const threadMessages = store.messagesFor(bot.threadId);
      const source = threadMessages.find((msg) => msg.id === messageId);
      if (!source || source.role !== "user" || source.kind !== "text") {
        return json(res, 404, { error: "only user messages can be edited" });
      }
      const notYoursToRetry = owners.retryRefusal(auth, bot.threadId, source.sender);
      if (notYoursToRetry) return json(res, 403, { error: notYoursToRetry, code: "retry_not_yours" });
      // Before the busy guard: a retried edit's own fork is what is busy.
      const sendId = parseSendId(body.sendId);
      if (sendId) {
        const accepted = acceptedSendMatch(threadMessages, sendId, text, source.replyToId);
        if (accepted.kind === "conflict" || (accepted.kind === "match" && (accepted.message.parentId ?? null) !== (source.parentId ?? null))) {
          return json(res, 409, userError("serverError.send.idReused"));
        }
        if (accepted.kind === "match") return json(res, 202, { ok: true, message: deps.studioFocus?.label(personOf(auth), accepted.message) ?? accepted.message });
      }
      // Synchronous from here: startTurn flips busy before the next request, so two racing edits cannot both pass.
      if (threadBusy(bot.id, bot.threadId)) return json(res, 409, userError("serverError.chat.busyEdit"));
      const rerunSelection = turnSelection(bot.id, bot.threadId) ?? bot.modelSelection;
      if (!registry.get(rerunSelection.instanceId)) {
        return json(res, 409, missingInstanceRefusal(rerunSelection.instanceId));
      }
      // The same words again on a caller's line: the caller's message again, never the person's own.
      const apiRetry = source.via === "api" && text === source.text?.trim() ? await deps.botApiRetry?.(bot.id, bot.threadId, source, sendId) : null;
      if (apiRetry) return json(res, 202, { ok: true, message: apiRetry });
      const quoted = source.replyToId ? resolveReplyTarget(bot.threadId, source.replyToId) : undefined;
      const replyTo: ReplyTarget | undefined = quoted && source.reaction && text === source.text ? { ...quoted, reactedWith: source.reaction } : quoted;
      const dataContext = parseDataContext(body.dataContext) ?? (text === source.text ? source.dataContext : undefined);
      const message = await startTurn(bot.id, text, { threadId: bot.threadId, editedMessageId: messageId, replyTo, sendId, trigger: usageTriggerFor(auth), dataContext,
        ...(source.studioFocus?.length ? { app: { studio: { ids: source.studioFocus, block: deps.studioFocus?.lead(personOf(auth) ?? undefined, source.studioFocus) ?? "" } } } : {}) });
      return json(res, 202, { ok: true, message: deps.studioFocus?.label(personOf(auth), message) ?? message });
    }

    m = path.match(/^\/api\/bots\/([\w-]+)\/active-branch$/);
    if (m && method === "POST") {
      const body = objectBody(await readBody(req));
      requirePinnedClientThread(m[1], body?.threadId);
      const bot = requestedTaskBot(m[1], body.threadId);
      if (threadBusy(bot.id, bot.threadId)) return json(res, 409, userError("serverError.chat.busyVersion"));
      const leaf = store.setActiveLeaf(bot.threadId, String(body.messageId ?? ""));
      if (!leaf) return json(res, 404, { error: "no such message" });
      store.patchTask(bot.id, bot.threadId, { rewound: true });
      return json(res, 200, { activeLeafId: leaf });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/respond$/);
    if (m && method === "POST") {
      const body = objectBody(await readBody(req));
      const selected = requestedTaskBot(m[1], body.threadId);
      const answering = answeredIn(selected.threadId, String(body.requestId));
      if (answering !== selected.threadId && !store.taskByThread(selected.id, answering)) {
        return route({ ...ctx, path: `/api/threads/${selected.threadId}/respond`, readBody: async () => body });
      }
      const bot = botForThread(selected.id, answering)!;
      const behavior = requestBehavior(body.behavior);
      const reviewedSha256 = typeof body.reviewedSha256 === "string" ? body.reviewedSha256 : undefined;
      if (!behavior) return json(res, 400, { error: "behavior must be allow, deny, or answer" });
      const refusal = cardAnswerRefusal(auth, selected.threadId, String(body.requestId), behavior) ??
        (selected.threadId === bot.threadId ? null : cardAnswerRefusal(auth, bot.threadId, String(body.requestId), behavior));
      if (refusal) return json(res, 403, refusalText(refusal));
      const rememberCommand = body.rememberCommand === true && deps.mayRememberCommand(auth, bot.threadId, String(body.requestId));
      if (rememberCommand) {
        const refusal = commandRememberRefusal(auth, bot.threadId, String(body.requestId), behavior);
        if (refusal) return json(res, 403, { error: refusal });
      }
      return await answeringCardAs(auth, bot.threadId, String(body.requestId), async () => {
        if (resolveAndSendTrust(res, bot.threadId, String(body.requestId), behavior)) return;
        const answer = { botId: bot.id, threadId: bot.threadId, requestId: String(body.requestId), behavior, ...mcpCardAnswerer(auth) };
        if (await resolveAndSendTeamSetup(res, { ...answer, auth }, teamReview(auth))) return;
        if (await resolveAndSendMcp(res, answer)) return;
        const groups = await answerOrgCard?.({ ...answer, ...(typeof body.message === "string" ? { message: body.message } : {}), auth });
        if (groups) return json(res, groups.status, groups.body);
        const channel = channelCard(bot.threadId, answer.requestId) ? await answerChannelCard({ ...answer, auth }) : null;
        if (channel) return json(res, channel.status, channel.body);
        if (resolveAndSendRoutine(res, {
          botId: bot.id,
          botName: bot.name,
          threadId: bot.threadId,
          requestId: String(body.requestId),
          behavior,
        })) return;
        if (resolveAndSendProfile(res, {
          botId: bot.id,
          botName: bot.name,
          threadId: bot.threadId,
          requestId: String(body.requestId),
          behavior,
        })) return;
        if (resolveAndSendModel(res, {
          botId: bot.id,
          botName: bot.name,
          threadId: bot.threadId,
          requestId: String(body.requestId),
          behavior,
        })) return;
        if (sendSkillResolution(res, resolveSkillRequest({
          botId: bot.id,
          botName: bot.name,
          threadId: bot.threadId,
          requestId: String(body.requestId),
          behavior,
          reviewedSha256,
          decisions: body.skillDecisions,
          reviewedSha256ByStage: body.reviewedSha256ByStage,
        }), bot.threadId, String(body.requestId))) return;
        const requestId = String(body.requestId);
        const own = await harnessCardOutcome(bot.threadId, requestId, behavior, body.message);
        if (own) return json(res, 200, { ok: true, outcome: own });
        const pending = store.messagesFor(bot.threadId).find((message) => message.card?.requestId === requestId);
        const dismissed = dismissQuestionCard(store, bot.threadId, pending, body);
        if (dismissed) return json(res, dismissed.status, dismissed.body);
        const outcome = await answerRequest(bot.threadId, bot.modelSelection.instanceId, requestId, behavior, body.message, { id: bot.id, name: bot.name }, body.always === true, rememberCommand);
        if (outcome === "unavailable" && isPersistentQuestionCard(pending?.card) && behavior === "answer") {
          if (!pending) return json(res, 404, userError("serverError.chat.questionGone"));
          const answer = typeof body.message === "string" ? body.message.trim() : "";
          if (!answer) return json(res, 400, { error: "a question answer is required" });
          try {
            const reply = await deliverLateQuestionAnswer(auth, bot.threadId, requestId, answer, pending, bot);
            return json(res, 200, { ok: true, outcome: "answered", late: true, ...(reply.queued ? { queued: true } : {}) });
          } catch (error) {
            return json(res, 409, { error: error instanceof Error ? error.message : "the late answer could not be queued", ...userErrorFields(error) });
          }
        }
        return json(res, 200, { ok: true, outcome });
      });
    }
    m = path.match(/^\/api\/threads\/([\w-]+)\/respond$/);
    if (m && method === "POST") {
      const body = objectBody(await readBody(req));
      const behavior = requestBehavior(body.behavior);
      const reviewedSha256 = typeof body.reviewedSha256 === "string" ? body.reviewedSha256 : undefined;
      if (!behavior) return json(res, 400, { error: "behavior must be allow, deny, or answer" });
      const requestId = String(body.requestId);
      const threadId = answeredIn(m[1], requestId);
      const refusal = cardAnswerRefusal(auth, m[1], requestId, behavior) ?? (threadId === m[1] ? null : cardAnswerRefusal(auth, threadId, requestId, behavior));
      if (refusal) return json(res, 403, refusalText(refusal));
      const rememberCommand = body.rememberCommand === true && deps.mayRememberCommand(auth, threadId, requestId);
      if (rememberCommand) {
        const refusal = commandRememberRefusal(auth, threadId, requestId, behavior);
        if (refusal) return json(res, 403, { error: refusal });
      }
      return await answeringCardAs(auth, threadId, requestId, async () => {
        if (resolveAndSendTrust(res, threadId, requestId, behavior)) return;
        const skillCard = store.messagesFor(threadId).find(
          (message) => message.card?.requestId === requestId && (message.card.skillRequest || message.card.skillBatch),
        );
        if (skillCard?.card) {
          const skillBotId = skillCard.from?.botId ?? store.botByThread(threadId)?.id;
          if (!skillBotId) return json(res, 400, { error: "this skill request has no valid owner" });
          const skillOwner = store.bot(skillBotId);
          if (sendSkillResolution(res, resolveSkillRequest({
            botId: skillBotId,
            botName: skillOwner?.name,
            threadId,
            requestId,
            behavior,
            reviewedSha256,
            decisions: body.skillDecisions,
            reviewedSha256ByStage: body.reviewedSha256ByStage,
          }), threadId, requestId)) return;
        }
        const routineCard = store.messagesFor(threadId).find(
          (message) => message.card?.requestId === requestId && message.card.routineRequest,
        );
        if (routineCard?.card?.routineRequest) {
          // Derive the owner from the conversation, never from the payload being authorized.
          const routineBotId = routineCard.from?.botId ?? store.botByThread(threadId)?.id;
          if (!routineBotId) return json(res, 400, { error: "this routine request has no valid owner" });
          const routineOwner = store.bot(routineBotId);
          if (resolveAndSendRoutine(res, {
            botId: routineBotId,
            botName: routineOwner?.name,
            threadId,
            requestId,
            behavior,
          })) return;
        }
        const setupCard = store.messagesFor(threadId).find((message) => message.card?.requestId === requestId && message.card.teamSetupRequest);
        if (setupCard) {
          const setupBotId = setupCard.from?.botId ?? store.botByThread(threadId)?.id;
          if (!setupBotId) return json(res, 400, { error: "This team setup has no valid owner" });
          if (await resolveAndSendTeamSetup(res, { botId: setupBotId, threadId, requestId, behavior, auth }, teamReview(auth))) return;
        }
        const groupCard = await answerOrgCard?.({ threadId, requestId, behavior, ...(typeof body.message === "string" ? { message: body.message } : {}), auth });
        if (groupCard) return json(res, groupCard.status, groupCard.body);
        const channel = channelCard(threadId, requestId) ? await answerChannelCard({ threadId, requestId, behavior, auth }) : null;
        if (channel) return json(res, channel.status, channel.body);
        const mcpCard = store.messagesFor(threadId).find((message) => message.card?.requestId === requestId && message.card.mcpRequest);
        if (mcpCard) {
          const mcpBotId = mcpCard.from?.botId ?? store.botByThread(threadId)?.id;
          if (!mcpBotId) return json(res, 400, { error: "This MCP server card has no valid owner" });
          if (await resolveAndSendMcp(res, { botId: mcpBotId, threadId, requestId, behavior, ...mcpCardAnswerer(auth) })) return;
        }
        const profileCard = store.messagesFor(threadId).find(
          (message) => message.card?.requestId === requestId && message.card.profileRequest,
        );
        if (profileCard?.card?.profileRequest) {
          const profileBotId = profileCard.from?.botId ?? store.botByThread(threadId)?.id;
          if (!profileBotId) return json(res, 400, { error: "this profile request has no valid owner" });
          const profileOwner = store.bot(profileBotId);
          if (resolveAndSendProfile(res, {
            botId: profileBotId,
            botName: profileOwner?.name,
            threadId,
            requestId,
            behavior,
          })) return;
        }
        const modelCard = store.messagesFor(threadId).find(
          (message) => message.card?.requestId === requestId && message.card.modelRequest,
        );
        if (modelCard?.card?.modelRequest) {
          const modelBotId = modelCard.from?.botId ?? store.botByThread(threadId)?.id;
          if (!modelBotId) return json(res, 400, { error: "this model request has no valid owner" });
          const modelOwner = store.bot(modelBotId);
          if (resolveAndSendModel(res, {
            botId: modelBotId,
            botName: modelOwner?.name,
            threadId,
            requestId,
            behavior,
          })) return;
        }
        const own = await harnessCardOutcome(threadId, requestId, behavior, body.message);
        if (own) return json(res, 200, { ok: true, outcome: own });
        const group = store.groupByThread(threadId);
        const pending = store.messagesFor(threadId).find((message) => message.card?.requestId === requestId);
        const dismissed = dismissQuestionCard(store, threadId, pending, body);
        if (dismissed) return json(res, dismissed.status, dismissed.body);
        const persistentQuestion = isPersistentQuestionCard(pending?.card);
        const owner = group
          ? persistentQuestion
            ? (pending?.from ? store.bot(pending.from.botId) : undefined)
            : (groupSpeakers.get(threadId) ? store.bot(groupSpeakers.get(threadId)!.botId) : undefined) ??
              (pending?.from ? store.bot(pending.from.botId) : undefined)
          : store.botByThread(threadId);
        // A surviving question belongs to its original asker, never a later speaker.
        if (group && persistentQuestion && !owner) {
          return json(res, 409, userError("serverError.chat.askerGone"));
        }
        if (!owner && !pending) return json(res, 404, { error: "nothing is waiting on an answer in this conversation" });
        const requestOwner = owner ? botForThread(owner.id, threadId) : null;
        const outcome = await answerRequest(threadId, requestOwner?.modelSelection.instanceId ?? "", requestId, behavior, body.message, owner ? { id: owner.id, name: owner.name } : undefined, body.always === true, rememberCommand);
        if (outcome === "unavailable" && isPersistentQuestionCard(pending?.card) && behavior === "answer") {
          if (!pending?.card) return json(res, 404, userError("serverError.chat.questionGone"));
          const answer = typeof body.message === "string" ? body.message.trim() : "";
          if (!answer) return json(res, 400, { error: "a question answer is required" });
          if (!owner) return json(res, 409, userError("serverError.chat.askerGone"));
          try {
            const reply = await deliverLateQuestionAnswer(auth, threadId, requestId, answer, pending, owner);
            return json(res, 200, { ok: true, outcome: "answered", late: true, ...(reply.queued ? { queued: true } : {}) });
          } catch (error) {
            return json(res, 409, { error: error instanceof Error ? error.message : "the late answer could not be queued", ...userErrorFields(error) });
          }
        }
        return json(res, 200, { ok: true, outcome });
      });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/interrupt$/);
    if (m && method === "POST") {
      const bot = store.bot(m[1]);
      if (!bot) return json(res, 404, { error: "no such bot" });
      const rawBody = await readBody(req);
      if (rawBody !== null && (typeof rawBody !== "object" || Array.isArray(rawBody))) {
        return json(res, 400, { error: "body must be a JSON object" });
      }
      const body = rawBody ?? {};
      requirePinnedClientThread(bot.id, body.threadId);
      const expectedThreadId = body.threadId;
      if (expectedThreadId !== undefined && (typeof expectedThreadId !== "string" || !/^[\w-]+$/.test(expectedThreadId))) {
        return json(res, 400, { error: "threadId must be a task id" });
      }
      // The turn the person saw running. Once it is over (the second click of a double click), the Stop is done:
      // the turn after it, often their queued message, is not theirs to stop with it.
      const turnId = typeof body.turnId === "string" ? body.turnId : undefined;
      if (body.turnId !== undefined && (!turnId || turnId.length > 200)) {
        return json(res, 400, { error: "turnId must name a turn" });
      }
      const stopRefused = (threadId: string): boolean => {
        const refusal = owners.stopRefusal(auth, threadId);
        if (refusal) json(res, 403, { error: refusal, code: "stop_not_yours" });
        return refusal !== null;
      };
      if (typeof expectedThreadId === "string" && store.taskByThread(bot.id, expectedThreadId)) {
        if (!stopReachesLiveTurn(turnId, liveTurn(expectedThreadId))) return json(res, 200, { ok: true, outcome: "already-stopped" });
        if (stopRefused(expectedThreadId)) return;
        await stopThreadForPerson(bot.id, expectedThreadId, messageSender(auth));
        return json(res, 200, { ok: true });
      }
      const directClaim = directTurnDispatchClaims.get(bot.threadId);
      const routineRun = routines!.activeBotRunForBot(bot.id);
      if (routineRun) {
        if (expectedThreadId !== undefined && routineRun.threadId !== expectedThreadId) {
          return json(res, 409, userError("serverError.chat.routineElsewhere"));
        }
        cancelDirectTurnDispatch(bot.id, routineRun.threadId ?? expectedThreadId);
        if (routineRun.threadId) {
          revokeInternalCapabilitiesForThread(routineRun.threadId);
        }
        await routines!.cancelRun(routineRun.id);
        return json(res, 200, { ok: true });
      }
      const instance = registry.get((botForThread(bot.id, expectedThreadId ?? bot.threadId) ?? bot).modelSelection.instanceId);
      const busyGroup = activeGroupTurnForBot(bot.id, expectedThreadId);
      if (busyGroup) {
        if (expectedThreadId !== undefined && busyGroup.threadId !== expectedThreadId) {
          return json(res, 409, userError("serverError.chat.busyInRoom", { room: busyGroup.group.name }));
        }
        if (stopRefused(busyGroup.threadId)) return;
        const kept = cancelGroupTurnOperations(busyGroup.group.id, busyGroup.threadId, undefined, owners.actor(auth));
        revokeInternalCapabilitiesForThread(busyGroup.threadId);
        await instance?.adapter.interruptTurn(busyGroup.threadId).catch(() => {});
        closeOpenApprovals(busyGroup.threadId, undefined, kept);
        return json(res, 200, { ok: true });
      }
      if (
        expectedThreadId !== undefined &&
        !busyGroup &&
        bot.threadId !== expectedThreadId &&
        directClaim?.threadId !== expectedThreadId
      ) {
        return json(res, 409, { error: "the bot switched tasks before it could be interrupted" });
      }
      if (!stopReachesLiveTurn(turnId, liveTurn(expectedThreadId ?? bot.threadId))) return json(res, 200, { ok: true, outcome: "already-stopped" });
      if (stopRefused(expectedThreadId ?? bot.threadId)) return;
      await stopThreadForPerson(bot.id, expectedThreadId ?? bot.threadId, messageSender(auth));
      return json(res, 200, { ok: true });
    }
    return PASS;
  };
  return route;
}
