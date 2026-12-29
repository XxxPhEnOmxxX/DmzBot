// Whose each conversation is on a server (ADR 0011, items 2.1 and 2.7). One nobody opened is written down as it starts:
// a bot's first one for whoever made the bot, any other (a routine's, a webhook's) for the bot's owner at that moment, so
// a later owner does not get it. One a bot opened from a room or another conversation is not: it follows that one
// (audience.ts serverThreadAudience). Nor is one an entry channel or an outside contact opened: it is its subject's, and no person's.
import { isPersonKey } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { type Audience, audienceMember, serverThreadAudience, subjectAudience } from "../audience.ts";
import type { BotRecord, TaskRecord } from "../store.ts";
import { taskIn } from "../thread-lookup.ts";

type Opened = Pick<BotRecord, "createdBy" | "reportsTo" | "defaultBot"> & { tasks?: ReadonlyArray<Pick<TaskRecord, "threadId" | "openedBy">> };

/** How a conversation came to be: a bot's first one, or a copy of another. */
export interface ThreadStart { first?: true; copiedFrom?: string }

export interface ConversationPersonDeps {
  /** The first person recorded on a conversation stays (thread-starters.ts). */
  starters: { get(threadId: string): string | undefined; set?(threadId: string, person: string): unknown };
  roomOf(threadId: string): string | undefined;
  botOf(threadId: string): Opened | null | undefined;
  /** Keys that name no person; `nobody` is the one a conversation nobody reads is private to. */
  markers: ReadonlySet<string>;
  nobody: string;
  /** What names the subject of a conversation an entry channel opened (work-lines-host.ts); null while it cannot be known. */
  lineOf?(threadId: string): string | null;
  /** The line where work another bot handed on to this conversation entered (work-lines/handed-on.ts); null for any other. */
  rootOf?(threadId: string): string | null;
}

const personOf = (owner: string | null | undefined): string | null => (owner && isPersonKey(owner) ? owner : null);

export function createConversationPerson(deps: ConversationPersonDeps) {
  const ofSubject = (bot: Opened, threadId: string): boolean => { const kind = taskIn(bot.tasks, threadId)?.openedBy?.kind; return kind === "channel" || kind === "contact"; };
  // Asked of what a bot opened alone, since this is asked of every conversation of a list.
  const rootOf = (bot: Opened, threadId: string): string | null => (taskIn(bot.tasks, threadId)?.openedBy ? deps.rootOf?.(threadId) ?? null : null);
  const openerOf = (bot: Opened, threadId: string): string | undefined => {
    const opened = taskIn(bot.tasks, threadId)?.openedBy;
    return opened?.threadId ?? opened?.parentThreadId;
  };
  const lineOf = (threadId: string): string | null => (deps.lineOf ? deps.lineOf(threadId) : threadId);
  const audienceOf = (threadId: string, line = lineOf): Audience => serverThreadAudience(threadId, {
    lineOf: line, room: deps.roomOf, starter: deps.starters.get.bind(deps.starters), markers: deps.markers, nobody: deps.nobody,
    conversation: (id) => {
      const bot = deps.botOf(id);
      if (!bot) return undefined;
      if (ofSubject(bot, id) || rootOf(bot, id) !== null) return { owner: null, subject: true, ...(bot.defaultBot?.person ? { ownBot: true } : {}) };
      const openedFrom = openerOf(bot, id);
      return { owner: botOwner(bot), ...(openedFrom === undefined ? {} : { openedFrom }) };
    },
  });
  /** Whether this is the bot's owner's own conversation, as of now. */
  const ownersChat = (bot: Opened, threadId: string): boolean => {
    const owner = personOf(botOwner(bot));
    return owner !== null && audienceMember(audienceOf(threadId)) === owner;
  };
  const handedFrom = (threadId: string): Audience | undefined => { const bot = deps.botOf(threadId), root = bot ? rootOf(bot, threadId) : null; return root === null ? undefined : subjectAudience(root); };
  return {
    audienceOf: (threadId: string): Audience => audienceOf(threadId),
    /** The line where work handed on to this conversation entered; undefined for any other. */
    handedFrom,
    /** Whose the work done there is: for what was handed on from a line, that line's, whatever line it goes on in. */
    sourceOf: (threadId: string): Audience => handedFrom(threadId) ?? audienceOf(threadId),
    /** Whether it is of a subject whose line cannot be known now: no turn may run in it, since what it would read and
     * write is not known either. */
    lineUnread(threadId: string): boolean {
      let unread = false;
      audienceOf(threadId, (id) => { const line = lineOf(id); unread = line === null; return line; });
      return unread;
    },
    ownersChat,
    /** Told of each conversation before anyone else is (store.ts threadStarted). Whoever was already recorded stays. */
    started(bot: Opened, threadId: string, how: ThreadStart): void {
      if (deps.starters.get(threadId) !== undefined || openerOf(bot, threadId) !== undefined || ofSubject(bot, threadId)) return;
      // Security: a copy of what only a room reads is nobody's, never the owner's.
      const person = how.copiedFrom !== undefined ? audienceMember(audienceOf(how.copiedFrom)) ?? deps.nobody
        : (how.first ? personOf(bot.createdBy) : null) ?? personOf(botOwner(bot));
      if (person) deps.starters.set?.(threadId, person);
    },
  };
}
