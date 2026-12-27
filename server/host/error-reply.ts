import { BOT_HELD_CODE, BOT_PAUSED_CODE } from "../../shared/bot-limit.ts";
import { redactTechnicalText } from "../../shared/redact.ts";
import { cloudLimitFields } from "../boat-limit.ts";
import { routeOf } from "../request-context.ts";
import { userError, userErrorFields } from "../user-errors.ts";

const PUBLIC_CODES = ["outside_workspace", "file_too_large", "no_ai", BOT_PAUSED_CODE, BOT_HELD_CODE];

/** What the request handler answers to a thrown error. A status, a catalog sentence or `expose: true` on the error
 * means it was worded for the caller; anything else is a failure nobody planned, whose text stays in the server log.
 * Security invariant: that log line never carries a body, a header or a query string; the path is masked and the
 * stack is redacted. */
export function errorReply(
  error: unknown,
  { method, path }: { method: string; path: string },
  log: (line: string) => void = console.error,
): { status: number; body: Record<string, unknown> } {
  const own = (error as { status?: unknown } | null)?.status;
  const catalog = userErrorFields(error);
  const limit = cloudLimitFields(error);
  const exposed = (error as { expose?: unknown } | null)?.expose === true;
  if (own === undefined && !catalog.errorKey && !exposed) {
    const detail = error instanceof Error ? error.stack ?? error.message : String(error);
    log(`request failed: ${method} ${routeOf(path)}: ${redactTechnicalText(detail)}`);
    return { status: 500, body: { ...userError("serverError.server.unexpected"), ...limit } };
  }
  const status = (own as number | undefined) ?? 500;
  const candidate = (error as { code?: unknown } | null)?.code;
  const code = typeof candidate === "string" && PUBLIC_CODES.includes(candidate) ? candidate : undefined;
  return {
    status,
    body: { error: error instanceof Error ? error.message : String(error), ...(code ? { code } : {}), ...catalog, ...limit },
  };
}
