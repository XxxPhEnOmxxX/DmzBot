// The groups of the messengers put together: what the way in, the way out and the turns ask of them (spec 2026-12-27-96).
// Security invariants: a call in a group goes to the group's own conversation as words from outside, with nobody as its
// sender, so its turn acts for nobody; whose the call was is kept here, by the server, and is never in what the model reads.
import type { DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import type { GroupFacts, MessengerGroups } from "../identity/messenger-groups.ts";
import { messengerSendId } from "../messenger-lines.ts";
import type { MessengerDb } from "../messengers/db.ts";
import type { Reach } from "../messengers/group-calls.ts";
import type { CalledInGroup, GroupHooks, ReceivedInGroup } from "../messengers/group-rounds.ts";
import type { Taken, TakenFile, WithFiles } from "../messengers/media.ts";
import { serverLine, type LineLanguage } from "../server-lines.ts";
import { createMessengerGroup, type MessengerGroupDeps, type SaidInGroup } from "./messenger-group.ts";
import { createMessengerGroupNotices, type MessengerGroupNoticesDeps } from "./messenger-group-notices.ts";
import { createRefusals, type RefusalsDeps } from "./messenger-refusals.ts";
import { fileWords, imageRoom, quoted as asQuote, untagged, type ImageRoom } from "./messenger-words.ts";

export interface MessengerGroupHostDeps extends Pick<MessengerGroupDeps, "lines" | "busy">, RefusalsDeps, Pick<GroupHooks, "nameOf" | "uses">, Pick<GroupFacts, "confines" | "connects"> {
  store: Pick<MessengerDb, "db" | "open" | "refOf">;
  /** The conversations of the bots. */
  talks: MessengerGroupDeps["store"];
  groups: MessengerGroups;
  channel(id: string): { id: string; name: string } | null;
  inbox: MessengerGroupNoticesDeps["inbox"];
  language: LineLanguage;
  threadLanguage(threadId: string): string | undefined;
  emailOf(person: string): string | null;
  /** Whether something waits in the queue of this conversation. */
  queued(bot: string, threadId: string): boolean;
  send(input: DirectSendInput): Promise<DirectSendReceipt>;
  readOutside(threadId: string): void;
  /** Rejects for the message to come again. */
  files(item: WithFiles): Promise<Taken>;
}

const REMEMBERED = 5_000;

export function createMessengerGroupHost(deps: MessengerGroupHostDeps) {
  const { store: { db, open, refOf }, talks, groups, channel } = deps;
  const talk = createMessengerGroup({ db, refOf, store: talks, lines: deps.lines, busy: deps.busy, channelName: (id) => channel(id)?.name ?? null });
  const channelOf = (group: string): string | null => {
    const found = db.prepare("SELECT channel FROM conversations WHERE id = ? AND kind = 'group'").get(group)?.channel;
    return typeof found === "string" ? found : null;
  };
  function nameOf(group: string): string | null {
    const sealed = db.prepare("SELECT sealed FROM conversations WHERE id = ? AND kind = 'group'").get(group)?.sealed, opened = sealed && open("conversation", group, sealed as Uint8Array);
    const name = opened ? (JSON.parse(opened.toString("utf8")) as { name?: unknown }).name : undefined;
    return typeof name === "string" ? name : null;
  }
  const groupsOf = (id: string): string[] => db.prepare("SELECT id FROM conversations WHERE channel = ? AND kind = 'group' ORDER BY rowid").all(id).map((row) => String(row.id));
  const notices = createMessengerGroupNotices({
    db, inbox: deps.inbox, language: deps.language, nameOf, toTell: groups.toTellOfGroup, channelOf: (group) => { const id = channelOf(group); return id === null ? null : channel(id); },
    pendingIn: (id) => groupsOf(id).filter((group) => groups.group(group)?.state === "pending"),
  });
  groups.judgeWith({
    channelOf, confines: deps.confines, connects: deps.connects, lapsed: (group) => { notices.tell(group, "lapsed"); },
    // Until there is a term for what is kept, and the group is told (P8, P9).
    wholeReads: () => false,
  });

  const refusals = createRefusals(deps);
  /** What is being handed over now, by the conversation of the bot. */
  const handing = new Map<string, { conversation: string; bot: string }>();
  /** Whose each call was, by the key of the first message of its turn. After a restart it is not known, and whatever needs it is refused. */
  const reaches = new Map<string, Reach>();
  function remember(key: string, reach: Reach): void {
    reaches.set(key, reach);
    if (reaches.size > REMEMBERED) reaches.delete(reaches.keys().next().value!);
  }

  function saidOf(threadId: string, { key, at, member, name, linked, text, quoted, media, forwarded }: CalledInGroup, taken: Taken, images: ImageRoom): SaidInGroup {
    const language = deps.threadLanguage(threadId), files = taken.get(key) ?? [], own = media?.length ?? 0;
    const words = (list: readonly TakenFile[], others: boolean) => list.flatMap((file) => fileWords(language, file, others, images));
    const typed = untagged(text), said = typed && forwarded ? `${serverLine(language, "server.messengers.forwardedText")}\n${asQuote(typed)}` : typed;
    const before = quoted && [untagged(quoted.text ?? ""), ...words(files.slice(own), true)].filter(Boolean).join("\n\n");
    return { at, member, name, linked, text: [said, ...words(files.slice(0, own), !linked || forwarded)].filter(Boolean).join("\n\n"), ...(before ? { quoted: { name: quoted.name, text: before } } : {}) };
  }

  async function deliver({ channel: from, conversation, bot, reach, messages }: ReceivedInGroup): Promise<void> {
    const first = messages[0];
    if (!first) return;
    const threadId = talk.groupThread(conversation, bot), sendId = messengerSendId(first.key), item = { conversation, bot, messages };
    if (talks.messagesFor(threadId).some((line) => line.sendId === sendId)) return;
    const withFiles = messages.map(({ key, media = [], quoted }) => ({ key, media: [...media, ...quoted?.media ?? []] })), some = withFiles.some(({ media }) => media.length);
    const taken: Taken = some ? await deps.files({ channel: from, conversation, bot, messages: withFiles }) : new Map<string, readonly TakenFile[]>();
    // Files take a while to come. Security: the bot may be out of the group by now, or whoever asked without the bot.
    const standing = some ? groups.standing(conversation) : null;
    if (some && !(standing?.is === "active" && standing.bots.includes(bot) && ("outsider" in reach || deps.uses(from, reach.person, bot)))) throw new Error("This message is no longer this bot's to answer.");
    const images = imageRoom(), text = talk.framed(threadId, from, messages.map((message) => saidOf(threadId, message, taken, images)));
    deps.readOutside(threadId);
    remember(first.key, reach);
    const asker = "person" in reach ? reach.person : groups.responsibleOf(conversation), email = asker === null ? null : deps.emailOf(asker), label = channel(from)?.name;
    handing.set(threadId, { conversation, bot });
    try {
      // Security: "queue", so it never joins a turn that runs, which may be somebody else's.
      await deps.send({ botId: bot, threadId, text, sendId, trigger: { kind: "routine", ...(label === undefined ? {} : { label }), ...(email === null ? {} : { email }) }, personPresent: false, followUp: "queue" });
      refusals.took(first.key);
    } catch (error) {
      refusals.refused(error, first.key, item);
    } finally { handing.delete(threadId); }
  }

  const hooks: GroupHooks = {
    standing: groups.standing, nameOf: deps.nameOf, uses: deps.uses, deliver, pending: notices.pending, endless: (group) => { notices.tell(group, "endless"); },
    busy(conversation, bot) {
      const threadId = talk.openThread(conversation, bot);
      return threadId !== null && (deps.busy(bot, threadId) || deps.queued(bot, threadId));
    },
  };
  return {
    hooks,
    of: talk.of,
    openThread: talk.openThread,
    nameOf,
    /** Whose call this was; null when it is not known. */
    reachOf: (key: string): Reach | null => reaches.get(key) ?? null,
    /** Work in this conversation found every place taken. */
    workWaits(threadId: string): void {
      const from = handing.get(threadId);
      if (from) deps.waits(from.conversation, from.bot);
    },
    start: notices.start,
    close: notices.close,
  };
}
export type MessengerGroupHost = ReturnType<typeof createMessengerGroupHost>;
