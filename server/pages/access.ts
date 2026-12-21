// The credential for the pages service: a token route's address and the bearer sent to it. This server holds none, so
// only tests and a future public-link feature (2026-12-21-03) supply one. It is never written to config, sent to a
// client, or given to an engine. No Cloudflare credential is held here.

export type PagesAccess = { url: string; token: string };

/** The headers that prove a request to the token route. */
export function pagesAuthHeaders(access: PagesAccess): Record<string, string> {
  return { authorization: `Bearer ${access.token}` };
}
