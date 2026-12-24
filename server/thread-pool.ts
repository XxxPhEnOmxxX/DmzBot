// libuv's pool, which file reads, DNS lookups, password hashing and every DuckDB statement share. Its size is read once,
// at the pool's first use, so only whatever starts the server process can set it.

/** As libuv reads UV_THREADPOOL_SIZE: `atoi`, unsigned, between 1 and 1024, and 4 when unset. */
export function threadPoolSize(value: string | undefined): number {
  if (value === undefined) return 4;
  const asked = Number.parseInt(value, 10) || 0;
  return asked < 0 ? 1024 : Math.min(1024, Math.max(1, asked));
}

const SERVER_THREADS = 16;

/** What the launcher starts the server with: the operator's size, or the default for none and for what is not one. */
export function launchedThreadPoolSize(value: string | undefined): string {
  return value !== undefined && /^[1-9]\d*$/.test(value) && Number(value) <= 1024 ? value : String(SERVER_THREADS);
}
