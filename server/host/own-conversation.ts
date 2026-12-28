// Server mode: a message that names no conversation, on a shared bot whose selected one is someone else's, goes to the
// sender's own with that bot, opened as "New conversation" opens one if they have none (2026-12-17-51). Security
// invariant: it never answers with a conversation the sender does not read.
import { mainThread } from "../main-thread.ts";
import type { ModelSelection } from "../contracts.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord, Store } from "../store.ts";
import { madeThread } from "../thread-presence.ts";

export interface OwnConversationDeps {
  store: Pick<Store, "tasks" | "createTask">;
  sees(auth: RequestAuth, threadId: string): boolean;
  privateTo(threadId: string): string | null | undefined;
  actorKey(auth: RequestAuth & { kind: "session" }): string;
  starters: { set(threadId: string, person: string): void };
  startsOn(bot: BotRecord): { modelSelection?: ModelSelection; approvalMode?: unknown };
  startable(selection: ModelSelection): boolean;
}

export type PersonConversationDeps = Omit<OwnConversationDeps, "sees" | "actorKey">;

/** The main one of the person's own conversations with the bot, by their key. */
export const personMainThread = ({ store, privateTo }: Pick<PersonConversationDeps, "store" | "privateTo">, person: string, botId: string): string | undefined =>
  mainThread(store.tasks(botId).filter((task) => privateTo(task.threadId) === person));

/** The person's own conversation with the bot, by their key: the main one of theirs, or a new one. */
export function createPersonConversation(deps: PersonConversationDeps) {
  return (person: string, bot: BotRecord): string => {
    const own = personMainThread(deps, person, bot.id);
    if (own) return own;
    const start = deps.startsOn(bot), model = start.modelSelection && deps.startable(start.modelSelection) ? start.modelSelection : undefined;
    const task = deps.store.createTask(bot.id, undefined, false, undefined, undefined, model && start.approvalMode === "ask" ? "ask" : undefined, model, undefined,
      (created) => deps.starters.set(created.threadId, person));
    if (!task) throw Object.assign(new Error("couldn't create that task"), { status: 500 });
    madeThread(bot.id, task.threadId);
    return task.threadId;
  };
}

export function createOwnConversation(deps: OwnConversationDeps) {
  const conversationOf = createPersonConversation(deps);
  /** Undefined: the bot's selected conversation is the sender's to write in. */
  return (auth: RequestAuth, bot: BotRecord): string | undefined =>
    (auth.kind !== "session" || deps.sees(auth, bot.threadId) ? undefined : conversationOf(deps.actorKey(auth), bot));
}
