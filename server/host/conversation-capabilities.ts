// What a person turns off or on for a bot holds from its next turn, in every conversation: a line that never starts over has
// no new conversation to wait for. That turn reads the conversation again at full price, once however many switches moved,
// and only where someone writes. A profile's list serves many bots, so an open conversation keeps the one it started with
// until the start of its next request is written again anyway (its engine session starts over, or an hour went by with no
// request). What a person denies (toolScope, mcpServers) is not kept here either.
//
// The file holds ids and times, and only the day's conversations. Losing it makes each take its bot's current list.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { rename, unlink, writeFile } from "node:fs/promises";

import { CAPABILITY_IDS, type CapabilityId } from "../../shared/capabilities.ts";
import type { ConnectionId } from "../../shared/connections.ts";
import { CACHE_TTL_MS } from "../cache-keepwarm.ts";
import type { Store, StoreChange } from "../store.ts";
import { capabilitiesOff } from "../tool-groups.ts";

export interface SwitchedBot { id: string; toolsOff?: readonly string[]; memoryEnabled?: boolean; capabilityProfile?: string; toolsOn?: readonly string[]; connections?: readonly ConnectionId[]; notConnected?: readonly ConnectionId[] }

export interface ConversationCapabilitiesDeps {
  file: string;
  now?: () => number;
  /** The conversation `threadId` was forked from, until `botId` has had a turn of its own in the fork. */
  originOf(threadId: string, botId: string): string | undefined;
  /** The bot with what its profile turns off too (capability-profiles.ts). */
  effective?(bot: SwitchedBot): SwitchedBot;
  /** The bot with what nobody connected off too (connections.ts). It is the bot's own part, so it holds from the next turn. */
  connected?<T extends SwitchedBot>(bot: T): T;
}

/** `off` is what the bot's last request there went without, `profile` its profile's list by then, exceptions included, and
 * `at` when that request was made or ended. */
interface Kept { off: CapabilityId[]; profile: CapabilityId[]; at: number }

const KEPT_MS = 24 * 60 * 60_000;
const SAVE_DELAY_MS = 2_000;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function load(file: string): Map<string, Map<string, Kept>> {
  const threads = new Map<string, Map<string, Kept>>();
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!record(saved) || !record(saved.threads)) return threads;
    for (const [threadId, bots] of Object.entries(saved.threads)) {
      if (!record(bots)) continue;
      const kept = new Map<string, Kept>();
      for (const [botId, row] of Object.entries(bots)) {
        if (!record(row) || !Array.isArray(row.off) || !Array.isArray(row.profile) || typeof row.at !== "number") continue;
        const { off, profile } = row;
        kept.set(botId, { off: CAPABILITY_IDS.filter((id) => off.includes(id)), profile: CAPABILITY_IDS.filter((id) => profile.includes(id)), at: row.at });
      }
      if (kept.size) threads.set(threadId, kept);
    }
  } catch {}
  return threads;
}

/** Where a fork came from, until `botId` has had a turn of its own in it. */
export function forkOrigin(store: Pick<Store, "groupByThread" | "groupTaskByThread" | "taskByThread" | "messagesFor">, threadId: string, botId: string): string | undefined {
  const room = store.groupByThread(threadId);
  if (!room) {
    const task = store.taskByThread(botId, threadId);
    return task?.lastInstanceId === undefined ? task?.origin?.threadId : undefined;
  }
  const origin = store.groupTaskByThread(room.id, threadId)?.origin;
  if (!origin) return undefined;
  const messages = store.messagesFor(threadId), own = messages.slice(messages.findIndex((message) => message.id === origin.messageId) + 1);
  return own.some((message) => message.role === "bot" && message.kind === "text" && message.from?.botId === botId) ? undefined : origin.threadId;
}

export function createConversationCapabilities({ file, now = Date.now, originOf, effective = (bot) => bot, connected = (bot) => bot }: ConversationCapabilitiesDeps) {
  const threads = load(file), current = (bot: SwitchedBot) => capabilitiesOff(connected(effective(bot)));
  const profileOf = ({ id, capabilityProfile }: SwitchedBot) => capabilitiesOff(effective({ id, capabilityProfile }));
  /** The profile's list each prepared turn went by, until it is sent. */
  const prepared = new WeakMap<SwitchedBot, CapabilityId[]>();
  /** Whose request each conversation made last: the one a keep-warm request or the end of a turn stands for. */
  const lastAsked = new Map<string, string>();
  let changed = false;
  let timer: NodeJS.Timeout | undefined;
  let writing: Promise<void> = Promise.resolve();

  const standing = (kept: Kept | undefined) => kept && now() - kept.at < CACHE_TTL_MS ? kept.profile : undefined;

  function profileFor(bot: SwitchedBot, threadId: string, reset: boolean): CapabilityId[] {
    const kept = threads.get(threadId)?.get(bot.id);
    if (kept) return (reset ? undefined : standing(kept)) ?? profileOf(bot);
    // A fork's first turn always starts a session, so that reset says nothing about its list.
    const origin = originOf(threadId, bot.id);
    return (origin === undefined ? undefined : standing(threads.get(origin)?.get(bot.id))) ?? profileOf(bot);
  }

  function prune(): void {
    for (const [threadId, bots] of threads) {
      for (const [botId, { at }] of bots) if (now() - at >= KEPT_MS) bots.delete(botId);
      if (!bots.size) forget(threadId);
    }
  }

  function forget(threadId: string): boolean {
    lastAsked.delete(threadId);
    return threads.delete(threadId);
  }

  async function save(): Promise<void> {
    if (!changed) return;
    changed = false;
    const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    try {
      prune();
      const saved = Object.fromEntries([...threads].map(([threadId, bots]) => [threadId, Object.fromEntries(bots)]));
      await writeFile(tmp, JSON.stringify({ threads: saved }), { mode: 0o600 });
      await rename(tmp, file);
    } catch (error) {
      changed = true;
      await unlink(tmp).catch(() => {});
      console.warn(`[conversation-capabilities] could not save: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function flush(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = undefined;
    return writing = writing.then(save);
  }

  function saveSoon(): void {
    changed = true;
    timer ??= setTimeout(() => void flush(), SAVE_DELAY_MS);
    timer.unref?.();
  }

  return {
    /** A copy of `bot` with the switches this turn goes by. It keeps nothing: `sent` does. Privacy: the bot's box reads
     * Memory's switch as it is, so its prompt never disagrees with it. */
    forTurn<T extends SwitchedBot>(bot: T, threadId: string, { reset = false }: { reset?: boolean } = {}): T {
      const profile = profileFor(bot, threadId, reset), linked = connected(bot), own = capabilitiesOff(linked);
      const toolsOff = CAPABILITY_IDS.filter((id) => id !== "memory" && (own.includes(id) || (profile.includes(id) && !bot.toolsOn?.includes(id))));
      const asked = { ...bot, toolsOff: toolsOff.length ? toolsOff : undefined, memoryEnabled: bot.memoryEnabled !== false,
        ...(linked.notConnected ? { notConnected: linked.notConnected.filter((id) => !(profile as readonly string[]).includes(id) || bot.toolsOn?.includes(id)) } : {}) };
      prepared.set(asked, profile);
      return asked;
    },
    /** What the request running there was made without, however long it runs. */
    offInTurn: (bot: SwitchedBot, threadId: string): CapabilityId[] => threads.get(threadId)?.get(bot.id)?.off ?? current(bot),
    /** The turn prepared for `asked`, which forTurn returned, goes to the engine now. */
    sent(asked: SwitchedBot, threadId: string): void {
      const bots = threads.get(threadId) ?? new Map<string, Kept>();
      threads.set(threadId, bots.set(asked.id, { off: capabilitiesOff(asked), profile: prepared.get(asked) ?? profileOf(asked), at: now() }));
      lastAsked.set(threadId, asked.id);
      saveSoon();
    },
    /** The engine finished a request there: a turn's last one, or one that keeps the cache warm. */
    requested(threadId: string): void {
      const kept = threads.get(threadId)?.get(lastAsked.get(threadId) ?? "");
      if (!kept) return;
      kept.at = now();
      saveSoon();
    },
    storeChanged(change: StoreChange): void {
      if (change.type === "thread.deleted") {
        if (forget(change.threadId)) saveSoon();
      } else if (change.type === "bot.deleted") {
        for (const [threadId, bots] of threads) {
          if (!bots.delete(change.botId)) continue;
          if (!bots.size) forget(threadId);
          saveSoon();
        }
      }
    },
    flush,
  };
}

export type ConversationCapabilities = ReturnType<typeof createConversationCapabilities>;
