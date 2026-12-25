// Deleting a bot, a room or a channel subject's conversation removes the tables and Data sheet of the layers only it
// could reach: the whole bots/<layer> folder, with no copy kept (2026-12-22-08). A layer is noted on disk before
// anything goes, so one that could not go (its database did not close) is taken at the next start.
//
// Security: a layer goes only while its bot, room or subject is gone, asked again just before; a person's own layers go
// only with the bot. Nothing is reached through a link. No warning names a layer, which may hold a person's key.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import { audienceRoom, audienceSubject, baseBotId, isLayerId, layerAudience, roomAudience, subjectAudience } from "../audience.ts";
import type { DataEngine } from "./types.ts";

export const DATA_CLEANUP_ENV = "DMZ_DATA_CLEANUP";
export const DATA_CLEANUP_FILE = "data-cleanup.json";
const NAME = /^[\w-]{1,500}$/;

/** On unless whoever runs the server turns it off. Removing data cannot be undone, so a value nobody knows turns it off
 * too: a mistyped "off" keeps the data. */
export function dataCleanupOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return ["", "1", "on", "true", "yes"].includes(env[DATA_CLEANUP_ENV]?.trim().toLowerCase() ?? "");
}

export interface DataCleanupDeps {
  dataDir: string;
  env?: NodeJS.ProcessEnv;
  engine: Pick<DataEngine, "withClosed">;
  /** Drops a layer's Data sheet from memory, so nothing writes its folder again. */
  sheets: { forget(layer: string): void };
  owners: { bot(botId: string): boolean; room(groupId: string): boolean; thread(threadId: string): boolean };
  warn?(line: string): void;
}

export interface DataCleanup {
  botGone(botId: string): Promise<void>;
  roomGone(groupId: string): Promise<void>;
  subjectGone(threadId: string): Promise<void>;
  /** At start: the layers noted and not yet removed. Never looks for others. */
  resume(): Promise<void>;
}

function realFolder(path: string): boolean {
  try { return lstatSync(path).isDirectory(); } catch { return false; }
}

const reason = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code ?? "error";

export function createDataCleanup(deps: DataCleanupDeps): DataCleanup {
  const on = dataCleanupOn(deps.env ?? process.env);
  const root = join(deps.dataDir, "bots");
  const file = join(deps.dataDir, DATA_CLEANUP_FILE);
  const warn = deps.warn ?? ((line: string) => console.warn(line));

  /** The noted layers; null while the file cannot be read, and then nothing is removed. */
  function noted(): Set<string> | null {
    try {
      const layers = (JSON.parse(readFileSync(file, "utf8")) as { layers?: unknown }).layers;
      if (Array.isArray(layers)) return new Set(layers.filter((layer): layer is string => typeof layer === "string"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Set();
    }
    warn(`data cleanup: ${DATA_CLEANUP_FILE} cannot be read, so no data is removed; it is left as it is`);
    return null;
  }

  function save(change: (layers: Set<string>) => void): boolean {
    const layers = noted();
    if (!layers) return false;
    change(layers);
    try {
      writeFileAtomic(file, JSON.stringify({ version: 1, layers: [...layers] }), { mode: 0o600 });
      return true;
    } catch (error) {
      warn(`data cleanup: the note could not be saved (${reason(error)})`);
      return false;
    }
  }

  /** Whether nothing that could reach this layer is left. */
  function orphaned(layer: string): boolean {
    if (!deps.owners.bot(baseBotId(layer))) return true;
    if (!isLayerId(layer)) return false;
    const audience = layerAudience(layer), room = audienceRoom(audience), subject = audienceSubject(audience);
    return room !== null ? !deps.owners.room(room) : subject !== null ? !deps.owners.thread(subject) : false;
  }

  async function remove(layer: string): Promise<void> {
    const bot = NAME.test(layer) ? baseBotId(layer) : null;
    // A hand-made or damaged line: never followed, and not repeated in the log.
    if (!bot) warn(`data cleanup: a line of ${DATA_CLEANUP_FILE} is not a layer; it is ignored`);
    if (!bot || !orphaned(layer)) return void save((layers) => layers.delete(layer));
    try {
      deps.sheets.forget(layer);
      const closed = await deps.engine.withClosed(layer, async () => {
        if (!realFolder(root)) throw Object.assign(new Error("not a folder"), { code: "ENOTDIR" });
        // A link here is removed as a link, never what it points at. Windows keeps a just-closed file busy a moment.
        await rm(join(root, layer), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
      });
      if (closed) save((layers) => layers.delete(layer));
      else warn(`data cleanup: a database of bot ${bot} did not close; its tables stay until the next start`);
    } catch (error) {
      warn(`data cleanup: tables of bot ${bot} stay until the next start (${reason(error)})`);
    }
  }

  async function removeAll(matching: (layer: string) => boolean): Promise<void> {
    if (!on || !realFolder(root)) return;
    let found: string[];
    try {
      found = readdirSync(root).filter((name) => NAME.test(name) && matching(name));
    } catch (error) {
      return warn(`data cleanup: the layers could not be listed (${reason(error)})`);
    }
    // Noted before the first await: a stop from here on leaves them for the next start.
    if (!found.length || !save((layers) => { for (const layer of found) layers.add(layer); })) return;
    await Promise.all(found.map(remove));
  }

  return {
    botGone: (botId) => removeAll((layer) => baseBotId(layer) === botId),
    roomGone: (groupId) => removeAll((layer) => isLayerId(layer) && layerAudience(layer) === roomAudience(groupId)),
    subjectGone: (threadId) => removeAll((layer) => isLayerId(layer) && layerAudience(layer) === subjectAudience(threadId)),
    async resume() {
      if (!on) return;
      await Promise.all([...noted() ?? []].map(remove));
    },
  };
}
