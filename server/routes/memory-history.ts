// History, undo and tidy-up of a memory layer in server mode: a person's own (`/memory/mine`) and a room's
// (`/api/groups/<group>/memory/<bot>`). Which layer the request reaches, if any, is asked at each call.
import { flushMemoryJournal, readMemoryJournal, revertMemoryChange, type MemoryJournalEntry } from "../memory-journal.ts";
import { memoryOverview } from "../memory-store.ts";
import type { MemoryUpkeep } from "../memory-upkeep.ts";
import type { RequestAuth } from "../request-auth.ts";
import { userErrorFields } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface MemoryHistoryDeps {
  /** The signed-in person's own layer of a bot they see; null for anyone else. */
  ownLayer(auth: RequestAuth, botId: string): string | null;
  /** The room's layer of a bot in it, while this person reads the room; null otherwise. */
  roomLayer(auth: RequestAuth, groupId: string, botId: string): string | null;
  /** Whether this conversation is one of the room's. */
  ofRoom(groupId: string, threadId: string): boolean;
  upkeepOn(layer: string): boolean;
  upkeep: Pick<MemoryUpkeep, "tidy" | "status">;
  /** Throws the spend limit's own refusal (`code` "spend_cap") when it stops a model call for this layer's bot now. */
  assertWithinLimit(layer: string): void;
  threadTitle(layer: string, threadId: string): string | undefined;
  /** What a person is called; a history never shows their key. */
  nameOf?(person: string): string | undefined;
}

const OWN = /^\/api\/bots\/([\w-]+)\/memory\/mine\/(journal|upkeep|tidy|journal\/([\w-]+)\/revert)$/;
const ROOM = /^\/api\/groups\/([\w-]+)\/memory\/([\w-]+)\/(journal|upkeep|tidy|journal\/([\w-]+)\/revert)$/;

export function createMemoryHistoryRoutes(deps: MemoryHistoryDeps): RouteHandler {
  return async ({ res, url, path, method, auth, json }) => {
    const own = OWN.exec(path), room = own ? null : ROOM.exec(path);
    if (!own && !room) return PASS;
    const [what, entryId] = own ? [own[2]!, own[3]] : [room![3]!, room![4]];
    if (method !== (what === "journal" || what === "upkeep" ? "GET" : "POST")) return PASS;
    const layer = own ? deps.ownLayer(auth, own[1]!) : deps.roomLayer(auth, room![1]!, room![2]!);
    // The visibility gate answers "no such channel" for a room that is hidden: one that never was answers the same.
    if (!layer) return json(res, 404, { error: own ? "no such bot" : "no such channel" });

    // A room's history never shows what came from a conversation that is not the room's.
    const shown = (entry: MemoryJournalEntry) => !room || !entry.threadId || deps.ofRoom(room[1]!, entry.threadId);
    const forClient = (entry: MemoryJournalEntry) => {
      const { before: _before, by, ...visible } = entry;
      const threadTitle = entry.threadId ? deps.threadTitle(layer, entry.threadId) : undefined;
      const name = by ? deps.nameOf?.(by) : undefined;
      return { ...visible, ...(threadTitle ? { threadTitle } : {}), ...(name ? { by: name } : {}) };
    };

    if (what === "upkeep") return json(res, 200, { enabled: deps.upkeepOn(layer), ...deps.upkeep.status(layer) });
    if (what === "tidy") {
      if (!deps.upkeepOn(layer)) return json(res, 409, { error: "Switch on Memory upkeep for this bot first." });
      // Asked here because the tidy-up's own calls fail quietly at the limit, and the person who asked has to be told.
      try {
        deps.assertWithinLimit(layer);
      } catch (error) {
        if (!(error instanceof Error) || (error as { code?: unknown }).code !== "spend_cap") throw error;
        return json(res, 409, { error: error.message, code: "spend_cap", ...userErrorFields(error) });
      }
      const report = await deps.upkeep.tidy(layer);
      await flushMemoryJournal(layer);
      return json(res, 200, { report, overview: memoryOverview(layer) });
    }
    await flushMemoryJournal(layer);
    if (!entryId) {
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
      return json(res, 200, { entries: readMemoryJournal(layer, limit).filter(shown).map(forClient) });
    }
    if (!readMemoryJournal(layer, 500).some((entry) => entry.id === entryId && shown(entry))) return json(res, 404, { error: "no such memory change" });
    const result = revertMemoryChange(layer, entryId);
    if (!result.ok) return json(res, result.status, { error: result.error });
    return json(res, 200, { ok: true, ...result.doc, entry: result.entry ? forClient(result.entry) : null, overview: memoryOverview(layer) });
  };
}
