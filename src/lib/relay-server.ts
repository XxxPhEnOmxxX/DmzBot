// The page's way to its own server's `/api` routes: a plain same-origin request.
// It imports nothing: server code type-checks src/lib/composer-attachments.ts, whose uploads come through here.

/** An EventSource as the live events transport uses it (src/lib/live-events.ts): the browser's own, or one over a
 * WebSocket. */
export interface LiveEventSourceLike {
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null;
  close: () => void;
}

/** `fetch` for a path on this page's own server. */
export async function serverFetch(path: string, init?: RequestInit): Promise<Response> {
  // Called as the caller called it: with no options when it gave none.
  return init ? fetch(path, init) : fetch(path);
}
