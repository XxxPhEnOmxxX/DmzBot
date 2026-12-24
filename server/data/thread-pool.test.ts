// DuckDB runs each statement on a thread of Node's own pool, which file reads, DNS lookups and password hashing share.
import { mkdtempSync } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { createDataEngine } from "./engine.ts";

const root = mkdtempSync(join(tmpdir(), "dmz-data-pool-"));
const engine = createDataEngine({ botFolder: (id) => join(root, "bots", id), dataDir: join(root, "data"), env: { ...process.env, DMZ_DUCKDB_MEMORY_LIMIT: "256MiB" } });
/** Ends only when it is interrupted. */
const LONG_QUERY = "SELECT count(*) FROM range(100000000) x, range(100000000) y";
const POOL = Number(process.env.UV_THREADPOOL_SIZE) || 4;

afterAll(async () => {
  if (process.platform === "win32") return;
  await engine.closeAll();
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("long data queries and Node's thread pool", () => {
  it("leaves threads for the server: a file and a host name are still read with as many long queries as the pool has threads", async () => {
    const databases = await Promise.all(Array.from({ length: POOL }, (_, i) => engine.forBot(`long${i}`)));
    // Opened first, one at a time: opening takes the pool too.
    for (const database of databases) await database.run("SELECT 1", { connection: "bot" });
    const abort = new AbortController();
    const running = databases.map((database) => database.run(LONG_QUERY, { connection: "bot", signal: abort.signal }).catch(() => undefined));
    await new Promise((resolve) => setTimeout(resolve, 500));
    // Far above what either takes, and far below the statements' own 30 s timeout.
    const late = new Promise<string>((resolve) => setTimeout(() => resolve("blocked"), 5_000).unref());
    const answered = await Promise.race([Promise.all([stat(root), lookup("localhost")]).then(() => "answered"), late]);
    abort.abort();
    await Promise.all(running);
    expect(answered).toBe("answered");
  }, 60_000);
});
