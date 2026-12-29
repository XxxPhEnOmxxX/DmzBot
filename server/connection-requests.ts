// What a bot is missing (2026-12-27-89): what somebody or something asked to be connected to it and nobody has yet, one
// request for each bot and item. Security: a request gives nothing; only connecting does (studio/connection-operations.ts).
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { userError } from "./user-errors.ts";

/** Open at once for one bot. */
export const MAX_OPEN_REQUESTS = 20;

const requestSchema = z.object({
  bot: z.string().min(1),
  /** The id of what can be connected. */
  item: z.string().min(1),
  /** Where it was asked: the list the bot was made with, the backup it came back from, or the bot itself. */
  origin: z.enum(["model", "backup", "bot"]),
  /** The model that brought it (bot-models.ts). */
  model: z.string().min(1).optional(),
  at: z.number(),
}).strict();
const fileSchema = z.object({ version: z.literal(1), requests: z.array(requestSchema) }).strict();
type Stored = z.infer<typeof requestSchema>;
export type ConnectionRequest = Omit<Stored, "bot">;

export function createConnectionRequests({ file, now = Date.now }: { file: string; now?(): number }) {
  /** Null when the file cannot be read: it is left as it is, for whoever repairs it. */
  let requests: readonly Stored[] | null = [];
  try {
    requests = fileSchema.parse(JSON.parse(readFileSync(file, "utf8"))).requests;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("the list of what bots are missing could not be read:", error instanceof Error ? error.name : "error");
      requests = null;
    }
  }
  function save(next: readonly Stored[]): void {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileAtomic(file, `${JSON.stringify({ version: 1, requests: next }, null, 2)}\n`, { mode: 0o600 });
    requests = next;
  }
  /** Security: connecting to a bot, or deleting it, is never held up by this list. */
  function drop(gone: (one: Stored) => boolean): void {
    if (!requests?.some(gone)) return;
    try {
      save(requests.filter((one) => !gone(one)));
    } catch (error) {
      console.error("the list of what bots are missing could not be saved:", error instanceof Error ? error.name : "error");
    }
  }
  return {
    /** What `bot` is missing, oldest first; null when that cannot be told. */
    openFor: (bot: string): ConnectionRequest[] | null => requests && requests.filter((one) => one.bot === bot).map(({ bot: _bot, ...one }) => one),
    /** Throws when it cannot be kept. Returns the items past the limit, which were not. */
    open(bot: string, items: readonly string[], origin: ConnectionRequest["origin"], model?: string): string[] {
      if (!requests) throw Object.assign(new Error("the list of what bots are missing could not be read"), { status: 503, ...userError("serverError.bot.requestsUnreadable") });
      const next = [...requests], past: string[] = [];
      for (const item of items) {
        const at = next.findIndex((one) => one.bot === bot && one.item === item), request = { bot, item, origin, ...(model ? { model } : {}), at: now() };
        if (at >= 0) next[at] = request;
        else if (next.filter((one) => one.bot === bot).length < MAX_OPEN_REQUESTS) next.push(request);
        else past.push(item);
      }
      if (past.length < items.length) save(next);
      return past;
    },
    close: (bot: string, items: readonly string[]): void => drop((one) => one.bot === bot && items.includes(one.item)),
    forgetBot: (bot: string): void => drop((one) => one.bot === bot),
  };
}
export type ConnectionRequests = ReturnType<typeof createConnectionRequests>;
