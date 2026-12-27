// How many threads one bot runs at once.
import { boxMemory } from "./box-memory.ts";
import { engineMemory } from "./engine-memory.ts";
import { userError, userErrorThrown } from "./user-errors.ts";

export const MAX_CONCURRENT_BOT_THREADS = 20;
const DEFAULT_THREADS_FLOOR = 3, BYTES_PER_DEFAULT_THREAD = 2 * 1024 ** 3;

/** An answer in a conversation, or work done apart from one. */
export type TurnPlace = "reply" | "work";

/** Only work counts against a bot's parallel threads. */
export const takesPlace = (place: TurnPlace): boolean => place === "work";

/** Where the memory gate runs it decides, so only the ceiling applies; elsewhere nothing protects the machine. */
export interface BotThreadsHost { memoryGate: boolean; totalBytes: number }
type SavedThreads = { threads?: { maxConcurrentPerBot?: number } };

/** The memory this server may use: its container's limit where one is set, not the machine's. */
export const botThreadsHost = (): BotThreadsHost => ({ memoryGate: engineMemory.enabled, totalBytes: boxMemory().bytes });

export function defaultBotThreads(host: BotThreadsHost = botThreadsHost()): number {
  if (host.memoryGate) return MAX_CONCURRENT_BOT_THREADS;
  return Math.min(MAX_CONCURRENT_BOT_THREADS, Math.max(DEFAULT_THREADS_FLOOR, Math.round(host.totalBytes / BYTES_PER_DEFAULT_THREAD)));
}

/** Separate work a person or a routine starts. */
export function maxConcurrentBotThreads(cfg: SavedThreads, host: BotThreadsHost = botThreadsHost()): number {
  return cfg.threads?.maxConcurrentPerBot ?? defaultBotThreads(host);
}

/** Work a bot's own turn started (its own thread, a hand-off): held by the same number. */
export function maxConcurrentChildThreads(cfg: SavedThreads, host: BotThreadsHost = botThreadsHost()): number {
  return maxConcurrentBotThreads(cfg, host);
}

export function botThreadLimitText(cfg: SavedThreads, host: BotThreadsHost = botThreadsHost()): string {
  return userError("serverError.turn.threadLimit", { limit: maxConcurrentBotThreads(cfg, host) }).error;
}

/** A turn refused at the bot's parallel threads (409, `thread_limit`), with the key a client words it by. */
export function botThreadLimitRefusal(cfg: SavedThreads, host: BotThreadsHost = botThreadsHost()): Error {
  return Object.assign(userErrorThrown("serverError.turn.threadLimit", { limit: maxConcurrentBotThreads(cfg, host) }), { status: 409, code: "thread_limit" });
}

/** A turn refused because its conversation is already working, or its bot is in a channel (409, `thread_busy`). */
export function turnBusyRefusal(where: "thread" | "room"): Error {
  return Object.assign(userErrorThrown(where === "thread" ? "serverError.turn.threadBusy" : "serverError.turn.roomBusy"), { status: 409, code: "thread_busy" });
}
