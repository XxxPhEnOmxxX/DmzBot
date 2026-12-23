import { cpSync } from "node:fs";
import { join } from "node:path";

/** Puts the extensions the CI job downloaded (scripts/ci-duckdb-extensions.mjs) where an engine over `dataDir` looks for
 * them. Without that folder, each test downloads its own. */
export function useDownloadedExtensions(dataDir: string): void {
  const downloaded = process.env.DMZ_TEST_DUCKDB_EXTENSION_CACHE;
  if (downloaded) cpSync(downloaded, join(dataDir, "duckdb-extensions"), { recursive: true });
}
