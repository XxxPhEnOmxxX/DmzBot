// Security: a bot's DuckDB instance runs SQL its bot and the people in its conversations write, so it opens no file but
// what the server put in its stage folder, reaches no address, loads no extension, and its settings cannot be changed.
// The limit is DuckDB's own, on the instance, so it also holds for views and macros saved before it.
//
// Whatever needs more (extensions, URLs, databases, folders) runs in a loader: a separate in-memory instance that lives
// for one load or export and runs only SQL this server composed, never SQL a bot or a person wrote. Its tables reach the
// bot's instance as a DuckDB file in the stage folder. The sqlite extension ignores allowed_directories (DuckDB 1.5.6),
// so it must never load in a bot's instance, and its files are staged copies checked before the loader sees them.
import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import type * as DuckDB from "@duckdb/node-api";

import type { OpenedDataFile } from "./files.ts";
import { quoteLiteral } from "./sql-text.ts";
import type { LoadFrom } from "./types.ts";

export const DATA_STAGE_DIR = "stage";
/** The address schemes data_load takes. */
const REMOTE_PREFIXES = ["http://", "https://", "s3://", "gs://", "az://", "azure://", "r2://", "hf://"];

type Runs = Pick<DuckDB.DuckDBConnection, "run">;

async function limitTo(connection: Runs, places: readonly string[]): Promise<void> {
  // This order: the places cannot change once external access is off, and nothing can after the lock.
  await connection.run(`SET allowed_directories = [${places.map(quoteLiteral).join(", ")}]`);
  await connection.run("SET enable_external_access = false");
}

export async function lockBotInstance(connection: Runs, stageRoot: string): Promise<void> {
  await limitTo(connection, [stageRoot]);
  await connection.run("SET lock_configuration = true");
}

/** After its extensions loaded. Postgres and MySQL refuse to attach with external access off, so only they keep it. */
export async function lockLoader(connection: Runs, stage: string, from: LoadFrom): Promise<void> {
  if (from.kind !== "database") await limitTo(connection, [stage, ...(from.kind === "folder" ? from.roots : from.kind === "url" ? REMOTE_PREFIXES : [])]);
  await connection.run("SET lock_configuration = true");
}

/** The real path, because DuckDB compares real paths. */
export function stageRoot(temporary: string): string {
  const root = join(temporary, DATA_STAGE_DIR);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  return realpathSync.native(root);
}

/** One load's or export's folder, removed when `work` settles either way. */
export async function withStage<T>(root: string, work: (dir: string) => Promise<T>): Promise<T> {
  const dir = join(root, randomUUID());
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch((error) => console.warn(`data: could not clear ${dir}: ${String(error)}`));
  }
}

/** DuckDB picks a reader and a decompressor by suffix, so the copy keeps the source's. */
export async function stageFile(dir: string, file: OpenedDataFile, wal: OpenedDataFile | undefined, signal: AbortSignal | undefined): Promise<string> {
  const path = join(dir, `source${/(?:\.[A-Za-z0-9]{1,10}){0,2}$/.exec(basename(file.path))![0]}`);
  const copy = (from: OpenedDataFile, to: string) => pipeline(from.handle.createReadStream({ start: 0, autoClose: false }), createWriteStream(to, { mode: 0o600 }), { signal });
  await copy(file, path);
  if (wal) await copy(wal, `${path}-wal`);
  return path;
}
