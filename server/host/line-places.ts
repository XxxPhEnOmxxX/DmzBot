// The lines of work of people and rooms (ADR 0034). An entry channel says the line of its conversations as it opens them;
// the others get theirs here, from their audience, at their first turn or when the bot's lines are listed.
// Security invariant: the audience says whose a conversation is, now. One that stopped being that person's or that room's
// is left out of their line, whatever was written down before.
import { audienceMember, audienceRoom, type Audience } from "../audience.ts";
import type { Line, LineSession, NamedKey } from "../work-lines/lines.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface LinePlacesDeps {
  lines: Pick<WorkLinesHost, "registry">;
  store: Pick<Store, "bot" | "botByThread" | "group" | "groupByThread"> & { readonly groups: readonly GroupRecord[] };
  audienceOf(threadId: string): Audience;
  /** Whether a key is a person's, and not one that stands for nobody. */
  isPerson(key: string): boolean;
}

export function createLinePlaces({ lines, store, audienceOf, isPerson }: LinePlacesDeps) {
  const keyOf = (botId: string, threadId: string): NamedKey | null => {
    const audience = audienceOf(threadId), person = audienceMember(audience), room = audienceRoom(audience);
    if (person !== null && isPerson(person)) return { bot: botId, origin: "person", source: "", ref: person };
    return room !== null ? { bot: botId, origin: "room", source: "", ref: room } : null;
  };
  const fits = (line: Line, threadId: string): boolean => {
    if (line.origin !== "person" && line.origin !== "room") return true;
    const key = keyOf(line.bot, threadId);
    return key?.origin === line.origin && key.ref === line.ref;
  };
  /** The bot's own conversation; a room's belongs to no one bot. */
  function own(botId: string, threadId: string): Line | null {
    const registry = lines.registry();
    if (!registry) return null;
    const known = registry.lineOfThread(threadId);
    if (known) return known.bot === botId && fits(known, threadId) ? known : null;
    const key = keyOf(botId, threadId);
    return key && registry.startSession(key, threadId);
  }
  const threadsOf = (one: { threadId: string; tasks?: readonly { threadId: string; createdAt: number }[] }) =>
    one.tasks?.length ? one.tasks.map(({ threadId, createdAt }) => ({ threadId, createdAt })) : [{ threadId: one.threadId, createdAt: (one as { createdAt?: number }).createdAt ?? 0 }];
  const roomLine = (botId: string, group: GroupRecord): Line | null => lines.registry()?.lineFor({ bot: botId, origin: "room", source: "", ref: group.id }) ?? null;

  return {
    /** A turn starts in it. */
    started(threadId: string): void {
      const bot = store.botByThread(threadId);
      if (bot) own(bot.id, threadId);
    },
    ofThread(threadId: string, botId: string): string | null {
      const bot: BotRecord | null | undefined = store.botByThread(threadId);
      if (bot) return bot.id === botId ? own(botId, threadId)?.id ?? null : null;
      const group = store.groupByThread(threadId);
      return group?.memberIds.includes(botId) ? roomLine(botId, group)?.id ?? null : null;
    },
    /** Every line of the bot that still has someone or something behind it. */
    linesOf(botId: string): Line[] {
      const registry = lines.registry(), bot = store.bot(botId);
      if (!registry || !bot) return [];
      for (const { threadId } of threadsOf(bot)) own(botId, threadId);
      for (const group of store.groups) if (group.memberIds.includes(botId)) roomLine(botId, group);
      return registry.linesOf(botId).filter((line) => line.origin !== "room" || (line.ref !== null && store.group(line.ref)?.memberIds.includes(botId) === true));
    },
    /** Oldest first, a room's own conversations after the ones the bot opened from it. */
    sessionsOf(line: Line): LineSession[] {
      const kept = (lines.registry()?.sessionsOf(line.id) ?? []).filter(({ thread }) => fits(line, thread));
      const group = line.origin === "room" && line.ref !== null ? store.group(line.ref) : null;
      return group ? [...kept, ...threadsOf(group).map(({ threadId, createdAt }): LineSession => ({ thread: threadId, from: null, openedAt: createdAt, endedAt: null, outcome: null, to: null, rootLine: null }))] : kept;
    },
  };
}

export type LinePlaces = ReturnType<typeof createLinePlaces>;
