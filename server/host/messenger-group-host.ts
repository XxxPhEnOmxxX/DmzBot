// The groups of the messengers put together: what the way in, the way out and the turns ask of them (spec 2026-12-27-96).
// Security invariants: a call in a group goes to the group's own conversation as words from outside, with nobody as its
// sender, so its turn acts for nobody; whose the call was is kept here, by the server, and is never in what the model reads.
import { WHOLE_READS } from "../../shared/messengers.ts";
import type { Standing } from "../messengers/group-intake.ts";
import { createGroupPresentation, type GroupPresentationDeps } from "../messengers/group-presentation.ts";
import type { DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import type { GroupFacts, MessengerGroups } from "../identity/messenger-groups.ts";
import { messengerKeyOf, messengerSendId } from "../messenger-lines.ts";
import { withTransaction } from "../identity/db.ts";
import { wishOf } from "../messengers/blocks.ts";
import { createGroupBlocks, type GroupBlock } from "../messengers/group-blocks.ts";
import { createGroupPace } from "../messengers/group-pace.ts";
import { readSaid } from "../messengers/group-said.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { ListedGroup } from "../messengers/group-operations.ts";
import type { FoundGroup } from "../messengers/group-view.ts";
import type { GroupCallers } from "../messengers/group-callers.ts";
import type { IncomingMedia } from "../messengers/driver.ts";
import type { CalledInGroup, GroupHooks, ReadInGroup, ReceivedInGroup } from "../messengers/group-rounds.ts";
import type { Taken, TakenFile, WithFiles } from "../messengers/media.ts";
import { createWho } from "../messengers/who.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import { withoutOwnAddress } from "./messenger-group-address.ts";
import { cutBlock } from "./messenger-group-cut.ts";
import { createMessengerGroup, type MessengerGroupDeps, type SaidInGroup } from "./messenger-group.ts";
import { oweUploads, uploadNames } from "./messenger-group-expiry.ts";
import { createMessengerGroupNotices, type MessengerGroupNoticesDeps } from "./messenger-group-notices.ts";
import { createRefusals, type RefusalsDeps } from "./messenger-refusals.ts";
import { fileWords, imageRoom, quoted as asQuote, untagged, type ImageRoom } from "./messenger-words.ts";

export interface MessengerGroupHostDeps extends Pick<MessengerGroupDeps, "lines" | "busy" | "zone">, RefusalsDeps, Pick<GroupHooks, "nameOf" | "uses">, Pick<GroupFacts, "confines" | "connects"> {
  store: Pick<MessengerDb, "db" | "open" | "seal" | "refOf">;
  callers: Pick<GroupCallers, "keep" | "of">;
  /** Whether the service holds this channel back. */
  limited(channel: string): boolean;
  /** Whether the connection of the channel declares that the bot gets all that is said in its groups. */
  declaresAll(channel: string): boolean;
  /** The conversations of the bots. */
  talks: MessengerGroupDeps["store"];
  groups: MessengerGroups;
  channel(id: string): { id: string; name: string } | null;
  inbox: MessengerGroupNoticesDeps["inbox"];
  language: LineLanguage;
  /** Where this server is reached from outside; a group is never told. */
  publicUrl(): string | null;
  enqueue: GroupPresentationDeps["enqueue"];
  onOutcome: GroupPresentationDeps["onOutcome"];
  threadLanguage(threadId: string): string | undefined;
  emailOf(person: string): string | null;
  /** Whether something waits in the queue of this conversation. */
  queued(bot: string, threadId: string): boolean;
  send(input: DirectSendInput): Promise<DirectSendReceipt>;
  /** Changes in place what waits in the queue of this conversation. */
  rewriteQueued(threadId: string, rewrite: (sendId: string, text: string) => string): void;
  dataDir: string;
  readOutside(threadId: string): void;
  /** The groups the account of a channel is in, as its service lists them. */
  lists(channel: string): Promise<readonly { id: string; name?: string }[]>;
  /** Has the account leave, by the service's own id of the group. */
  leaves(channel: string, id: string): Promise<boolean>;
  /** Whether the channel has a connection that is on. */
  connected(channel: string): boolean;
  /** Writes down that the account is to leave once the channel is back. */
  leavesLater(channel: string, id: string): void;
  /** The bot is to stay in it: a leaving owed to it is called off. */
  stays(channel: string, id: string): boolean;
  /** Whether an operator took this conversation over from its bot. */
  taken(threadId: string): boolean;
  /** Ends the turn that runs in this conversation, and what waits behind it. */
  stop(bot: string, threadId: string): Promise<void>;
  /** The bot may do nothing more for this conversation: what waited for a yes of someone there is over. */
  over(threadId: string): void;
  /** What the Studio shows of the groups is another thing now. `out`: the bot left one of this channel, so what waits to go there never will. */
  changed(out?: string): void;
  /** Rejects for the message to come again. */
  files(item: WithFiles): Promise<Taken>;
}

export function createMessengerGroupHost(deps: MessengerGroupHostDeps) {
  const { store: { db, open, refOf }, talks, groups, channel } = deps;
  const talk = createMessengerGroup({ db, refOf, store: talks, lines: deps.lines, busy: deps.busy, zone: deps.zone, channelName: (id) => channel(id)?.name ?? null });
  const channelOf = (group: string): string | null => {
    const found = db.prepare("SELECT channel FROM conversations WHERE id = ? AND kind = 'group'").get(group)?.channel;
    return typeof found === "string" ? found : null;
  };
  function kept(group: string): { id?: unknown; name?: unknown } | null {
    const sealed = db.prepare("SELECT sealed FROM conversations WHERE id = ? AND kind = 'group'").get(group)?.sealed, opened = sealed && open("conversation", group, sealed as Uint8Array);
    return opened ? JSON.parse(opened.toString("utf8")) as { id?: unknown; name?: unknown } : null;
  }
  function nameOf(group: string): string | null {
    const name = kept(group)?.name;
    return typeof name === "string" ? name : null;
  }
  const groupsOf = (id: string): string[] => db.prepare("SELECT id FROM conversations WHERE channel = ? AND kind = 'group' ORDER BY rowid").all(id).map((row) => String(row.id));
  /** The groups of a channel, for the Studio. */
  const found = (id: string): FoundGroup[] => db.prepare(`SELECT c.id, c.last_at, c.bot_was_leaving, r.reads, r.writes, EXISTS(SELECT 1 FROM group_ids g JOIN group_leaves l ON l.channel = g.channel AND l.ref = g.ref WHERE g.conversation = c.id AND l.left_at IS NULL) AS owed
    FROM conversations c LEFT JOIN group_reads r ON r.conversation = c.id WHERE c.channel = ? AND c.kind = 'group' ORDER BY c.rowid`).all(id).map((row) => ({
    id: String(row.id), name: nameOf(String(row.id)), lastAt: Number(row.last_at ?? 0), ...(row.reads === null ? {} : { readsAll: row.reads === "all", writes: row.writes === 1 }),
    ...(row.bot_was_leaving ? { leftWhileAuthorized: true as const } : {}), ...(row.owed ? { leaveOwed: true as const } : {}),
  }));
  // Only for the conversation of a group: nobody is told apart by it here.
  const who = createWho({ store: deps.store, spaceOf: () => "", personOf: () => null });
  async function listed(from: string): Promise<ListedGroup[]> {
    const known = db.prepare("SELECT 1 FROM group_ids WHERE channel = ? AND ref = ?");
    return (await deps.lists(from)).flatMap(({ id, name }) => {
      const found = refOf(`conversation/${from}`, id);
      return known.get(from, found) ? [] : [{ found, id, ...(name ? { name } : {}) }];
    });
  }
  /** Kept as one the bot was just put in: pending until someone lets the bot in. */
  const meet = (from: string, { id, name }: ListedGroup): string => withTransaction(db, () =>
    who.conversationOf(from, { is: "joined", bot: true, id: "", at: 0, conversation: { id, kind: "group", ...(name ? { name } : {}) }, from: { id: "" } }));
  const notices = createMessengerGroupNotices({
    db, inbox: deps.inbox, language: deps.language, nameOf, toTell: groups.toTellOfGroup, channelOf: (group) => { const id = channelOf(group); return id === null ? null : channel(id); },
    pendingIn: (id) => groupsOf(id).filter((group) => groups.group(group)?.state === "pending"),
  });
  groups.judgeWith({
    channelOf, confines: deps.confines, connects: deps.connects, lapsed: (group) => { notices.tell(group, "lapsed"); },
    // Until there is a term for what is kept, and the group is told (P8, P9).
    wholeReads: () => WHOLE_READS,
  });

  /** What the service said of the group. One whose connection declares it all may never be spoken of: it is all. */
  function readsOf(group: string): unknown {
    const said = db.prepare("SELECT reads FROM group_reads WHERE conversation = ?").get(group)?.reads, from = said === undefined ? channelOf(group) : null;
    return said ?? (from !== null && deps.declaresAll(from) ? "all" : undefined);
  }
  const presentation = createGroupPresentation({
    db, enqueue: deps.enqueue, onOutcome: deps.onOutcome, groups, readsAll: (group) => readsOf(group) === "all", nameOf: deps.nameOf, language: deps.language,
    failed: (group) => { notices.tell(group, "unintroduced"); },
  });
  /** One whose service does not show the bot all of it answers only who calls, until it does (spec, section 2). */
  function standing(group: string): Standing | null {
    const found = groups.standing(group);
    return found?.is === "active" && found.mode !== "called" && found.readsSince === null && readsOf(group) === "mentioned" ? { ...found, mode: "called" } : found;
  }

  const pace = createGroupPace({ db, enqueue: deps.enqueue, groups: { standing, group: groups.group }, limited: (group) => { const id = channelOf(group); return id === null || deps.limited(id); } });
  const acts = (group: string): boolean => { const found = standing(group); return found?.is === "active" && found.mode === "acts"; };
  function restIfAsked(group: string, asked?: { person: string | null; member: number }): void {
    const revision = groups.quiet(group, asked);
    if (revision !== null) notices.tell(group, "silenced", revision);
  }

  const refusals = createRefusals(deps);
  const blocks = createGroupBlocks(db);
  /** Where each of these goes in the row of a turn, numbered as `framed` numbers them. */
  const placed = (messages: readonly CalledInGroup[]): GroupBlock[] => messages.flatMap(({ key, at, quoted, quotedKey }, index) => [
    { ref: key, position: index + 1, quoted: false, at }, ...(quoted && quotedKey ? [{ ref: quotedKey, position: index + 1, quoted: true, at }] : []),
  ]);
  /** Takes out of the rows of a line what was deleted by who wrote it (spec, section 5).
   * Security: the engine resumes a session with what it was given, so it is made to read the line again, as it now is. */
  function cutDeleted(botId: string, threadId: string): void {
    const due = blocks.due(threadId);
    if (!due.length) return;
    const marker = serverLine(deps.threadLanguage(threadId), "server.messengers.group.deleted");
    // The uploads only a cut block named are handed over before the cut, or nothing would find them again.
    const cut = (sendId: string | undefined, text: string): string => {
      let next = text;
      for (const block of due) if (block.sendId === sendId) next = cutBlock(next, block.position, block.quoted, marker) ?? next;
      const orphans = uploadNames(text).filter((name) => !next.includes(name));
      if (orphans.length) oweUploads(deps.dataDir, orphans);
      return next;
    };
    for (const line of talks.messagesFor(threadId)) {
      const text = cut(line.sendId, line.text ?? "");
      if (text !== (line.text ?? "")) talks.cutMessage(threadId, { ...line, text });
    }
    // A send that waits for room has no row yet, and the engine is given what the queue holds.
    deps.rewriteQueued(threadId, cut);
    talks.forgetResumeCursors(botId, threadId);
  }
  /** What is being handed over now, by the conversation of the bot. */
  const handing = new Map<string, { conversation: string; bot: string }>();

  function saidOf(threadId: string, { key, at, member, name, linked, text, quoted, media, forwarded }: CalledInGroup, taken: Taken, images: ImageRoom): SaidInGroup {
    const language = deps.threadLanguage(threadId), files = taken.get(key) ?? [], own = media?.length ?? 0;
    const words = (list: readonly TakenFile[], others: boolean) => list.flatMap((file) => fileWords(language, file, others, images));
    const typed = untagged(text), said = typed && forwarded ? `${serverLine(language, "server.messengers.forwardedText")}\n${asQuote(typed)}` : typed;
    const before = quoted && [untagged(quoted.text ?? ""), ...words(files.slice(own), true)].filter(Boolean).join("\n\n");
    return { at, member, name, linked, text: [said, ...words(files.slice(0, own), !linked || forwarded)].filter(Boolean).join("\n\n"), ...(before ? { quoted: { name: quoted.name, text: before } } : {}) };
  }

  /** A file nobody asked the bot about is only said to have come (`keptOf`): there is nothing of it to take. */
  const unopened = ({ kind, name }: IncomingMedia) => `[${kind === "image" ? "an image" : kind === "document" ? "a document" : "a recording"} was sent${name === undefined ? "" : `: ${name}`}; not opened]`;
  const noted = (message: CalledInGroup): CalledInGroup => {
    const closed = message.media?.filter(({ ref }) => !ref) ?? [];
    return closed.length ? { ...message, text: [message.text, ...closed.map(unopened)].filter(Boolean).join("\n"), media: message.media!.filter(({ ref }) => ref) } : message;
  };

  async function read({ channel: from, conversation, bot, messages: unread }: ReadInGroup): Promise<void> {
    const messages = unread.map(noted), first = messages[0];
    if (!first) return;
    const threadId = talk.groupThread(conversation, bot), sendId = messengerSendId(first.key);
    if (talks.messagesFor(threadId).some((line) => line.sendId === sendId)) return;
    const some = messages.some(({ media }) => media?.length);
    const taken: Taken = some ? await deps.files({ channel: from, conversation, bot, messages: messages.map(({ key, media = [] }) => ({ key, media: [...media] })) }) : new Map<string, readonly TakenFile[]>();
    // Files take a while to come: the bot may be out of the group by now.
    const standing = some ? groups.standing(conversation) : null;
    if (some && !(standing?.is === "active" && standing.bots.includes(bot))) throw new Error("This group is no longer this bot's to read.");
    const images = imageRoom(), text = talk.framed(threadId, from, [], messages.map((message) => saidOf(threadId, message, taken, images)), acts(conversation));
    deps.readOutside(threadId);
    blocks.keep(conversation, threadId, sendId, placed(messages));
    deps.callers.keep(first.key, { conversation, reach: { nobody: true }, silent: true });
    const asker = groups.responsibleOf(conversation), email = asker === null ? null : deps.emailOf(asker), label = channel(from)?.name;
    // Security: "queue", as in `deliver`.
    try {
      await deps.send({ botId: bot, threadId, text, sendId, trigger: { kind: "routine", ...(label === undefined ? {} : { label }), ...(email === null ? {} : { email }) }, personPresent: false, followUp: "queue" });
    } finally { cutDeleted(bot, threadId); }
  }

  async function deliver({ channel: from, conversation, bot, reach, messages, before: earlier = [] }: ReceivedInGroup): Promise<void> {
    const before = earlier.map(noted);
    const first = messages[0];
    if (!first) return;
    const threadId = talk.groupThread(conversation, bot), sendId = messengerSendId(first.key), item = { conversation, bot, messages };
    if (talks.messagesFor(threadId).some((line) => line.sendId === sendId)) return;
    // The server reads the word to stop itself, so it holds whatever the engine makes of it (spec, section 8; G11).
    const stop = acts(conversation) ? messages.find(({ text, forwarded, media }) => wishOf({ text: text.replace(/@\S+/g, " "), forwarded, media: media && [...media] }) === "stop") : undefined;
    if (stop) restIfAsked(conversation, { person: stop.linked && "person" in reach ? reach.person : null, member: stop.member });
    const withFiles = [...before, ...messages].map(({ key, media = [], quoted }) => ({ key, media: [...media, ...quoted?.media ?? []] })), some = withFiles.some(({ media }) => media.length);
    const taken: Taken = some ? await deps.files({ channel: from, conversation, bot, messages: withFiles }) : new Map<string, readonly TakenFile[]>();
    // Files take a while to come. Security: the bot may be out of the group by now, or whoever asked without the bot.
    const standing = some ? groups.standing(conversation) : null;
    if (some && !(standing?.is === "active" && standing.bots.includes(bot) && ("outsider" in reach || deps.uses(from, reach.person, bot)))) throw new Error("This message is no longer this bot's to answer.");
    const images = imageRoom(), said = (list: readonly CalledInGroup[]) => list.map((message) => saidOf(threadId, message, taken, images));
    const earlierSaid = said(before), text = talk.framed(threadId, from, said(messages), earlierSaid, acts(conversation));
    deps.readOutside(threadId);
    blocks.keep(conversation, threadId, sendId, placed([...before, ...messages]));
    deps.callers.keep(first.key, { conversation, reach, quotes: messages.at(-1)!.id });
    const asker = "person" in reach ? reach.person : groups.responsibleOf(conversation), email = asker === null ? null : deps.emailOf(asker), label = channel(from)?.name;
    handing.set(threadId, { conversation, bot });
    try {
      // Security: "queue", so it never joins a turn that runs, which may be somebody else's.
      await deps.send({ botId: bot, threadId, text, sendId, trigger: { kind: "routine", ...(label === undefined ? {} : { label }), ...(email === null ? {} : { email }) }, personPresent: false, followUp: "queue" });
      refusals.took(first.key);
    } catch (error) {
      refusals.refused(error, first.key, item);
    } finally {
      handing.delete(threadId);
      // Also after a send that failed, which may have written the row first.
      cutDeleted(bot, threadId);
    }
  }

  /** Those the server itself is having the bot leave. */
  /** `leaving`: asked of the service now. `overtaken`: authorized while that was so. */
  const leaving = new Set<string>(), overtaken = new Set<string>();
  const wasLeaving = (group: string, was: boolean) => { db.prepare("UPDATE conversations SET bot_was_leaving = ? WHERE id = ?").run(was ? 1 : 0, group); };
  /** A leaving asked before the group was authorized is done all the same: it is out, and it says why. */
  function leftAnyway(group: string): void {
    if (!overtaken.delete(group)) return;
    groups.left(group);
    if (groups.group(group)?.state === "out") wasLeaving(group, true);
  }
  /** The bot is not in it any more. Its answers no longer leave, nor does it call anything there (messengers/gate.ts,
   * messenger-group-turns.ts), so work that does not stop does no harm. */
  function gone(group: string): void {
    const bots = groups.group(group)?.bots ?? [];
    groups.left(group);
    for (const bot of bots) {
      try {
        const threadId = talk.openThread(group, bot);
        if (threadId === null) continue;
        deps.over(threadId);
        void deps.stop(bot, threadId).catch(unstopped);
      } catch (error) { unstopped(error); }
    }
    deps.changed(channelOf(group) ?? undefined);
  }
  function offline(group: string): boolean {
    const from = channelOf(group);
    return from !== null && !deps.connected(from);
  }
  const unstopped = (error: unknown) => { console.error(`messengers: the work in a group the bot is out of did not stop (${error instanceof Error ? error.name : "unknown"})`); };
  /** Told before it is written: the service tells it again when the server stops in between, and the notice is one. */
  function outOf(group: string, what: "out" | "joined"): void {
    const was = groups.group(group);
    if (was && (was.state === "active" || was.state === "stopped") && !leaving.has(group)) notices.tell(group, what, was.revision);
    gone(group);
  }

  const hooks: GroupHooks = {
    deleted(group, key) {
      blocks.deleted(group, key, Date.now());
      const reached = new Set(blocks.threads(group, key));
      if (!reached.size) return;
      for (const { bot, sessions } of talk.linesOf(group)) for (const { thread } of sessions) if (reached.has(thread)) cutDeleted(bot, thread);
    },
    decided: (group) => (groups.group(group)?.revision ?? 0) > 0, left: (group) => { outOf(group, "out"); }, joined: (group) => { outOf(group, "joined"); }, back: (group) => { wasLeaving(group, false); groups.back(group); }, changed: () => { deps.changed(); },
    standing, readable: (group) => { presentation.present(group); }, nameOf: deps.nameOf, uses: deps.uses, deliver, read, pending: notices.pending, endless: (group) => { notices.tell(group, "endless"); },
    taken(conversation, bot) {
      const threadId = talk.openThread(conversation, bot);
      return threadId !== null && deps.taken(threadId);
    },
    busy(conversation, bot) {
      const threadId = talk.openThread(conversation, bot);
      return threadId !== null && (deps.busy(bot, threadId) || deps.queued(bot, threadId));
    },
  };
  const unaddressed = (text: string): string => withoutOwnAddress(text, deps.publicUrl(), serverLine(deps.language(), "server.messengers.group.addressHidden"));
  // Every line a bot writes into a group leaves by here, or is told by `answered` or `heard`, all through `unaddressed`.
  const speak: typeof pace.speak = (group, bot, text, how) => pace.speak(group, bot, unaddressed(text), how);
  return {
    hooks,
    speak,
    /** A bot's words as the conversation they go to may hear them, for what is not sent as a line: a voice note. */
    heard: (threadId: string, text: string): string => (talk.groupOf(threadId) === null ? text : unaddressed(text)),
    mayLeaveFirst: pace.mayLeave,
    /** A turn ended well in a conversation. Of a batch that was read where the bot speaks first, what it chose to say leaves. */
    settled({ botId, threadId, turnId }: { botId: string; threadId: string; turnId: string }): void {
      cutDeleted(botId, threadId);
      const path = talks.messagesFor(threadId), at = path.findLastIndex((line) => line.role === "bot" && line.kind === "text" && line.turnId === turnId);
      const asked = path.slice(0, at).findLast((line) => line.role === "user"), key = asked && messengerKeyOf(asked.sendId), caller = key ? deps.callers.of(key) : null;
      if (at < 0 || !caller?.silent) return;
      const { say, quiet } = readSaid(path[at]!.text ?? "");
      if (quiet) restIfAsked(caller.conversation);
      else if (say !== null) speak(caller.conversation, botId, say, { wait: true });
    },
    /** What a bot answers in a conversation, without the mark that asks for quiet; of a group, it rests when it is there. */
    answered(conversation: string, text: string): string {
      if (db.prepare("SELECT kind FROM conversations WHERE id = ?").get(conversation)?.kind !== "group") return text;
      const { quiet, rest } = readSaid(text);
      if (!quiet) return unaddressed(text);
      restIfAsked(conversation);
      return unaddressed(rest);
    },
    of: talk.of,
    groupOf: talk.groupOf,
    linesOf: talk.linesOf,
    gone,
    found,
    listed,
    meet,
    /** Has the bot leave the group; false when the service did not let it, or the channel is not connected. With the
     * channel down, the leaving is owed until it is back. */
    async leave(group: string): Promise<boolean> {
      const from = channelOf(group), id = from === null ? undefined : kept(group)?.id;
      if (typeof id !== "string") return false;
      overtaken.delete(group);
      if (offline(group)) { deps.leavesLater(from!, id); return false; }
      leaving.add(group);
      try {
        const left = await deps.leaves(from!, id);
        if (left) leftAnyway(group);
        return left;
      } finally { leaving.delete(group); }
    },
    /** Whether the group's channel is down, so that leaving it waits. */
    offline,
    readsAll: (group: string): boolean => readsOf(group) === "all",
    /** Has the bot leave once the channel is back; false while the channel is up. */
    later(group: string): boolean {
      const from = channelOf(group), id = from === null ? undefined : kept(group)?.id;
      if (typeof id !== "string" || !offline(group)) return false;
      overtaken.delete(group);
      deps.leavesLater(from!, id);
      return true;
    },
    /** The channel has another account, which is in none of the groups of the one before: those that are now out. */
    accountChanged(id: string): string[] {
      const all = groupsOf(id);
      for (const group of all) gone(group);
      return all;
    },
    openThread: talk.openThread,
    nameOf,
    /** Work in this conversation found every place taken. */
    workWaits(threadId: string): void {
      const from = handing.get(threadId);
      if (from) deps.waits(from.conversation, from.bot);
    },
    /** The bot was let in, or how it takes part changed: the last thing decided holds, over a leaving still owed. */
    present(group: string, again: boolean): void {
      const from = channelOf(group), id = from === null ? undefined : kept(group)?.id;
      const asked = typeof id === "string" && deps.stays(from!, id);
      if (asked || leaving.has(group)) overtaken.add(group);
      presentation.present(group, { again });
    },
    /** A leaving that was owed is done: the group the bot had is one it is out of. */
    leftBehind(from: string, id: string): void {
      const group = db.prepare("SELECT conversation FROM group_ids WHERE channel = ? AND ref = ?").get(from, refOf(`conversation/${from}`, id))?.conversation;
      if (typeof group !== "string") return;
      leftAnyway(group);
      groups.left(group);
      deps.changed(from);
    },
    start(): void {
      notices.start();
      // What was to be told and was not, or whose end was not kept when the server stopped.
      for (const { id } of db.prepare("SELECT id FROM conversations WHERE kind = 'group'").all()) presentation.present(String(id));
    },
    close: notices.close,
  };
}
export type MessengerGroupHost = ReturnType<typeof createMessengerGroupHost>;
