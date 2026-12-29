const refused = new Set<string>();

/** The server refused this person for what they may do, as the answer's own fields say: the route table's `permission`, or
 * the missing scope of the older routes. The words are never read, for they are said in the person's language. */
export function lacksAdminScope(cause: unknown): boolean {
  const { status, body } = Object(cause) as { status?: unknown; body?: { code?: unknown; errorKey?: unknown } };
  return status === 403 && (body?.code === "permission" || body?.errorKey === "serverError.auth.lacksScope");
}

/** What this person may do was read again: what was refused may be theirs now. */
export function forgetRefusals(): void {
  refused.clear();
}

/** Asks for `route` until the server says this person may not; from then on answers `refusedAnswer`
 * without asking again. */
export async function unlessRefused<T>(route: string, request: () => Promise<T>, refusedAnswer: T): Promise<T> {
  if (refused.has(route)) return refusedAnswer;
  try {
    return await request();
  } catch (cause) {
    if (!lacksAdminScope(cause)) throw cause;
    refused.add(route);
    return refusedAnswer;
  }
}
