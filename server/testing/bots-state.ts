/** `GET /api/bots` for comparing two whole readings: without the live stream's cursor, which any frame the server sends of
 * its own accord moves. */
export function withoutCursor<T extends object>(state: T): Omit<T, "cursor"> {
  const { cursor: _cursor, ...rest } = state as T & { cursor?: unknown };
  return rest;
}
