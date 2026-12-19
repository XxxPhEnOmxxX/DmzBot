/** A bot's browser belongs to the conversation, so every view of it names the conversation shown. */
export function browserScope(threadId: string | undefined): Record<string, string> {
  return threadId ? { threadId } : {};
}

export function withBrowserScope(path: string, scope: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(scope).toString();
  return query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path;
}
