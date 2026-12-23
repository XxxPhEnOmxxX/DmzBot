import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Downloads the DuckDB extensions the database load job's tests use, once and before them, so that a slow or failing
// download is retried and named here rather than inside a test. The tests copy them from the folder
// (server/testing/duckdb-extensions.ts). DuckDB checks each one's signature when it loads it.
// Usage: node scripts/ci-duckdb-extensions.mjs <folder>
const EXTENSIONS = ["postgres", "mysql", "sqlite", "excel"];
/** The waits between attempts, in milliseconds: one more attempt than waits. */
const WAITS_MS = [5_000, 15_000];

export async function withAttempts(work, { wait = sleep } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= WAITS_MS.length) throw error;
      console.warn(`Attempt ${attempt + 1} failed, trying again in ${WAITS_MS[attempt] / 1000} s: ${error instanceof Error ? error.message : error}`);
      await wait(WAITS_MS[attempt]);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) throw new Error("Usage: node scripts/ci-duckdb-extensions.mjs <folder>");
  const { DuckDBInstance, version } = createRequire(import.meta.url)("@duckdb/node-api");
  const directory = join(resolve(folder), version());
  mkdirSync(directory, { recursive: true });
  const instance = await DuckDBInstance.create(":memory:", { extension_directory: directory });
  const connection = await instance.connect();
  for (const extension of EXTENSIONS) {
    await withAttempts(() => connection.run(`INSTALL ${extension} FROM core`));
    console.log(`${extension} (DuckDB ${version()})`);
  }
  connection.closeSync();
  instance.closeSync();
}
