// What a bot is missing (2026-12-27-89): what somebody or something asked to be connected to it and nobody has yet, one
// request for each bot and item. Security: a request gives nothing; only connecting does (studio/connection-operations.ts).
// A reason can quote its conversation, so the two are one: they come together, and go before the conversation does.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { userError } from "./user-errors.ts";

/** Open at once for one bot. */
export const MAX_OPEN_REQUESTS = 20;
/** For how long nobody is told again of what was refused. */
export const REFUSED_QUIET_MS = 30 * 24 * 60 * 60_000;
/** Who asked for the work, when it was somebody outside: never who. */
export const ASKED_OUTSIDE = "outside";

const requestSchema = z.object({
  bot: z.string().min(1),
  /** The id of what can be connected. */
  item: z.string().min(1),
  /** Where it was asked: the list the bot was made with, the backup or package it came from, or the bot itself. */
  origin: z.enum(["model", "backup", "bot", "package"]),
  /** The model that brought it (bot-models.ts). */
  model: z.string().min(1).optional(),
  /** The bot's own words, of the last time it asked, and where. */
  reason: z.string().min(1).optional(),
  threadId: z.string().min(1).optional(),
  /** Who asked for the work: a person key, or ASKED_OUTSIDE. */
  asked: z.string().min(1).optional(),
  /** Asked with content from outside in the conversation (ADR 0022). */
  readOutside: z.literal(true).optional(),
  /** It is to be switched on in the bot as well (`opens` of connect_bot). */
  opens: z.literal(true).optional(),
  /** Its conversation was deleted, and the reason with it. */
  forgotten: z.literal(true).optional(),
  at: z.number(),
}).strict();
const refusedSchema = z.object({ bot: z.string().min(1), item: z.string().min(1), at: z.number() }).strict();
const fileSchema = z.object({ version: z.literal(1), requests: z.array(requestSchema), refused: z.array(refusedSchema).default([]) }).strict();
type Stored = z.infer<typeof requestSchema>;
type Refused = z.infer<typeof refusedSchema>;
export type ConnectionRequest = Omit<Stored, "bot">;
export type Asked = { threadId: string } & Pick<Stored, "reason" | "asked" | "readOutside" | "opens">;
/** `quiet`: nobody is told, for they were already or it was refused not long ago. */
export type AskOutcome = { state: "opened" | "updated" | "full"; quiet: boolean };

export interface ConnectionRequestsDeps {
  file: string;
  /** What nobody waits for any more: connected, refused, or gone with its bot. */
  closed?(bot: string, items: readonly string[]): void;
  /** The list was written. */
  changed?(): void;
  now?(): number;
}

export function createConnectionRequests({ file, closed, changed, now = Date.now }: ConnectionRequestsDeps) {
  /** Null when the file cannot be read: it is left as it is, for whoever repairs it. */
  let requests: readonly Stored[] | null = [];
  let refused: readonly Refused[] = [];
  try {
    ({ requests, refused } = fileSchema.parse(JSON.parse(readFileSync(file, "utf8"))));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error("the list of what bots are missing could not be read:", error instanceof Error ? error.name : "error");
      requests = null;
    }
  }
  function save(next: readonly Stored[], nextRefused: readonly Refused[] = refused): void {
    const recent = nextRefused.filter((one) => now() - one.at < REFUSED_QUIET_MS);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileAtomic(file, `${JSON.stringify({ version: 1, requests: next, ...(recent.length ? { refused: recent } : {}) }, null, 2)}\n`, { mode: 0o600 });
    requests = next;
    refused = recent;
    changed?.();
  }
  /** Security: connecting to a bot, or deleting it, is never held up by this list. */
  function drop(gone: (one: { bot: string; item: string }) => boolean): void {
    if (!requests || !(requests.some(gone) || refused.some(gone))) return;
    const ended = requests.filter(gone);
    try {
      save(requests.filter((one) => !gone(one)), refused.filter((one) => !gone(one)));
    } catch (error) {
      console.error("the list of what bots are missing could not be saved:", error instanceof Error ? error.name : "error");
    }
    for (const { bot, item } of ended) closed?.(bot, [item]);
  }
  /** Throws when the file cannot be read. */
  function readable(): readonly Stored[] {
    if (!requests) throw Object.assign(new Error("the list of what bots are missing could not be read"), { status: 503, ...userError("serverError.bot.requestsUnreadable") });
    return requests;
  }
  const quietly = (bot: string, item: string) => refused.some((one) => one.bot === bot && one.item === item && now() - one.at < REFUSED_QUIET_MS);
  return {
    /** What `bot` is missing, oldest first; null when that cannot be told. */
    openFor: (bot: string): ConnectionRequest[] | null => requests && requests.filter((one) => one.bot === bot).map(({ bot: _bot, ...one }) => one),
    /** Throws when it cannot be kept. Returns the items past the limit, which were not. */
    open(bot: string, items: readonly string[], origin: ConnectionRequest["origin"], model?: string): string[] {
      const next = [...readable()], past: string[] = [];
      for (const item of items) {
        const at = next.findIndex((one) => one.bot === bot && one.item === item), request = { bot, item, origin, ...(model ? { model } : {}), at: now() };
        if (at >= 0) next[at] = request;
        else if (next.filter((one) => one.bot === bot).length < MAX_OPEN_REQUESTS) next.push(request);
        else past.push(item);
      }
      if (past.length < items.length) save(next);
      return past;
    },
    /** The bot asks for `item` in a conversation. Throws when it cannot be kept. */
    ask(bot: string, item: string, { reason, threadId, asked, readOutside, opens }: Asked): AskOutcome {
      const all = readable(), was = all.find((one) => one.bot === bot && one.item === item);
      if (!was && all.filter((one) => one.bot === bot).length >= MAX_OPEN_REQUESTS) return { state: "full", quiet: true };
      // Security: what somebody outside brought never takes the place of what a person asked for, reason and all.
      if (asked === ASKED_OUTSIDE && was?.asked && was.asked !== ASKED_OUTSIDE) return { state: "updated", quiet: true };
      const request: Stored = { bot, item, origin: "bot", ...(reason ? { reason } : {}), threadId, ...(asked ? { asked } : {}), ...(readOutside ? { readOutside } : {}), ...(opens ? { opens } : {}), at: now() };
      save(was ? all.map((one) => (one === was ? request : one)) : [...all, request]);
      return { state: was ? "updated" : "opened", quiet: Boolean(was) || quietly(bot, item) };
    },
    /** Somebody who could connect it said no. Throws when it cannot be kept. */
    refuse(bot: string, item: string): void {
      const other = (one: { bot: string; item: string }) => one.bot !== bot || one.item !== item;
      save(readable().filter(other), [...refused.filter(other), { bot, item, at: now() }]);
      closed?.(bot, [item]);
    },
    refusedFor: (bot: string): Omit<Refused, "bot">[] => refused.filter((one) => one.bot === bot && quietly(bot, one.item)).map(({ item, at }) => ({ item, at })),
    /** These conversations are about to be deleted. Throws when their text cannot go, and then they must not go either. */
    forgetThreads(threadIds: readonly string[]): void {
      const gone = new Set(threadIds), all = readable();
      if (!all.some((one) => one.threadId && gone.has(one.threadId))) return;
      save(all.map((one) => {
        if (!one.threadId || !gone.has(one.threadId)) return one;
        const { reason: _reason, threadId: _threadId, ...rest } = one;
        return { ...rest, forgotten: true };
      }));
    },
    close: (bot: string, items: readonly string[]): void => drop((one) => one.bot === bot && items.includes(one.item)),
    forgetBot: (bot: string): void => drop((one) => one.bot === bot),
  };
}
export type ConnectionRequests = ReturnType<typeof createConnectionRequests>;
