import { userErrorThrown } from "../user-errors.ts";
// A Team Cloud's people as people a bot can name. Whatever is addressed to a teammate reaches their inbox
// (person-inbox.ts): a tag of @Bob anywhere a teammate writes it, or in a bot's reply where Bob can see it, and
// message_person ("tell Bob that…"), which passes one message, whose answer comes back to the conversation that asked.
// Only the message travels: a turn still reads only its own audience (audience.ts). Off a team there is one person, and
// place-inbox.ts is their inbox.
import type { ServerResponse } from "node:http";
import { z } from "zod";

import { atLeast, isPersonKey, type BotAccessLevel } from "../../shared/bot-access.ts";
import { nameFromEmail } from "../../shared/bot-owner.ts";
import type { Notification } from "../../shared/notification.ts";
import { mentionablePeople, teammateMentions } from "../../shared/person-mention.ts";
import { mentionedDepartmentNames } from "../../shared/department-mention.ts";
import type { InboxView } from "../../shared/inbox.ts";
import { countsForYou } from "../../shared/inbox-reason.ts";
import type { NeedsYouItem } from "../../shared/today.ts";
import type { ResolvedSender } from "../../shared/wire.ts";
import type { Audience } from "../audience.ts";
import type { TeamRole } from "../cloud-team.ts";
import type { json as sendJson } from "../harness/http.ts";
import type { DirectoryPerson } from "../identity/people-directory.ts";
import type { PersonState } from "../../shared/identity/types.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS } from "../routes/table.ts";
import type { PresenceAnswer } from "./brief.ts";
import type { BotRecord, GroupRecord, Message, Store, StoreChange } from "../store.ts";
import { currentTimeZone } from "../time-zone.ts";
import { loadMemory } from "../workspace.ts";
import { messagePersonTarget, type MessagePersonBotsDeps } from "./message-person-bots.ts";
import type { PlaceInbox } from "./place-inbox.ts";
import { createPersonInbox, type Delivery, type Item, type Passed, type PersonInbox, type PersonInboxDeps } from "./person-inbox.ts";
import { createRepresentative, type RepresentativeDeps } from "./representative.ts";
import { oneLine } from "./text-clip.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";

export const MESSAGE_PERSON_PATH = "/api/internal/people/message";
export const MESSAGE_PERSON_MAX = 2_000;
/** Passes from one conversation in an hour: enough for a person's errands, too few for two bots to ping-pong for long. */
export const MESSAGE_PERSON_HOURLY = 10;
const HOUR_MS = 60 * 60_000;
const WAITING_MS = 7 * 24 * HOUR_MS;
const MAX_HANDLED_TURNS = 2_000;

const placeBodySchema = z.object({ to: z.string().trim().max(254).optional(), message: z.string().trim().min(1).max(MESSAGE_PERSON_MAX) }).strict();

type Person = { email: string; role: TeamRole; key: string; name: string; left: boolean };
type Where = { bot: BotRecord; group?: GroupRecord };

export interface TeamMessagesDeps {
  dataDir: string;
  store: Pick<Store, "bot" | "bots" | "botByThread" | "groupByThread" | "groupTaskByThread" | "taskByThread" | "tasks" | "createTask" | "appendMessage" | "patchTask" | "patchGroup"
    | "patchMessage" | "messagesFor" | "activePath" | "onChange">;
  people: { everyone(): ReadonlyArray<{ email: string; role: TeamRole; leftAt?: number }> } | null;
  /** Server mode: the people of identity.db, in any state; only the active ones are teammates. Where it is given, the
   * inbox and the tags work and message_person and the assistant that answers for a person do not. */
  directory?: { everyone(): ReadonlyArray<DirectoryPerson & { state: PersonState }> } | null;
  /** The name a member chose on this team, by their person key; their address or nothing when they chose none. */
  personName(person: string): string | undefined;
  audienceOf(threadId: string): Audience;
  starters: { get(threadId: string): string | undefined; set(threadId: string, person: string): void };
  /** What one person may see, as their own session would. */
  sees(person: { email: string; role: TeamRole; key: string }): { bot(botId: string): boolean; thread(threadId: string): boolean; level?(botId: string): BotAccessLevel };
  /** Security invariant: a confined conversation's words reach nobody's inbox by naming them. */
  confined?(threadId: string): boolean;
  /** People assigned to each named department, so @Department mentions reach that department's people too. */
  departmentMembers?: () => Record<string, ReadonlyArray<{ email?: string }>>;
  notify(notification: Notification): void;
  /** The inbox of a place that is no team's. */
  place?: PlaceInbox | null;
  /** Off a team: who `to` may name besides the bots here (message-person-bots.ts). */
  named?: Omit<MessagePersonBotsDeps, "bots">;
  /** What the inbox needs from the server: whose asks are whose, hand-offs, a bot carrying on, the assistant's reads. */
  inbox: Pick<PersonInboxDeps, "askedPerson" | "handedFrom" | "continueTurn"> & Partial<Pick<PersonInboxDeps, "notes" | "ensureOwnBot" | "changed" | "delivered">> & {
    representative?: Omit<RepresentativeDeps, "timeZone"> & Partial<Pick<RepresentativeDeps, "timeZone">>;
  };
  now?: () => number;
}

export interface MessagePersonContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<unknown>;
}

/** The key a bot's owner names: a person's key as it is (server mode), or the key of an address (a Cloud team). */
const keyOf = (owner: string) => (isPersonKey(owner) ? owner : personKey({ id: "", email: owner }));

export function createTeamMessages(deps: TeamMessagesDeps) {
  const directory = deps.directory ?? null;
  /** Whether the inbox and the tags to people are on: a Cloud team's, or server mode's. */
  const on = directory !== null;
  const store = deps.store;
  const now = deps.now ?? Date.now;

  const nameOf = (email: string, key: string) => {
    const chosen = deps.personName(key)?.trim();
    return chosen && chosen !== email ? chosen : nameFromEmail(email);
  };
  const everyone = (): Person[] => directory ? directory.everyone().map((one) => ({ email: one.email, role: "member" as const, key: one.key, name: one.name, left: one.state !== "active" })) : (deps.people?.everyone() ?? []).map((one) => {
    const key = keyOf(one.email);
    return { email: one.email, role: one.role, key, name: nameOf(one.email, key), left: one.leftAt !== undefined };
  });
  const current = () => everyone().filter((one) => !one.left).sort((a, b) => a.name.localeCompare(b.name));
  const byKey = (key: string | null | undefined) => (key ? current().find((one) => one.key === key) : undefined);

  /** Whether one person may write in a room thread: they see it, and may chat with every bot of the room they see. */
  function postsIn(person: Person, threadId: string): boolean {
    const view = deps.sees(person);
    const group = store.groupByThread(threadId);
    if (!group || !view.thread(threadId)) return false;
    return group.memberIds.every((id) => { const level = view.level?.(id) ?? "chat"; return level === "none" || atLeast(level, "chat"); });
  }

  const { representative, ...wiring } = deps.inbox;
  const inbox = createPersonInbox({
    notes: (botId) => loadMemory(botId)?.text ?? "", ...wiring, ...(deps.confined ? { confined: deps.confined } : {}), perPerson: directory !== null, dataDir: deps.dataDir, store, starters: deps.starters, audienceOf: deps.audienceOf, personKeyOf: keyOf,
    send: deps.notify, now, person: (key) => byKey(key),
    sees: (key, threadId) => { const one = byKey(key); return one ? deps.sees(one).thread(threadId) : false; },
    posts: (key, threadId) => { const one = byKey(key); return one ? postsIn(one, threadId) : false; },
    ...(representative ? { representative: createRepresentative({ now, timeZone: () => currentTimeZone(), ...representative }) } : {}),
  });




  const passes = new Map<string, number[]>();
  const recent = (threadId: string) => (passes.get(threadId) ?? []).filter((at) => now() - at < HOUR_MS);
  const spend = (threadId: string) => passes.set(threadId, [...recent(threadId), now()]);
  const tooMany = (): Passed => ({ status: 429, text: `You have passed ${MESSAGE_PERSON_HOURLY} messages from this conversation in the last hour, the most allowed. Don't retry: tell the person it can go later.` });

  const from = (bot: BotRecord) => ({ botId: bot.id, name: bot.name, color: bot.color });
  const originOf = (at: Where, threadId: string, messageId?: string): NonNullable<Delivery["origin"]> =>
    ({ botId: at.bot.id, threadId, ...(at.group ? { groupId: at.group.id } : {}), ...(messageId ? { messageId } : {}) });

  /** The persons told during the turn now running in a conversation: its settled reply does not tell them again. */
  const toldThisTurn = new Map<string, Set<string>>();

  /** "Told Bob" in the conversation that passed it on, with what was passed under it. */
  function chip(threadId: string, at: Where | null, to: { name: string; email?: string }, message: string) {
    store.appendMessage(threadId, {
      role: "bot", kind: "activity", tool: { name: serverLine(conversationLanguage(threadId), "server.teammates.told", { name: to.name }), ok: true, output: message },
      ...(to.email ? { relay: { kind: "told" as const, email: to.email, name: to.name } } : {}), ...(at?.group ? { from: from(at.bot) } : {}),
    });
  }

  /** The person of this inbox answers one of its lines: back where it came from, with a chip saying where. */
  function answerFromInbox(threadId: string, at: Where | null, item: Item, message: string, typed = false): Passed {
    if (recent(threadId).length >= MESSAGE_PERSON_HOURLY) return tooMany();
    const back = inbox.answer(item, message, "person", typed);
    if (back.status !== 200) return back;
    spend(threadId);
    chip(threadId, at, { name: item.from, ...(item.fromEmail ? { email: item.fromEmail } : {}) }, message);
    return back;
  }



  const handledTurns = new Set<string>();
  const mentionable = () => mentionablePeople(current().map((one) => ({ key: one.key, name: one.name })));
  const botNames = () => store.bots.filter((bot) => !bot.hidden).map((bot) => bot.name);
  /** Who a group chat's or a bot's conversation speaks as. */
  function owner(threadId: string): Where | null {
    const group = store.groupByThread(threadId);
    if (group) {
      const bot = group.memberIds.map((member) => store.bot(member)).find((member): member is BotRecord => Boolean(member && !member.hidden));
      return bot ? { bot, group } : null;
    }
    const bot = store.botByThread(threadId);
    return bot ? { bot } : null;
  }

  /** Where a person's line was written, for what it sends on: its name and where it points. A room that seats no bot (a
   * people-only room) points at itself. */
  function spotOf(threadId: string): { name: string; group?: GroupRecord; origin(messageId?: string): NonNullable<Delivery["origin"]> } | null {
    const at = owner(threadId);
    if (at) return { name: at.group?.name ?? at.bot.name, ...(at.group ? { group: at.group } : {}), origin: (messageId) => originOf(at, threadId, messageId) };
    const group = store.groupByThread(threadId);
    return group && !group.dm ? { name: group.name, group, origin: (messageId) => ({ botId: group.id, threadId, groupId: group.id, ...(messageId ? { messageId } : {}) }) } : null;
  }

  /** Whom each room line that tagged a teammate or a department reached, until the room says which bots it woke. */
  const reaching = new Map<string, { people: string[]; unseen: string[] }>();
  const REACHING_MAX = 200;

  /** A teammate's line tags @Bob: their words reach Bob's inbox, wherever they wrote them; Bob's answer reaches theirs. */
  function personWrote(threadId: string, line: Message) {
    const writer = byKey(line.sender?.id);
    if (writer) { inbox.seen(writer.key, threadId); inbox.wrote(writer.key, threadId); }
    if (deps.confined?.(threadId)) return;
    const at = spotOf(threadId);
    if (!at || !line.text) return;
    const writerName = writer?.name ?? line.sender?.name ?? "Someone";
    const notified = new Set<string>(writer ? [writer.key] : []);
    const reached: string[] = [], unseen: string[] = [];
    let tagged = false;
    const deptMap = deps.departmentMembers?.();
    const bots = botNames();
    const competing = deptMap ? [...bots, ...Object.keys(deptMap)] : bots;
    for (const hit of teammateMentions(line.text, mentionable(), competing)) {
      const to = byKey(hit.key);
      tagged = true;
      if (!to || notified.has(to.key)) continue;
      notified.add(to.key);
      const shown = deps.sees(to).thread(threadId);
      reached.push(to.name);
      if (!shown) unseen.push(to.name);
      inbox.deliver(to.key, {
        kind: "message", reason: "mentioned", from: writer ? { name: writer.name, email: writer.email } : { name: writerName },
        ...(writer ? { to: "person" as const, asker: writer.key } : {}), origin: at.origin(line.id), text: hit.excerpt,
        title: shown ? `${writerName} mentioned you in ${at.name}` : `Message from ${writerName}`, notify: "mention", representable: Boolean(writer),
      });
    }
    if (deptMap) {
      const people = current();
      const excerpt = oneLine(line.text, 280);
      for (const dept of mentionedDepartmentNames(line.text, Object.keys(deptMap), bots)) {
        tagged = true;
        let listed = 0, blind = 0;
        for (const member of deptMap[dept] ?? []) {
          const email = member.email?.trim().toLowerCase();
          if (!email) continue;
          const to = people.find((one) => !one.left && one.email.toLowerCase() === email);
          if (!to || to.key === writer?.key) continue;
          listed += 1;
          if (!deps.sees(to).thread(threadId)) { blind += 1; continue; }
          if (notified.has(to.key)) continue;
          notified.add(to.key);
          reached.push(to.name);
          inbox.deliver(to.key, {
            kind: "message", reason: "mentioned", from: writer ? { name: writer.name, email: writer.email } : { name: writerName },
            ...(writer ? { to: "person" as const, asker: writer.key } : {}), origin: at.origin(line.id), text: excerpt,
            title: `${writerName} mentioned @${dept} in ${at.name}`, notify: "mention", representable: Boolean(writer),
          });
        }
        if (listed > 0 && blind === listed) unseen.push(dept);
      }
    }
    if (tagged && at.group && writer) {
      reaching.set(line.id, { people: reached, unseen });
      if (reaching.size > REACHING_MAX) reaching.delete(reaching.keys().next().value!);
    }
  }

  /** The people who can see a room thread, the only ones who may own it. */
  function ownerChoices(threadId: string): Array<{ key: string; email: string; name: string }> {
    return current().filter((one) => deps.sees(one).thread(threadId)).map(({ key, email, name }) => ({ key, email, name }));
  }


  /** The room chose who answers a person's line: it carries whom it reached, when it tagged a teammate or a department. */
  function noteReach(threadId: string, messageId: string, bots: readonly { name: string }[]): void {
    const said = reaching.get(messageId);
    if (!said) return;
    reaching.delete(messageId);
    store.patchMessage(threadId, messageId, { reach: { people: said.people, bots: bots.map((bot) => bot.name), unseen: said.unseen } });
  }

  /** A bot's settled reply tags @Bob where Bob can see it: it reaches his inbox, and his answer comes back to the bot. */
  function turnSettled(threadId: string, line: Message) {
    const key = `${threadId}:${line.turnId}`;
    if (handledTurns.has(key)) return;
    handledTurns.add(key);
    if (handledTurns.size > MAX_HANDLED_TURNS) handledTurns.delete(handledTurns.values().next().value!);
    const told = toldThisTurn.get(threadId) ?? new Set<string>();
    toldThisTurn.delete(threadId);
    if (line.turnSucceeded !== true || deps.confined?.(threadId)) return;
    const group = store.groupByThread(threadId);
    const speaker = line.from?.botId ? store.bot(line.from.botId) : store.botByThread(threadId);
    if (!speaker) return;
    const at: Where = group ? { bot: speaker, group } : { bot: speaker };
    const texts = store.activePath(threadId).filter((message) => message.role === "bot" && message.kind === "text" && message.turnId === line.turnId
      && !message.inbox && (!group || message.from?.botId === speaker.id));
    for (const text of texts) {
      for (const hit of teammateMentions(text.text ?? "", mentionable(), botNames())) {
        const to = byKey(hit.key);
        if (!to || told.has(to.key) || !deps.sees(to).thread(threadId)) continue;
        told.add(to.key);
        inbox.deliver(to.key, {
          kind: "message", reason: "mentioned", from: { name: speaker.name, botId: speaker.id }, to: "bot", origin: originOf(at, threadId, text.id), text: hit.excerpt,
          title: group ? `${speaker.name} mentioned you in ${group.name}` : `${speaker.name} mentioned you`, notify: "mention", representable: true,
        });
      }
    }
  }

  const unsubscribe = on ? store.onChange((change: StoreChange) => {
    if (change.type === "message") {
      const line = change.message;
      if (line.role === "user" && line.kind === "text" && !line.peerAsk && line.sender?.id) personWrote(change.threadId, line);
    } else if (change.type === "message.patch") {
      const line = change.message;
      if (line.role === "bot" && line.kind === "text" && line.turnId && line.turnSucceeded !== undefined) turnSettled(change.threadId, line);
    }
  }) : () => {};

  const arrivedOn = new Map<string, string>();
  const sessionPerson = (auth: RequestAuth) => {
    if (auth.kind !== "session") return undefined;
    if (directory) return auth.session.identityPerson ? byKey(personKey(auth.session)) : undefined;
    return auth.session.email ? byKey(keyOf(auth.session.email)) : undefined;
  };

  /** A reply this inbox's own person wrote to one of its lines: it goes back where the line came from, and this inbox's
   * bot takes no turn. Null for any other line, which is sent as usual. */
  function replyIn(auth: RequestAuth, threadId: string, replyToId: string, text: string, line: { sendId?: string; sender?: ResolvedSender; reaction?: string }): { status: number; message?: Message; error?: string } | null {
    const me = sessionPerson(auth);
    if (!on || !me || inbox.personOf(threadId) !== me.key) return null;
    const item = inbox.replyable(threadId, replyToId);
    if (!item) return null;
    const again = line.sendId ? store.messagesFor(threadId).find((message) => message.sendId === line.sendId) : undefined;
    if (again) return { status: 202, message: again };
    if (recent(threadId).length >= MESSAGE_PERSON_HOURLY) return { status: 429, error: tooMany().text };
    const posted = store.appendMessage(threadId, { role: "user", kind: "text", text, replyToId, ...(line.sendId ? { sendId: line.sendId } : {}),
      ...(line.sender ? { sender: line.sender } : {}), ...(line.reaction ? { reaction: line.reaction } : {}) });
    const back = answerFromInbox(threadId, null, item, text, true);
    if (back.status !== 200) store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: serverLine(conversationLanguage(threadId), "server.teammates.notPassed", { name: item.from }), ok: false, output: back.text } });
    return { status: 202, message: posted };
  }


  return {
    mentionablePeople: mentionable,
    /** The internal call behind message_person, inside index.ts's /api/internal/ block: the bot and the conversation are
     * the capability's, never a body field. */
    async internal(ctx: MessagePersonContext): Promise<typeof PASS | void> {
      if (ctx.path !== MESSAGE_PERSON_PATH) return PASS;
      if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
      if (!on && deps.place) {
        const body = placeBodySchema.safeParse(await ctx.readBody());
        if (!body.success) return ctx.json(ctx.res, 400, { error: `message_person needs message (up to ${MESSAGE_PERSON_MAX} characters).` });
        const to = body.data.to ?? "";
        const target = to ? messagePersonTarget({ bots: () => store.bots, personNames: deps.named?.personNames ?? (() => []), ...(deps.named?.elsewhere ? { elsewhere: deps.named.elsewhere } : {}) }, ctx.botId, ctx.threadId, to) : "person";
        if (target !== "person" && target) return ctx.json(ctx.res, 409, { error: target.refusal });
        const sent = deps.place.message(ctx.botId, ctx.threadId, body.data.message);
        // There is one person here: a name that is no bot's still reaches them, and the bot is told so, never left waiting on "Bob".
        const shown = JSON.stringify(oneLine(to, 80));
        const text = target === null && sent.status === 200 ? `No bot here is called ${shown}, and only the person you work for can be messaged from here, so this went to their own Inbox. ${sent.text}` : sent.text;
        return ctx.json(ctx.res, sent.status, sent.status === 200 ? { text } : { error: sent.text });
      }
      return ctx.json(ctx.res, 404, { error: "Passing a message to a person isn't available here." });
    },
    inbox,
    noteReach,
    ownerChoices,
    replyIn,
    /** A 👍 or 👎 this inbox's own person gives one of its lines: their answer, back where the line came from, as a
     * reply would be. Null for any other line, which the reaction reaches as usual. */
    reactedIn(auth: RequestAuth, threadId: string, messageId: string, emoji: string, line: { sendId: string; sender?: ResolvedSender }): Promise<{ queued: false; repeated?: true }> | null {
      const repeated = store.messagesFor(threadId).some((message) => message.sendId === line.sendId);
      const passed = replyIn(auth, threadId, messageId, emoji, { ...line, reaction: emoji });
      if (!passed) return null;
      if (passed.status >= 400) return Promise.reject(Object.assign(passed.error ? new Error(passed.error) : userErrorThrown("serverError.inbox.answerNotPassed"), { status: passed.status }));
      return Promise.resolve(repeated ? { queued: false, repeated: true } : { queued: false });
    },
    /** The viewer's inbox as its panel lists it; null for someone on a team without one. */
    view(auth: RequestAuth): InboxView | null {
      if (!on && deps.place) return deps.place.view(auth);
      const me = sessionPerson(auth);
      return on && me ? inbox.view(me.key) : null;
    },
    /** How many of the viewer's For you lines wait on them, the number the inbox shows; Activity is never counted. */
    count(auth: RequestAuth): number | null {
      if (!on && deps.place) return deps.place.count(auth);
      const me = sessionPerson(auth);
      const view = on && me ? inbox.view(me.key) : null;
      return view ? view.rows.filter(countsForYou).length : null;
    },
    /** The viewer is done with a line of news in their inbox. */
    markDone(auth: RequestAuth, id: string): ReturnType<PersonInbox["markDone"]> {
      if (!on && deps.place) return deps.place.markDone(auth, id);
      const me = sessionPerson(auth);
      return on && me ? inbox.markDone(me.key, id) : "unknown";
    },
    /** The viewer read a line of their inbox, or marked it unread again. */
    markRead(auth: RequestAuth, id: string, read = true): boolean {
      if (!on && deps.place) return deps.place.markRead(auth, id, read);
      const me = sessionPerson(auth);
      return Boolean(on && me && inbox.markRead(me.key, id, read));
    },
    /** The viewer read every line of their inbox; null for someone on a team without one. */
    markAllRead(auth: RequestAuth): number | null {
      if (!on && deps.place) return deps.place.markAllRead(auth);
      const me = sessionPerson(auth);
      return on && me ? inbox.markAllRead(me.key) : null;
    },
    /** This person's Needs you lines: the messages in their inbox they have not opened, newest first. */
    needsYou(auth: RequestAuth): NeedsYouItem[] {
      const me = sessionPerson(auth);
      if (!on || !me) return [];
      return inbox.unseen(me.key).filter((item) => item.kind === "message" && now() - item.at < WAITING_MS).map((item) => ({
        kind: "message", id: item.id, at: item.at, botId: item.botId, threadId: item.threadId, messageId: item.id, from: item.from,
        ...(item.fromEmail ? { fromEmail: item.fromEmail } : {}), text: item.text,
      }));
    },
    /** The person opened this conversation: what waited there for them is seen. */
    seen(auth: RequestAuth, threadId: string): void {
      if (!on) deps.place?.seen(auth, threadId);
      const me = sessionPerson(auth);
      if (me) inbox.seen(me.key, threadId);
    },
    /** The person opened the app: on their first arrival of the day, their inbox opens when something waits there. */
    arrived(auth: RequestAuth): PresenceAnswer {
      const me = sessionPerson(auth);
      if (!on || !me) return { returned: false };
      const day = new Date(now()).toDateString();
      if (arrivedOn.get(me.key) === day) return { returned: false };
      arrivedOn.set(me.key, day);
      const waiting = inbox.unseen(me.key)[0];
      return waiting ? { returned: false, open: { botId: waiting.botId, threadId: waiting.threadId } } : { returned: false };
    },
    /** A notification about to go out: an ask, a failure or a routine's report routed to a person reaches their inbox. */
    route(notification: Notification, how: { routine?: boolean; summary?: boolean } = {}): Notification | null {
      return !on && deps.place ? deps.place.route(notification, how) : inbox.route(notification, how);
    },
    stop(): void {
      unsubscribe();
      inbox.stop();
      deps.place?.stop();
    },
  };
}

export type TeamMessages = ReturnType<typeof createTeamMessages>;
