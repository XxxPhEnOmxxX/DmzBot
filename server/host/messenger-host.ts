// The messengers of the server put together (ADR 0035): the registry and the links in identity.db, what waits in
// messengers.db, the connections, the way in and the only way out. Without a readable messengers.db the module stays
// shut, says why, and the rest of the server works.
import { seesPerson } from "../identity/person-sight.ts";
import { once } from "../reading-memo.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { OutsideSource } from "../turn-taint.ts";
import { mcpCallClass } from "../mcp-door.ts";
import { basename, join } from "node:path";

import { atLeast, type BotAccessLevel } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { DEFAULT_IDLE_HOURS, type IdleHours } from "../../shared/idle-hours.ts";
import { deleteAttachments, openStoredFile } from "../attachments.ts";
import type { DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import { cameByMessenger, messengerKeyOf } from "../messenger-lines.ts";
import type { MessengerPeople } from "../identity/messenger-people.ts";
import { channelNamed, MessengerError } from "../identity/messengers.ts";
import type { IdentityServices, ServerIdentity } from "../identity/service.ts";
import { permissionGaps } from "../messengers/abilities.ts";
import { createAccounts } from "../messengers/accounts.ts";
import { createAsks } from "../messengers/asks.ts";
import { createBlocks, reachOf } from "../messengers/blocks.ts";
import { closedDoor, createCalls, type CallsDeps } from "../messengers/calls.ts";
import { contactBy } from "../messengers/contact-refs.ts";
import { createContacts } from "../messengers/contacts.ts";
import { createAttend } from "../messengers/attend.ts";
import { hear } from "../messengers/audio.ts";
import { openMessengers } from "../messengers/db.ts";
import type { MessengerRef } from "../messengers/driver.ts";
import { createGate } from "../messengers/gate.ts";
import type { MessengerGroupFamilyDeps } from "../messengers/group-operations.ts";
import { groupViews } from "../messengers/group-view.ts";
import { createGroupCallers } from "../messengers/group-callers.ts";
import { createIntake, type Received } from "../messengers/intake.ts";
import { createInvites, giveConversation, serviceOf } from "../messengers/invites.ts";
import { createLeftVoice } from "../messengers/left-voice.ts";
import { createMedia, type WithFiles } from "../messengers/media.ts";
import { createNotices } from "../messengers/notices.ts";
import { createOutbox } from "../messengers/outbox.ts";
import { createTemplateCatalog } from "../messengers/templates.ts";
import { createRename } from "../messengers/rename.ts";
import type { StartOrigin } from "../messengers/start-rule.ts";
import { createIntroduction } from "../messengers/introduction.ts";
import { createStarts } from "../messengers/starts.ts";
import { createOwners } from "../messengers/owner.ts";
import { heldBy } from "../messengers/operations.ts";
import { driverOf, kinds } from "../messengers/registry.ts";
import { signatureOf } from "../messengers/sign.ts";
import { createSupervisor } from "../messengers/supervisor.ts";
import { createRegistration } from "../messengers/registration.ts";
import type { IngressDoor } from "../webhook-ingress.ts";
import { createTyping, placesOf, type TurnBegan, type TypingDeps } from "../messengers/typing.ts";
import { createTrace } from "../messengers/trace.ts";
import { personKey, personKeyOf } from "../person-key.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { createMessengerRoutes, type MessengerRouteDeps } from "../routes/messengers.ts";
import { createInternalMessengerRoutes, type MessengerTurn } from "../routes/internal-messenger.ts";
import { createInternalGroupConnectionRoutes, type GroupConnectionsTurn } from "../routes/internal-group-connections.ts";
import { createMyMessengersRoutes } from "../routes/my-messengers.ts";
import { isStopCommand } from "../room-holds.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { dropQueuedMessages, rewriteQueuedMessages } from "../steer-queue.ts";
import { studioChanged } from "../studio/live.ts";
import type { Hearing } from "../tts/hearing.ts";
import { userError } from "../user-errors.ts";
import { onWorkWaiting } from "../waiting-order.ts";
import type { Line } from "../work-lines/lines.ts";
import type { AutomationAuthority } from "./automation-authority.ts";
import type { LineFrontDeps } from "./line-front.ts";
import type { LineAccessHostDeps } from "./line-access-host.ts";
import type { MandateDeps } from "./mandate.ts";
import { createMessengerAsks, waitsNow, type MessengerAsksDeps } from "./messenger-asks.ts";
import { keepIncoming, voiceNoteOf } from "./messenger-files.ts";
import { createLineEnding, type FoundLine } from "./line-ending.ts";
import { createGroupForget } from "./messenger-group-forget.ts";
import { createGroupLeaves } from "../messengers/group-leaves.ts";
import { createMessengerGroupHost, type MessengerGroupHostDeps } from "./messenger-group-host.ts";
import { createGroupTurns, directWith, type GroupTurns, type GroupTurnsDeps } from "./messenger-group-turns.ts";
import { createMatterTurns } from "./messenger-matter-context.ts";
import { createMessengerContact, isContactThread, type MessengerContactDeps } from "./messenger-contact.ts";
import { createMessengerMandate } from "./messenger-mandate.ts";
import { createMessengerOutage } from "./messenger-outage.ts";
import { createLeftDoor, createMessengerMessagesLeft } from "./messenger-messages-left.ts";
import { isReply } from "./line-reply.ts";
import { createMessengerOperator, createOperatorStart } from "./messenger-operator.ts";
import { createMessengerPerson } from "./messenger-person.ts";
import { createMessengerReply, type EndedAnswer, outFiles, type SettledReply } from "./messenger-reply.ts";
import { createOwnStart, type OwnDemands } from "./messenger-own-start.ts";
import { createMessengerStarts } from "./messenger-starts.ts";
import { personOperator } from "../../shared/bot-operators.ts";
import { MESSENGER_KIND } from "../../shared/messengers.ts";
import { byPhoneOf, finderOf } from "../messengers/finder.ts";
import { createOrderHost, type OrderHostDeps } from "./messenger-order-host.ts";
import { createMatters } from "../messengers/matters.ts";
import { createMessengerMatter } from "./messenger-matter.ts";
import { openSender } from "../messengers/sender.ts";
import type { MessengerOrder, MessengerOrderDeps } from "./messenger-order.ts";
import { createInternalWriteFirstRoutes, type WriteFirstTurn } from "../routes/internal-write-first.ts";
import { createMessengerNotify, toldPlacesOf, WHY_KEPT, type NotifyDeps, type Told } from "./messenger-notify.ts";
import { openedByTrigger } from "./messenger-trigger.ts";
import { createTriggerHost, type TriggerHost, type TriggerHostDeps } from "./messenger-trigger-host.ts";
import { createTriggerLines, dropGoneMarks } from "./messenger-trigger-lines.ts";
import { createMessengerTransfer, type MessengerTransfer, type MessengerTransferDeps, type Transferred } from "./messenger-transfer.ts";
import type { PersonInbox } from "./person-inbox.ts";
import type { StudioHostDeps } from "./studio-host.ts";
import type { TurnRecords } from "./turn-actor.ts";

export interface MessengerHostDeps {
  dataDir: string;
  identity: Pick<ServerIdentity, "people" | "messengers" | "messengerGroups" | "messengerTriggers" | "messengerPeople" | "serverName" | "recordAudit" | "org" | "botOperators"> & Pick<IdentityServices, "sensitive">;
  store: Pick<Store, "bot" | "bots" | "messagesFor" | "activePath" | "appendMessage" | "patchMessage" | "botByThread" | "onChange" | "cutMessage" | "forgetResumeCursors" | "patchTask"> & MessengerContactDeps["store"] & TriggerHostDeps["work"]["store"];
  lines: MessengerContactDeps["lines"] & TriggerHostDeps["work"]["lines"];
  authority: Pick<AutomationAuthority, "register" | "check" | "blocked"> & TriggerHostDeps["authority"];
  mandates: TriggerHostDeps["mandates"];
  mandate?: TriggerHostDeps["mandate"];
  /** The automations' queue, and whether someone took a conversation over. */
  runs: TriggerHostDeps["work"]["runs"];
  kept: TriggerHostDeps["work"]["kept"];
  /** Stops and ends a session of work (host/line-front.ts). */
  endSession: MessengerContactDeps["endSession"];
  /** Whether a turn runs there, and deletes conversations as a person's own deletion does. */
  busy: MessengerContactDeps["busy"];
  /** The turn that runs there now. */
  running: TypingDeps["running"];
  dropFiles: MessengerContactDeps["dropFiles"];
  deleteTasks: MessengerContactDeps["deleteTasks"];
  /** Deletes what a line learned, and resolves once it is gone (host/delete-leftovers.ts). */
  forgetLearned(line: string): Promise<void>;
  /** Whether an operator took over the line of this conversation. */
  taken(threadId: string): boolean;
  /** Ends the turn that runs there. */
  stopTurn(botId: string, threadId: string): Promise<void>;
  passedOn: MessengerContactDeps["passedOn"];
  takeQueued<T>(botId: string, threadId: string, pick: (item: { sendId?: string; text: string }) => T | null): T[];
  heldBy: MessengerTransferDeps["heldBy"];
  giveBack: MessengerTransferDeps["giveBack"];
  readOf: MessengerTransferDeps["readOf"];
  /** Whether some of what the turn now ending there had handed on did not get done. */
  undone(botId: string, threadId: string): boolean;
  /** Whether the first bot may tell the second what it knows: the rule of who reads whom between bots. */
  tells(from: string, to: string): boolean;
  /** Whether "stop" typed there stops work, as on the web (host/person-stop.ts). */
  stoppable(botId: string, threadId: string): boolean;
  seesBot: MessengerRouteDeps["seesBot"];
  /** A person's own DmzBot, made if they have none yet. */
  ensureOwn(key: string): BotRecord | null;
  level(key: string, botId: string): BotAccessLevel;
  /** Where the person talks with the bot, opened when there is none. */
  conversation(key: string, bot: BotRecord): string | null;
  send(input: DirectSendInput): Promise<DirectSendReceipt>;
  queued(botId: string, threadId: string, sendId: string): unknown;
  markRead(threadId: string, source: OutsideSource): void;
  inbox(): Pick<PersonInbox, "deliver" | "tellOnce" | "over">;
  personLanguage(key: string | undefined): string | undefined;
  /** The time zone of a person, by key. */
  zone?(person: string): string | undefined;
  threadLanguage(threadId: string): string | undefined;
  publicUrl(): string | null;
  /** The receiver services outside call. */
  receiver: CallsDeps["receiver"];
  /** What a person may do to a bot's cards from a messenger. */
  cards: Pick<MessengerAsksDeps, "mayAnswer" | "answer">;
  /** What a bot's engine and connections are, for the groups. */
  confines: MessengerGroupHostDeps["confines"];
  /** Whether this bot may hand work to other bots (messenger-trigger-host.ts). */
  teamwork?: TriggerHostDeps["teamwork"];
  /** `features.singleLine` (messenger-trigger-host.ts). */
  singleLine?(): boolean;
  connects: MessengerGroupHostDeps["connects"];
  /** Whether the engine of this bot reaches anything in this conversation without asking the server. */
  ownTools?(botId: string, threadId: string): boolean;
  /** What each connection of a bot reads and does, for who marks it in a group. */
  connectionView: MessengerGroupFamilyDeps["connectionView"];
  /** For a call to a connection marked for a group. */
  calls: Pick<GroupTurnsDeps, "open" | "savedClass" | "decide">;
  /** Whose main conversation with the bot this is; null when it is nobody's, or shared. */
  mainOf(threadId: string, bot: BotRecord): string | null;
  /** Where a turn that runs comes from (host/messenger-start-origin.ts). */
  originOf: MessengerOrderDeps["originOf"];
  /** What lets an automation write first to someone outside; absent, none does. */
  automation?: OrderHostDeps["automation"];
  /** What the turn that ends there was woken for by the server; null when a person or something else began it. */
  wokenFor(threadId: string): Extract<StartOrigin, { way: "own" }> | null;
  own: OwnDemands;
  preferences: Pick<NotifyDeps, "preferred" | "quietUntil">;
  /** How their own bot introduces itself, and whether they were asked once (2026-12-27-97). */
  introductions: { read(person: string): { introduction?: string; introductionAsked?: true }; asked(person: string): void };
  /** What transcribes; null with no key for it. */
  hearing(): Hearing | null | "over-limit";
}

export interface MessengerHost {
  routes: RouteHandler;
  /** Where the services call their channels. */
  door: IngressDoor;
  /** For the Studio's reading and its operations, and for what an invitation asked for (arrival-host.ts); not there while
   * the module is shut. */
  studio?: NonNullable<StudioHostDeps["messengers"]> & { accounts: Pick<MessengerPeople, "of" | "invite"> };
  /** The module's database, for what the term of a group empties in its queues. */
  queues: Pick<ReturnType<typeof openMessengers>, "db" | "seal" | "open"> | null;
  /** Once deliveries can be taken. */
  start(): void;
  /** Nothing is taken in or sent from here on, and it resolves once its connections are closed. A turn that starts still
   * reads who its conversation is with. */
  stop(): Promise<void>;
  /** Closes its database, once no turn can start. */
  release(): void;
  /** A turn began to run: who wrote by a messenger sees that the bot is at it. */
  turnStarted(turn: TurnBegan): void;
  /** What keeps a waiting message of this send apart from the others (steer-queue.ts). */
  apart(botId: string, sendId: string | undefined): string;
  turnSettled(turn: SettledReply): void;
  /** An answer ended and its turn goes on, for messages that came meanwhile. */
  answerEnded(answer: EndedAnswer): void;
  /** An automation's words are in the conversation it reports to. `by`: whose it is; null when that is not known. */
  reported(bot: BotRecord, threadId: string, line: Message, by: Extract<StartOrigin, { way: "automation" }> | null): void;
  /** What this conversation had handed on is over, and no turn there reads what came of it. */
  workLost(botId: string, threadId: string): void;
  /** A bot's words as the conversation may hear them: of a group, with no address of this server. */
  heard(threadId: string, text: string): string;
  /** The voice note of an answer, once it is there. */
  noteLanded(turn: SettledReply, note: { path: string; mime: string }): void;
  botGone(botId: string, name: string): void;
  /** Someone who took a line over wrote this in it, on the web (host/line-actions-host.ts). */
  operatorWrote(botId: string, threadId: string, message: Message): void;
  /** An operator ended the session of this conversation. */
  sessionEnded(threadId: string): void;
  /** For the automations' queue: the runs of what wakes a bot from a channel. */
  triggerRuns?: TriggerHost["runs"];
  /** For a turn in a group: it began with these lines, and its tool. */
  groupTurn: Pick<GroupTurns, "began">;
  groupTool(turn: GroupConnectionsTurn): RouteHandler;
  /** The messenger tool, for one turn, and which conversations list it. */
  tool(turn: MessengerTurn): RouteHandler;
  listsTool(threadId: string): boolean | "left" | "both";
  /** Who left the message of this number, for the card of a yes. */
  leftWho(threadId: string, number: number): { name: string; phone?: string } | null;
  /** Keeps what the line of a trigger's work is about to see; absent where nothing of a messenger runs. */
  lineReach?: TriggerHost["lineReach"];
  /** For the term of what groups said (messenger-group-expiry.ts). */
  triggerWork: { lines: ReturnType<typeof createTriggerLines>["all"]; erase(found: readonly FoundLine[]): Promise<void>; dropMarks(): void };
  /** Whether this conversation is the work of a trigger of a group, which runs confined as a turn of that group does. */
  confinedOf(threadId: string): boolean;
  /** The write_first tool, for one turn, and whether the bot may list it in this conversation. */
  writeFirst(turn: WriteFirstTurn): RouteHandler;
  listsWriteFirst(bot: BotRecord, threadId: string, automation?: string): boolean | "templates";
  takesTemplates(botId: string, person: string, automation: string): boolean;
  /** Whether the turn there answers a conversation of a messenger (host/held-actions.ts). */
  answersThere(threadId: string): boolean;
  /** An operator passes on who writes in one of these conversations, the last that a messenger's came in. */
  transfer(person: string, botId: string, threads: readonly string[], to: string, summary?: boolean): Transferred;
  /** The answer to a question of a transfer; null when the card is none. */
  passAnswered(args: Parameters<MessengerTransfer["answered"]>[0] & { auth: RequestAuth }): ReturnType<MessengerTransfer["answered"]> | ReturnType<MessengerOrder["answer"]>;
  /** For the turns of outside contacts (turn-actor.ts, mandate.ts): whose they are, and what they may do. */
  /** Whether this is of someone outside answered only about a matter (messenger-matter.ts). */
  matterOnly(threadId: string): boolean;
  matterLines: ReturnType<typeof createMatterTurns>;
  contactOf: NonNullable<TurnRecords["contactOf"]>;
  /** Where answers go out by a messenger (host/line-front.ts), one for each kind of connection. */
  ways: NonNullable<LineFrontDeps["messengers"]> & Pick<NonNullable<LineAccessHostDeps["messengers"]>, "readsDown">;
  /** For what ends quiet sessions of work (line-idle.ts): whether something of the line's waits to come in or to leave, and
   * after how long with nothing said a session of it ends. */
  quiet: { waits(line: Line): boolean; idleHours(line: Line): IdleHours };
  responsible(link: string): string | undefined;
  standing: NonNullable<MandateDeps["standing"]>;
}

/** Tables and cards become something else on the way out (messengers/convert.ts, asks.ts). */
const ROUTES = kinds.map((kind) => ({ channel: kind, supports: { table: false, card: false, attachment: Object.values(driverOf(kind)!.can.media.out).some((most) => most > 0) } }));

const NOT_WORKING: RouteHandler = async ({ res, path, json }) => (/^\/api\/(?:me\/)?messengers(?:\/|$)/.test(path) ? json(res, 503, userError("serverError.messengers.unavailable")) : PASS);

export function createMessengerHost(deps: MessengerHostDeps): MessengerHost {
  const { identity: { people, messengers, messengerGroups, messengerTriggers, messengerPeople, serverName, sensitive, org }, identity, store } = deps;
  const idOf = (key: string) => people.byKey(key)?.id ?? null, nameOf = (botId: string) => store.bot(botId)?.name ?? null;
  const ownBotOf = (personId: string) => { const key = personKeyOf(personId); return store.bots.find((bot) => bot.defaultBot?.person === key)?.id ?? null; };
  const uses = (personId: string, botId: string) => atLeast(deps.level(personKeyOf(personId), botId), "chat");
  const languageOf = (personId?: string) => deps.personLanguage(personId === undefined ? undefined : personKeyOf(personId));

  messengers.judgeWith({
    bot(botId) {
      const bot = store.bot(botId);
      if (!bot) return null;
      const owner = bot.defaultBot?.person ?? botOwner(bot);
      return { name: bot.name, owner: owner === null ? null : idOf(owner), own: bot.defaultBot?.person !== undefined };
    },
    ownBotOf,
    gaps: (kind) => { const driver = driverOf(kind); return driver && permissionGaps(driver.can); },
  });

  const idleHours = ({ source, bot }: Line): IdleHours => messengers.linkFor(source, bot)?.idleHours ?? DEFAULT_IDLE_HOURS;

  let db: ReturnType<typeof openMessengers>;
  try { db = openMessengers(deps.dataDir); }
  catch (error) {
    console.error(`messengers: not started. ${error instanceof Error ? error.message : String(error)}`);
    return { routes: NOT_WORKING, queues: null, door: closedDoor, start() {}, async stop() {}, release() {}, turnStarted() {}, answerEnded() {}, apart: () => "", matterOnly: () => true, matterLines: (_threadId, lines) => lines, heard: (_threadId, text) => text, turnSettled() {}, workLost() {}, reported() {}, noteLanded() {}, botGone(botId, name) { messengers.botGone(botId, name); }, sessionEnded() {}, operatorWrote() {}, groupTurn: { began() {} }, groupTool: () => async () => PASS, tool: () => async () => PASS, listsTool: () => false, confinedOf: (threadId) => openedByTrigger(store, threadId), writeFirst: () => async () => PASS, listsWriteFirst: () => false, triggerWork: { lines: () => [], erase: async () => {}, dropMarks: () => {} }, takesTemplates: () => false, answersThere: () => false, leftWho: () => null, transfer: () => ({ ok: false, why: "not-here" }), passAnswered: () => null,
      ways: { routes: ROUTES, cameBy: () => null, files: () => false, outOf: (_threadId, message) => (isReply(message) ? { is: "failed", why: "unreadable" } : null), isOut: () => false, barred: () => null }, contactOf: (threadId) => (isContactThread(store, threadId) ? { person: null } : undefined), quiet: { waits: ({ origin }) => origin === "contact", idleHours }, responsible: () => undefined, standing: () => undefined };
  }

  const ofChannel = (channel: MessengerRef) => {
    const driver = driverOf(channel.kind);
    if (!driver) throw new Error(`There is no connection of the kind ${channel.kind}.`);
    const address = supervisor.addressOf(channel.id);
    return { can: driver.can, ...serviceOf(driver, address === null ? channel : { ...channel, address }, serverName) };
  };
  const service = (id: string) => {
    const channel = messengers.channel(id);
    if (!channel) throw new Error("There is no such channel.");
    return ofChannel(channel);
  };
  function tell(personId: string, title: ServerLineKey, text: ServerLineKey, channel: string, more: Record<string, string> = {}): void {
    const key = personKeyOf(personId), language = deps.personLanguage(key);
    deps.inbox().deliver(key, { kind: "notice", from: { name: "DmzBot" }, notify: "incident", title: serverLine(language, title), text: serverLine(language, text, { channel, ...more }) });
  }
  const signedIn = createAccounts(db);
  const accounts = messengerPeople({
    ...db, messengers, service: ofChannel, uses, accounts: signedIn,
    tell: (personId, { channel }) => tell(personId, "server.messengers.linkedTitle", "server.messengers.linkedNotice", channel),
    ask: (personId, { channel, how }) => tell(personId, "server.messengers.confirmTitle", how === "again" ? "server.messengers.confirmAgainNotice" : "server.messengers.confirmNotice", channel),
    untell: (personId, { channel, channels }) => tell(personId, "server.messengers.unlinkedTitle", "server.messengers.unlinkedNotice", channel, { channels: channels.join(", ") }),
    // What they asked for in a group and still waits for their yes (2026-12-27-96).
    unlinked: (personId, channel) => groupTurns.letGo({ channel, person: personId }),
    give: giveConversation(db),
    renamed: (channel, toRef) => { rename.answered(channel, toRef); },
    contactsAmong: (channel, refs) => new Set(db.db.prepare("SELECT ref FROM contacts WHERE channel = ? AND ref IN (SELECT value FROM json_each(?))").all(channel, JSON.stringify(refs)).map((row) => String(row.ref))),
  });
  /** On a channel of someone's own, nobody but them. */
  const usesInGroup = (channel: string, personId: string, bot: string): boolean => {
    const owner = messengers.channel(channel)?.owner;
    return owner !== undefined && (owner === null || owner === personId) && messengers.linkFor(channel, bot, personId) !== null && uses(personId, bot);
  };
  const strangers = createMessengerMandate({ messengers, authority: deps.authority, db: db.db });
  /** Whoever answers for a conversation of a contact: whose the channel is, who lets it answer the unknown, or whose the bot is. */
  const answersForContact = (channel: string, botId: string): string | null => {
    const owner = messengers.channel(channel)?.owner, link = messengers.linkFor(channel, botId), bot = store.bot(botId);
    return (owner ? personKeyOf(owner) : link && strangers.responsible(link.id)) || (bot && (bot.defaultBot?.person ?? botOwner(bot))) || null;
  };
  const zoneOf = (person: string | null): string | undefined => (person === null ? undefined : deps.zone?.(person));
  const contacts = createMessengerContact({ zone: (channel, botId) => zoneOf(answersForContact(channel, botId)), db: db.db, store, lines: deps.lines, endSession: deps.endSession, busy: deps.busy, dropFiles: deps.dropFiles, deleteTasks: deps.deleteTasks, passedOn: deps.passedOn, channelName: (channel) => messengers.channel(channel)?.name ?? null, stopped: (thread) => deps.own?.askedToStop?.(thread, true), nameOf: (id, sealed) => openSender(db, "contact", id, sealed)?.name ?? null });
  deps.own?.namedBy?.(contacts.contactName);
  const personOf = accounts.speaks, trace = createTrace(db), owners = createOwners(db);
  const outage = createMessengerOutage({ inbox: deps.inbox, channels: messengers, language: deps.personLanguage });
  const blocks = createBlocks(db, (id) => {
    const channel = messengers.channel(id);
    if (!channel) throw new Error("There is no such channel.");
    return reachOf(channel, driverOf(channel.kind)?.can.service);
  });
  // Security: of who it was, only the id the server gave the contact: no name, phone or words.
  blocks.onWish((wish, channel, contact) => identity.recordAudit({ actor: "system", event: wish === "asked" ? "agents.messenger-stop-asked" : "agents.messenger-stop-returned", details: { ...channelNamed(messengers.channel(channel) ?? { id: channel, name: "" }), ...(contact === null ? {} : { contact }) } }));
  const starting = createMessengerStarts({
    dataDir: deps.dataDir, store: db, channels: messengers, inbox: deps.inbox, language: deps.personLanguage, botName: nameOf, idOf, recordAudit: identity.recordAudit,
    resumed(channel) { for (const id of channel === null ? messengers.channels().map((one) => one.id) : [channel]) outbox.changed(id); },
  });
  const matters = createMatters(db, (out) => { outbox.cancel(out); });
  const gate = createGate({ store: db, blocks, messengers, service, personOf, accountBefore: signedIn.before, startWaits: starting.limits.waits, groups: messengerGroups, uses, initiative: (group, written) => groups.mayLeaveFirst(group, written), matter: matters.answers });
  const templates = createTemplateCatalog({ connectionOf: (channel) => supervisor.connectionOf(channel), chosenOf: messengers.templatesOf });
  const outbox = createOutbox({
    store: db, gate, service, connectionOf: (channel) => supervisor.connectionOf(channel), signatureOf: (channel, bot) => signatureOf({ messengers, nameOf }, channel, bot),
    // Security: a contact has no way into the web, so they are never told where it is.
    webOf: ({ person }) => (person === undefined ? null : deps.publicUrl()),
    fileOf(ref) {
      const found = openStoredFile(ref);
      return found && (() => found.stream());
    },
    voiceOf: voiceNoteOf, language: languageOf,
    reminderOf: async (channel) => (await templates.usableOn(channel)).find((one) => one.reminder) ?? null,
    mayUse: async (channel, { name, language }) => (await templates.usableOn(channel)).some((one) => one.name === name && one.language === language),
  });
  const keeps = (key: string, bot: string) => deps.level(key, bot) === "edit" || identity.botOperators.isOperator(bot, personOperator(key));
  const ownerOfOwn = (bot: string) => store.bot(bot)?.defaultBot?.person ?? null, personName = (key: string) => people.byKey(key)?.name ?? null;
  const channelOwner = (channel: string) => { const owner = messengers.channel(channel)?.owner; return owner ? personKeyOf(owner) : null; };
  const introduce = createIntroduction({
    db: db.db, ownerOf: ownerOfOwn, channelOwner, chosen: (person) => deps.introductions.read(person).introduction, botName: nameOf, personName, organization: serverName,
    say: (key, vars) => serverLine(languageOf(), key, vars),
  });
  const starts = createStarts({
    store: db, limits: starting.limits, gate, service, enqueue: outbox.enqueue, join: outbox.join, onOutcome: outbox.onOutcome, record: starting.record, stopped: starting.stopped, introduce,
    keeps,
  });
  const notify = createMessengerNotify({ ...deps.preferences, placesOf: toldPlacesOf(db.db, { channels: messengers.channels, serves: (channel, bot, personId) => messengers.linkFor(channel, bot, personId) !== null, spaceOf: (channel) => service(channel).space, refsOf: accounts.refsOf }), start: starts.start, answer: outbox.enqueue });
  const fileAt = (path: string) => { const ref = basename(path), found = openStoredFile(ref); return found && { ref, bytes: found.size }; };
  /** Beside the web, where it is already. Why it stayed there is told once, until one goes. */
  function tellUser(bot: BotRecord, threadId: string, line: Message, origin: Told["origin"], files: readonly Message[] = [line], key = deps.mainOf(threadId, bot), wrote?: { conversation: string; person: string }): void {
    const id = key === null ? null : idOf(key), text = line.text?.trim();
    if (key === null || id === null || !text) return;
    const done = notify({ bot: bot.id, person: { key, id }, origin, text, files: outFiles(files, fileAt), from: { thread: threadId, message: line.id }, ...(wrote?.person === id ? { wrote: wrote.conversation } : {}) }), about = `messenger-notify:${key}:${bot.id}`;
    if (done.is === "going") deps.inbox().over(about);
    if (done.is !== "kept") return;
    const words = deps.personLanguage(key), named = { bot: bot.name, channel: messengers.channels().find(({ kind, on }) => on && kind === done.channel)?.name ?? done.channel };
    deps.inbox().tellOnce(key, about, { kind: "notice", from: { name: "DmzBot" }, notify: "mention", title: serverLine(words, "server.messengers.notToldTitle", named), text: serverLine(words, WHY_KEPT[done.why] ?? "server.messengers.notToldRule", named) });
  }
  const notices = createNotices({ enqueue: outbox.enqueue, personIn: gate.personIn, language: languageOf });
  const linkOf = ({ channel, bot, who }: WithFiles) => messengers.linkFor(channel, bot, who && "person" in who ? who.person : undefined);
  const media = createMedia({
    store: db, limits: (channel) => service(channel).can.media.in, save: keepIncoming, remove: deleteAttachments,
    allowed: (item) => linkOf(item)?.permissions.includes("media") === true && !permissionGaps(service(item.channel).can).media,
    media(channel) { const connection = supervisor.connectionOf(channel); return connection && ((ref, to) => connection.media(ref, to)); },
    async hear(file) { const hearing = deps.hearing(); return hearing === "over-limit" ? { unheard: hearing } : await hear(file, hearing); },
    // In a group the bot says so itself, to whoever sent it.
    tell: (conversation, bot) => { if (!trace.isGroup(conversation)) notices.work(conversation, bot, "noFiles"); },
  });
  const callers = createGroupCallers(db);
  const groupLeaves = createGroupLeaves({ store: db, leave: (channel, id) => supervisor.leave(channel, id), left: (channel, id) => { groups.leftBehind(channel, id); } });
  const groups = createMessengerGroupHost({
    zone: (conversation) => { const responsible = messengerGroups.responsibleOf(conversation); return zoneOf(responsible === null ? null : personKeyOf(responsible)); },
    store: db, callers, limited: (id) => { const state = supervisor.stateOf(id); return state.is === "on" && state.limited !== undefined; }, declaresAll: (id) => service(id).can.groupReads === "all", enqueue: outbox.enqueue, onOutcome: outbox.onOutcome, talks: store, lines: deps.lines, busy: deps.busy, groups: messengerGroups, channel: messengers.channel, nameOf, confines: deps.confines, connects: deps.connects,
    publicUrl: deps.publicUrl, uses: usesInGroup, leaves: (channel, id) => supervisor.leave(channel, id), connected: (channel) => supervisor.connectionOf(channel) !== null, leavesLater: (channel, id) => { groupLeaves.add(channel, id); }, stays: (channel, id) => groupLeaves.cancel(channel, id),
    async lists(channel) {
      const connection = supervisor.connectionOf(channel);
      if (!connection) throw new MessengerError("off");
      if (!connection.groups) throw new MessengerError("kind");
      return connection.groups();
    },
    inbox: deps.inbox, language: deps.personLanguage, threadLanguage: deps.threadLanguage, emailOf: (id) => people.byKey(personKeyOf(id))?.email ?? null, send: deps.send, readOutside: (threadId) => deps.markRead(threadId, { kind: "messenger" }),
    dataDir: deps.dataDir, rewriteQueued: rewriteQueuedMessages,
    queued(bot, threadId) { let some = false; deps.takeQueued(bot, threadId, () => { some = true; return null; }); return some; },
    files: media.take, drop: media.drop, waits: (conversation, bot) => notices.work(conversation, bot, "waits"), failed: (conversation, bot) => notices.work(conversation, bot, "failed"),
    over: (thread) => { groupTurns.letGo({ thread }); }, taken: deps.taken, changed(out) { if (out !== undefined) outbox.changed(out); studioChanged(); },
    // The queue first, or the next of it would begin as the turn ends.
    async stop(bot, thread) { dropQueuedMessages(thread); if (deps.busy(bot, thread)) await deps.stopTurn(bot, thread); },
  });
  const person = createMessengerPerson({
    store, send: deps.send, queued: (botId, threadId, sendId) => Boolean(deps.queued(botId, threadId, sendId)), answeredLine: trace.lineOf,
    person(key) { const found = people.byKey(key); return found?.state === "active" ? { name: found.name, email: found.email } : null; },
    conversation(key, botId) { const bot = store.bot(botId); return bot ? deps.conversation(key, bot) : null; },
    quotable: (item, quoted) => matter.quotable(item, quoted),
    inheritRead: (threadId, sources) => { for (const source of sources) deps.markRead(threadId, source); },
    readOutside: (threadId) => deps.markRead(threadId, { kind: "messenger" }),
    nameOf, result: (by, bot, text, failed) => contacts.result(nameOf(by) ?? "", deps.tells(by, bot) ? text : null, failed),
    contact({ channel, conversation, bot, link, who, messages }) {
      const by = "contact" in who ? (strangers.takes(link) ? strangers.responsible(link) : matter.by(conversation, bot, link)) : null;
      if (by === null || !("contact" in who)) return null;
      const passed = messages.find((message) => message.passed?.what === "message")?.passed;
      // Done already, unless the server stopped between the two.
      if (passed) contacts.handOver(channel, who.contact, passed.by, bot, { bot: passed.by });
      const threadId = contacts.contactThread(channel, bot, who.contact), email = people.byKey(by)?.email;
      return { threadId, trigger: { kind: "routine", label: messengers.channel(channel)?.name, ...(email ? { email } : {}) }, framed: (text) => [matter.note(conversation, bot, link), contacts.framed(threadId, channel, text)].filter(Boolean).join("\n\n") };
    },
    waits: (conversation, bot) => notices.work(conversation, bot, "waits"), failed: (conversation, bot) => notices.work(conversation, bot, "failed"),
    language: deps.threadLanguage, files: media.take, drop: media.drop,
    startButton: (channel) => messengers.channel(channel)?.kind === MESSENGER_KIND.telegram,
    still: (item) => linkOf(item)?.id === item.link && ("person" in item.who ? uses(item.who.person, item.bot) : strangers.takes(item.link) || matter.by(item.conversation, item.bot, item.link) !== null),
  });
  const groupTurns = createGroupTurns({
    ...deps.calls, callers, of: groups.of, groupOf: groups.groupOf, nameOf: groups.nameOf, groups: messengerGroups, connects: deps.connects, store, language: deps.personLanguage, send: deps.send,
    // The triggers are put together below, and no turn begins before they are.
    trigger: { of: (threadId) => triggers.groupWork.of(threadId), mandate: (turn, what) => triggers.groupWork.mandate(turn, what) },
    bot: (id) => store.bot(id) ?? undefined, channelName: (channel) => messengers.channel(channel)?.name ?? null,
    mayUse: (channel, personId, bot) => accounts.speakingFor(channel, personId).length > 0 && usesInGroup(channel, personId, bot),
    directIn: (channel, bot, personId) => directWith(db.db, channel, bot, accounts.speakingFor(channel, personId)),
    conversation(personId, botId) { const bot = store.bot(botId); return bot ? deps.conversation(personKeyOf(personId), bot) : null; },
    personOf(auth) { const key = auth.kind === "session" ? personKey(auth.session) : null, id = key === null ? null : idOf(key); return key === null || id === null ? null : { key, id }; },
    nameOfPerson: (id) => people.byKey(personKeyOf(id))?.name ?? null,
    tell: (personId, item) => { deps.inbox().deliver(personKeyOf(personId), { kind: "notice", from: { name: "DmzBot" }, notify: "incident", ...item }); },
  });
  const asks = createMessengerAsks({
    aside: groupTurns.aside,
    asks: createAsks(db), store, conversationOf: trace.conversationOf, personId: idOf, alreadyOut: trace.alreadyOut, sentAt: trace.sentAt, receivedAt: trace.receivedAt, answeredLine: trace.lineOf,
    enqueue: outbox.enqueue, onOutcome: outbox.onOutcome, ...deps.cards, publicUrl: deps.publicUrl, language: languageOf,
  });
  /** Security: by the server alone, and as the web reads the same word (host/person-stop.ts). */
  function meant(conversation: string, owner: string | null, personId: string, text: string): "answer" | "work" | null {
    if (asks.offers(conversation, personId, text)) return "answer";
    const bot = owner === null || !isStopCommand(text) ? null : store.bot(owner), threadId = bot && deps.conversation(personKeyOf(personId), bot);
    return bot && threadId && deps.stoppable(bot.id, threadId) ? "work" : null;
  }
  const say = (person: string | null, key: ServerLineKey, vars?: Record<string, string>) => serverLine(deps.personLanguage(person ?? undefined), key, vars);
  const matter = createMessengerMatter({
    matters, of: contacts.of, linkFor: (channel, bot) => messengers.linkFor(channel, bot), takes: strangers.takes, say,
    ask: ({ conversation, bot, answering, choices }) => { outbox.enqueue({ conversation, purpose: "question", bot, answering, choices, text: say(null, "server.messengers.matterWhich") }); },
    conversationOf: (threadId) => reply.answered(threadId)?.conversation ?? null, lines: (threadId) => store.activePath(threadId),
    words: (threadId) => contacts.unframed(store.activePath(threadId).findLast(({ role }) => role === "user")?.text ?? ""),
    mark: (threadId, name) => { store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name, ok: true } }); },
    repliesSince: (conversation, bot, since) => Number(db.db.prepare("SELECT count(*) AS n FROM outbox WHERE conversation = ? AND bot = ? AND purpose = 'reply' AND created_at > ?").get(conversation, bot, since)!.n),
    contactName(conversation) {
      const row = db.db.prepare("SELECT k.id, k.sealed FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(conversation);
      return (row && openSender(db, "contact", String(row.id), row.sealed as Uint8Array)?.name) || "?";
    },
    // Security: what someone outside said reaches who asked as something read from outside, quoted, and starts no turn.
    tell({ person, thread, bot, contact, title, text, quote }) {
      const known = store.botByThread(thread);
      if (known?.id !== bot) return false;
      const quoted = (quote ?? "").split("\n").filter(Boolean).map((line) => `> ${line}`).join("\n");
      const said = store.appendMessage(thread, { role: "bot", kind: "text", text: [say(person, "server.messengers.matterReport", { contact, title, text }), quoted].filter(Boolean).join("\n\n") });
      deps.markRead(thread, { kind: "messenger" });
      // Who asked is told also where they prefer, whichever of their conversations they asked in.
      try { tellUser(known, thread, said, { way: "order", person }, [said], person); }
      catch (error) { console.error(`messengers: a report was not told (${error instanceof Error ? error.name : "unknown"})`); }
      return true;
    },
  });
  // Only a bot whose engine runs a turn with nothing of its own is held to a matter.
  const attends = createAttend({ messengers, uses, nameOf, matter: (conversation, bot) => deps.confines(bot) && matters.openOf(conversation, bot).length > 0 });
  const deliver = async (item: Received) => {
    for (const part of matter.parts(item)) {
      const opens = matter.choose(part), left = opens && await asks.take(opens);
      if (left) await person.deliver(left);
      if (opens) matter.delivered(opens);
    }
  };
  const triggerLines = createTriggerLines({ lines: deps.lines, bots: () => store.bots, refOf: db.refOf });
  const dropMarks = () => dropGoneMarks({ db: db.db, registry: deps.lines.registry(), dataDir: deps.dataDir });
  const invites = createInvites({ store: db, people: accounts });
  const triggers = createTriggerHost({
    store: db, triggers: messengerTriggers, messengers, authority: deps.authority, audit: identity.recordAudit, mandates: deps.mandates, edits: (personId, bot) => deps.level(personKeyOf(personId), bot) === "edit",
    work: { runs: deps.runs, lines: deps.lines, store, kept: deps.kept, zone: deps.zone }, notice: outage, personName: (id) => people.byKey(personKeyOf(id))?.name ?? null, groupName: groups.nameOf, groupMode: (id) => messengerGroups.group(id)?.mode ?? undefined,
    people: { spaceOf: (channel) => service(channel).space, personOf, uses: usesInGroup, ours: signedIn.ours },
    news: { deliver: (to, item) => deps.inbox().deliver(to, item), language: deps.personLanguage, isActive: (key) => people.byKey(key)?.state === "active", botName: nameOf },
    confines: deps.confines, mandate: deps.mandate, singleLine: deps.singleLine, teamwork: deps.teamwork,
    speech: {
      speak: (group, bot, text) => groups.speak(group, bot, text),
      marks: (group) => messengerGroups.group(group)?.tools ?? [], connects: deps.connects, ownTools: deps.ownTools && (({ botId, threadId }) => deps.ownTools!(botId, threadId)),
      classOf: (connection, tool, call) => mcpCallClass(connection, tool, { readOnlyHint: call.readOnlyHint === true }, deps.calls.savedClass(connection, tool)),
    },
  });
  const messagesLeft = createMessengerMessagesLeft({ store: db, block: (channel, contact, by) => outside.block(channel, contact, "admin", by), channels: messengers, inbox: deps.inbox, language: deps.personLanguage, quietUntil: (person, at) => deps.preferences?.quietUntil(person, at) ?? null,
    onOutcome: outbox.onOutcome, hearVoice: createLeftVoice({ dir: join(deps.dataDir, "messenger-left-voice"), max: (channel) => service(channel).can.media.in.voice, media(channel) { const connection = supervisor.connectionOf(channel); return connection && ((ref, to) => connection.media(ref, to)); }, async hear(file, tmp) { const hearing = deps.hearing(); return hearing === "over-limit" ? { unheard: hearing } : await hear(file, hearing, { tmp }); } }),
    openLine(channel, bot, contact, words) { const thread = contacts.contactThread(channel, bot, contact); store.appendMessage(thread, { role: "user", kind: "text", text: contacts.framed(thread, channel, words) }); },
  });
  const leftDoor = createLeftDoor({
    left: messagesLeft, botByThread: (threadId) => store.botByThread(threadId), notOwn: (threadId) => groups.of(threadId) !== null || contacts.has(threadId), mainOf: (threadId, bot) => deps.mainOf(threadId, bot), idOf,
    originOf: (turn) => deps.originOf(turn), markRead: (threadId) => deps.markRead(threadId, { kind: "messenger" }),
  });
  const intake = createIntake({
    leave: messagesLeft.leave, hearLeft: messagesLeft.voice,
    leaves: groupLeaves,
    store: db, blocks, service, personOf, brought: invites.brought, waitsForYes: accounts.waitsForYes, askAgain: accounts.askAgain, renamed: (channel, from, to) => { rename.renamed(channel, from, to); }, deliver, wrote: (conversation) => { outbox.release(conversation, "window"); }, notice: notices.say, unwanted: media.drop, meant,
    untold: (bot, channel) => identity.recordAudit({ actor: "system", event: "agents.messenger-result-untold", details: { ...channelNamed(messengers.channel(channel) ?? { id: channel, name: "" }), bot: nameOf(bot) ?? bot, botId: bot } }),
    ended: (channel, contact) => contacts.end(channel, contact, null), groups: groups.hooks, triggers: triggers.heard,
    attends(conversation, personId, text) {
      if (personId !== null) deps.ensureOwn(personKeyOf(personId));
      const answer = attends(conversation, personId, text);
      // Whoever opened the link may not have it open now.
      return "as" in answer && answer.as === "contact" && !answer.matter && !strangers.takes(answer.link) ? { refuse: "strangers" } : answer;
    },
  });
  const rename = createRename({ store: db, spaceOf: (channel) => service(channel).space, people: accounts, outbox, wake: intake.wake });
  const calls = createCalls({ store: db, channel: (id) => messengers.channel(id), kinds, driverOf, connectionOf: (id) => supervisor.connectionOf(id), receiver: deps.receiver });
  const supervisor = createSupervisor({
    store: db, channels: messengers, driverOf, receive: intake.receive, keeps: intake.keeps, callAt: calls.addressOf, mayResend: gate.mayResend, notDelivered: outbox.notDelivered, changed: (channel) => { outbox.changed(channel); studioChanged(); void groupLeaves.settle(channel); }, out: triggers.out, over: triggers.over,
    connected: (channel, by) => messengers.connected(by, channel),
    accountChanged(id, actor) {
      identity.recordAudit({ actor, event: "agents.messenger-account-changed", details: channelNamed(messengers.channel(id) ?? { id, name: "" }) });
      // It is said inside a transaction, which the emptying has of its own.
      groupLeaves.clear(id);
      for (const group of groups.accountChanged(id)) queueMicrotask(() => { intake.empty(group); });
    },
    bannedSessionEnded: (id) => identity.recordAudit({ actor: "system", event: "agents.messenger-banned", details: channelNamed(messengers.channel(id) ?? { id, name: "" }) }),
  });
  const reply = createMessengerReply({
    // What came of a call in a group is told there by a turn that no message began.
    store, conversationOf: (key) => callers.answeredIn(key, trace.conversationOf(key)), quotesOf: (key) => callers.of(key)?.quotes, answeredInGroup: (conversation, text) => groups.answered(conversation, text), personId: idOf, contact: contacts.has, alreadyOut: trace.alreadyOut, saidSince: trace.saidSince, repliedSince: trace.repliedSince, enqueue: (item) => { if (item.from) matter.sent(item.from.thread, item.bot!, item.from.message); return outbox.enqueue(item); }, say: notices.work, ownerOf: (conversation) => (trace.isGroup(conversation) ? undefined : owners.ownerOf(conversation)),
    instead: (threadId, bot) => (contacts.has(threadId) ? matter.instead(threadId, bot) : undefined),
    own: createOwnStart({ demands: deps.own, live: (threadId) => deps.wokenFor(threadId) !== null, start: starts.start }),
    undone: deps.undone, finished(conversation, key, bot, text, failed) { if (owners.finished(conversation, key, bot, text, failed)) intake.wake(conversation); },
    file: fileAt,
  });
  const typing = createTyping({
    answered: reply.answered, place: placesOf(db, callers), receivedAt: trace.receivedAt, mayLeave: gate.mayLeave, connectionOf: supervisor.connectionOf, running: deps.running,
    waits: (threadId) => waitsNow(store.activePath(threadId)),
  });
  const transfers = createMessengerTransfer({
    owners, conversationOf: trace.conversationOf, placeOf: trace.placeOf, messengers, attends, takesStrangers: strangers.takes, nameOf, personId: idOf, store, contacts,
    personal: (bot) => store.bot(bot)?.defaultBot?.person !== undefined, heldBy: deps.heldBy, giveBack: deps.giveBack, readOf: deps.readOf, wake: (conversation) => intake.wake(conversation), language: languageOf,
    takeQueued: (bot, threadId) => deps.takeQueued(bot, threadId, ({ sendId, text }) => { const key = messengerKeyOf(sendId); return key === null ? null : { key, text }; }),
    putOnRecord: (by, channel, from, to) => identity.recordAudit({
      actor: "person" in by ? idOf(by.person) ?? "system" : "system", event: "agents.messenger-transferred",
      details: { ...channelNamed(messengers.channel(channel) ?? { id: channel, name: "" }), bot: nameOf(from) ?? from, botId: from, to: nameOf(to) ?? to, toId: to },
    }),
  });
  /** Contacts who asked a bot for no more, whose session ends once the turn that heard it does. */
  const ending = new Map<string, { channel: string; contact: string }>();
  function stopMessages(threadId: string, botId: string): boolean {
    const from = transfers.answering(threadId, botId), place = from && trace.placeOf(from.conversation);
    if (!from || !place) return false;
    // As if they had typed it, so what answers that message does not leave but for the server's own word.
    if (blocks.block(place.channel, place.contact, "asked", null, trace.receivedAt(from.key) ?? undefined)) notices.say(from.conversation, "stopped");
    if (contacts.has(threadId)) ending.set(threadId, place);
    return true;
  }
  const contactsOutside = createContacts({
    store: db, blocks, unwanted: media.drop, end: (channel, contact, by) => contacts.end(channel, contact, personKeyOf(by)), erase: (channel, ref, by) => contacts.erase(channel, ref, personKeyOf(by)),
    record: (actor, event, id) => identity.recordAudit({ actor, event, details: channelNamed(messengers.channel(id) ?? { id, name: "" }) }),
  });
  const outside = { ...contactsOutside, async forgetContact(by: string, contact: string): Promise<void> { await contactsOutside.forgetContact(by, contact); ordered.forgotten(contact); } };
  const mine = createMyMessengersRoutes({ ...accounts, blocks, sensitive });
  const viewsOf = groupViews({ groups: messengerGroups, found: groups.found, person: (id) => people.byKey(personKeyOf(id))?.name ?? null });
  const shared = createMessengerRoutes({
    groups: { botsFor: messengerGroups.botsFor, views: viewsOf, listed: groups.listed }, triggers: triggers.viewsOf, callAt: calls.addressOf, publicAddress: calls.public, messengers, connections: supervisor, registry: { kinds, driverOf }, store: db, templates, blocks, starting, transaction: org.transaction, people: accounts, bindByHand: invites.bindByHand, ...outside,
    names: { bot: nameOf, person: (id) => people.byKey(personKeyOf(id))?.name ?? null, byKey: (key) => people.byKey(key)?.name ?? null }, seesBot: deps.seesBot, personByKey: (auth, me, key) => { const found = people.byKey(key); return found && seesPerson(org.read(), auth, me, found.id) ? found.id : null; }, language: languageOf, changed: studioChanged,
  });
  /** The server may have stopped between the end of a turn and its answer being on its way. One at a time, with room for
   * everything else that a server just started has to do. */
  let stopping = false;
  async function takeUpAnswers(): Promise<void> {
    const direct = trace.lately().map(({ conversation, channel, contact, bot }) => ({ bot, thread(known: BotRecord) { const personId = gate.personIn(conversation); return personId === null ? contacts.openThread(channel, bot, contact) : deps.conversation(personKeyOf(personId), known); } }));
    const inGroups = trace.latelyInGroups().flatMap((group) => messengerGroups.group(group)?.bots.map((bot) => ({ bot, thread: () => groups.openThread(group, bot) })) ?? []);
    for (const { bot: botId, thread } of [...direct, ...inGroups]) {
      await new Promise((resolve) => { setImmediate(resolve); });
      if (stopping) return;
      try {
        const bot = store.bot(botId), threadId = bot && thread(bot);
        if (bot && threadId) reply.takeUp(bot, threadId);
      } catch (error) { console.error(`messengers: an answer from before the restart was not looked for (${error instanceof Error ? error.name : "unknown"})`); }
    }
  }
  const ordered = createOrderHost({ introduce, automation: deps.automation, restored: starting.heldAfterRestore, dataDir: deps.dataDir,
    introductionNeeded(bot, person, channel) {
      if ((channelOwner(channel) ?? ownerOfOwn(bot)) !== person) return null;
      const known = deps.introductions.read(person);
      if (known.introduction !== undefined || known.introductionAsked) return null;
      deps.introductions.asked(person);
      return personName(person) ?? "";
    },
    store, db, messengers, service, findIn: finderOf(supervisor.connectionOf), registersByPhone: byPhoneOf(supervisor.connectionOf), templatesOn: templates.usableOn, blocks, limits: starting.limits, start: starts.start, onOutcome: outbox.onOutcome, cancel: outbox.cancel, originOf: deps.originOf, readOf: deps.readOf, language: deps.personLanguage,
    personAt: personOf, idOf: (key) => (people.byKey(key)?.state === "active" ? idOf(key) : null), uses: (key, bot) => atLeast(deps.level(key, bot), "chat"), keeps,
    taken: (channel, bot, contact) => contacts.held(channel, bot, contact, deps.heldBy),
    personOf: (auth) => (auth.kind === "session" ? personKey(auth.session) : null),
    toUser({ person: id, bot: botId, text, origin }) {
      const bot = store.bot(botId), threadId = bot && uses(id, botId) ? deps.conversation(personKeyOf(id), bot) : null;
      if (!bot || threadId === null) return false;
      tellUser(bot, threadId, store.appendMessage(threadId, { role: "bot", kind: "text", text }), origin);
      return true;
    },
  });
  const operator = createMessengerOperator({ store, conversationOf: trace.conversationOf, personId: idOf, contact: contacts.has, groupOf: groups.groupOf, enqueue: outbox.enqueue, language: languageOf, leftAs: trace.leftAs });
  const begin = createOperatorStart({ store: db, gate, blocks, enqueue: outbox.enqueue, limits: starting.limits, start: starts.start, contactThread: contacts.contactThread, language: languageOf });
  const deaf = [onWorkWaiting(({ thread }) => { person.workWaits(thread); groups.workWaits(thread); }), store.onChange(asks.changed)];

  return {
    queues: db,
    door: calls.door,
    async routes(context) {
      const answered = await mine(context);
      return answered === PASS ? shared(context) : answered;
    },
    studio: {
      triggers: { ...triggers.family, viewsOf: triggers.viewsOf }, groups: viewsOf, grouped: { groups: messengerGroups, connectionView: deps.connectionView, leave: groups.leave, offline: groups.offline, readsAll: groups.readsAll, forget: createGroupForget({ store: db, groups: messengerGroups, leave: groups.leave, later: groups.later, out: groups.gone, empty: intake.empty, erase: async (group, by) => { const worked = triggerLines.ofGroup(group), found = [...groups.linesOf(group), ...worked]; triggers.forgetPlace(group); await createLineEnding(deps).erase(deps.lines.registry()!, found, personKeyOf(by)); for (const { line } of worked) await deps.forgetLearned(line); dropMarks(); } }), present: groups.present, regrouped: supervisor.regroup, list: groups.listed, keep: groups.meet, group: groups.nameOf },
      accounts,
      phones: createRegistration({ store: db, spaceOf: (channel) => service(channel).space, connectionOf: supervisor.connectionOf, record: (actor, id) => identity.recordAudit({ actor, event: "agents.messenger-contact-registered", details: channelNamed(messengers.channel(id) ?? { id, name: "" }) }) }),
      messengers, unreachable: (kind) => Boolean(driverOf(kind)?.can.needsPublicAddress) && !calls.public(), offered: templates.listed, held: heldBy(db), disconnect: supervisor.disconnect, starting: { ...starting, held: starting.limits.held }, stateOf: (channel) => supervisor.stateOf(channel).is,
      gaps(kind) { const driver = driverOf(kind); return driver ? permissionGaps(driver.can) : {}; },
      ownerOf(botId, reading) { const bot = store.bot(botId), owner = bot && (bot.defaultBot?.person ?? botOwner(bot)); return owner ? once(reading, `person\0${owner}`, () => idOf(owner)) : null; },
    },
    start() {
      // Before anything leaves: what it holds would be refused for good by who finds the person linked to nobody.
      rename.resume();
      ordered.recover();
      supervisor.start();
      intake.resume();
      outbox.resume();
      asks.resume();
      groups.start();
      triggers.start();
      messagesLeft.start();
      void takeUpAnswers().catch((error: unknown) => console.error(`messengers: the answers from before the restart were not looked for (${error instanceof Error ? error.name : "unknown"})`));
    },
    async stop() {
      stopping = true;
      for (const end of deaf) end();
      typing.close();
      asks.close();
      groupTurns.close();
      groups.close();
      triggers.stop();
      messagesLeft.close();
      rename.close();
      intake.close();
      const leaving = outbox.close();
      await Promise.allSettled([leaving, supervisor.stop()]);
    },
    release() { db.close(); },
    workLost(botId, threadId) {
      try { reply.workLost({ id: botId }, threadId); }
      catch (error) { console.error(`messengers: work that failed was not told (${error instanceof Error ? error.name : "unknown"})`); }
    },
    turnStarted: typing.began,
    /** Security: what waits of one matter never shares a turn with what waits of another. */
    apart(botId, sendId) {
      const key = messengerKeyOf(sendId);
      return key === null ? "" : matters.ofLine(botId, key) ?? "";
    },
    answerEnded(answer) {
      try {
        const line = reply.answerEnded(answer);
        if (line !== null) store.patchMessage(answer.threadId, line, { answerEnded: true });
      } catch (error) { console.error(`messengers: an answer was not handed over (${error instanceof Error ? error.name : "unknown"})`); }
    },
    /** Never throws: a turn ends whatever becomes of its answer. */
    turnSettled(turn) {
      try { reply.turnSettled(turn); }
      catch (error) { console.error(`messengers: an answer was not handed over (${error instanceof Error ? error.name : "unknown"})`); }
      try { if (turn.turnId && !turn.ending && !turn.stoppedByPerson) groups.settled({ botId: turn.bot.id, threadId: turn.threadId, turnId: turn.turnId }); }
      catch (error) { console.error(`messengers: what a bot would say in a group was not handed over (${error instanceof Error ? error.name : "unknown"})`); }
      try {
        const bot = turn.turnId && !turn.ending && !turn.stoppedByPerson && !turn.internal ? store.bot(turn.bot.id) : null, said = bot && reply.unasked(turn.threadId, turn.turnId!), origin = said && deps.wokenFor(turn.threadId);
        if (bot && said && origin) {
          const lines = store.activePath(turn.threadId).filter((line) => line.role === "bot" && (line.turnId === turn.turnId || line.sentInTurn === turn.turnId));
          // A conversation that is not the main one is still the one of who wrote there.
          tellUser(bot, turn.threadId, said.line, origin, lines, deps.mainOf(turn.threadId, bot) ?? (said.wrote ? personKeyOf(said.wrote.person) : null), said.wrote);
        }
      } catch (error) { console.error(`messengers: a person was not told (${error instanceof Error ? error.name : "unknown"})`); }
      const over = ending.get(turn.threadId);
      if (!over || !ending.delete(turn.threadId)) return;
      setImmediate(() => { contacts.end(over.channel, over.contact, null).catch((error: unknown) => console.error(`messengers: a session did not end (${error instanceof Error ? error.name : "unknown"})`)); });
    },
    reported(bot, threadId, line, by) {
      try { tellUser(bot, threadId, line, by); }
      catch (error) { console.error(`messengers: a report was not told (${error instanceof Error ? error.name : "unknown"})`); }
    },
    heard: groups.heard,
    noteLanded(turn, note) {
      try { reply.noteLanded(turn, note); }
      catch (error) { console.error(`messengers: a voice note was not handed over (${error instanceof Error ? error.name : "unknown"})`); }
    },
    /** A channel it left with nobody is off, and so is its connection. */
    botGone(botId, name) {
      ordered.botGone(botId);
      for (const channel of messengers.botGone(botId, name)) void supervisor.disconnect(channel).catch((error: unknown) => console.error(`messengers: a channel did not close (${error instanceof Error ? error.name : "unknown"})`));
    },
    operatorWrote: operator.wrote,
    sessionEnded: contacts.settle,
    tool: createInternalMessengerRoutes({ transfer: transfers.transfer, stop: stopMessages, matter: matter.act, say: triggers.say, left: leftDoor.ask }),
    writeFirst: createInternalWriteFirstRoutes(ordered.ask),
    // Whoever is outside orders nothing, and a group has nobody to say yes.
    takesTemplates: (botId, person, automation) => ordered.takesTemplates(botId, person, automation),
    listsWriteFirst: (bot, threadId, automation) => groups.of(threadId) === null && !contacts.has(threadId) && ordered.lists(bot.id, automation === undefined ? bot.defaultBot?.person ?? null : null, automation),
    answersThere: (threadId) => transfers.asked(threadId) !== null,
    leftWho: leftDoor.who,
    listsTool(threadId) {
      const answers = groups.of(threadId) === null && (triggers.worksThere(threadId) || contacts.has(threadId) || (store.botByThread(threadId) !== undefined && store.messagesFor(threadId).some(cameByMessenger)));
      return leftDoor.listed(threadId) ? (answers ? "both" : "left") : answers;
    },
    transfer(person, bot, threads, to, summary) {
      let done: Transferred = { ok: false, why: "not-here" };
      for (const thread of threads) {
        done = transfers.transfer({ thread, bot, to, by: { person }, ...(summary === undefined ? {} : { summary }) });
        if (done.ok || done.why !== "not-here") break;
      }
      return done;
    },
    triggerRuns: triggers.runs, lineReach: triggers.lineReach, confinedOf: triggers.confinedOf,
    triggerWork: { lines: triggerLines.all, erase: (found) => createLineEnding(deps).erase(deps.lines.registry()!, found, null), dropMarks },
    groupTurn: groupTurns,
    groupTool: createInternalGroupConnectionRoutes(groupTurns),
    passAnswered: (args) => groupTurns.answer(args) ?? transfers.answered(args) ?? ordered.answer(args),
    matterOnly: (threadId) => contacts.has(threadId) && groups.of(threadId) === null && matter.only(threadId),
    matterLines: createMatterTurns({
      held: (threadId) => (contacts.has(threadId) && groups.of(threadId) === null && matter.only(threadId) ? contacts.of(threadId)!.bot : null),
      ofLine: matters.ofLine, store,
    }),
    contactOf(threadId) {
      if (!contacts.has(threadId)) return undefined;
      const at = contacts.of(threadId), link = at && messengers.linkFor(at.channel, at.bot);
      return link && strangers.standing(link.id) ? { person: strangers.responsible(link.id), item: link.id } : { person: null };
    },
    ways: {
      routes: ROUTES, outOf: operator.outOf, failedOuts: trace.failedOf, isOut: trace.alreadyOut, begin, readsDown: triggers.readsDown,
      barred({ origin, source, ref }) {
        const contact = origin === "contact" ? contactBy(db.db, source, ref) : null;
        return contact === null ? null : blocks.keptFromPeople(source, contact);
      },
      files(botId, threadId) {
        const line = store.activePath(threadId).findLast((one) => one.role === "user" && messengerKeyOf(one.sendId) !== null), key = line && messengerKeyOf(line.sendId), channel = key ? trace.channelOf(key) : null;
        const who = line?.sender?.id === undefined ? null : idOf(line.sender.id);
        return channel === null || messengers.linkFor(channel, botId, who ?? undefined)?.permissions.includes("media") === true;
      },
      cameBy(sendId) {
        const key = messengerKeyOf(sendId), channel = key === null ? null : trace.channelOf(key);
        return channel === null ? null : messengers.channel(channel)?.kind ?? null;
      },
    },
    quiet: { waits: contacts.waits, idleHours },
    responsible: (link) => strangers.responsible(link) ?? undefined,
    standing: strangers.standing,
  };
}
