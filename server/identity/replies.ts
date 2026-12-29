// How the answers of the identity services go over HTTP: the status, the catalogue sentence and, where the caller has
// to wait, Retry-After.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ZodType } from "zod";

import { json, readBody } from "../harness/http.ts";
import { userError, type UserErrorKey } from "../user-errors.ts";

const REFUSALS: Record<string, [number, UserErrorKey]> = {
  refused: [400, "serverError.identity.refused"],
  expired: [410, "serverError.identity.expired"],
  link: [400, "serverError.identity.link"],
  password: [400, "serverError.identity.password"],
  throttled: [429, "serverError.identity.throttled"],
  wait: [429, "serverError.identity.throttled"],
  limit: [429, "serverError.identity.throttled"],
  busy: [503, "serverError.identity.busy"],
  reauth_required: [401, "serverError.identity.reauthRequired"],
  forbidden: [403, "serverError.identity.forbidden"],
  blocked: [403, "serverError.identity.blocked"],
  email: [400, "serverError.identity.email"],
  exists: [409, "serverError.identity.exists"],
  missing: [404, "serverError.identity.missing"],
  owner: [403, "serverError.identity.owner"],
  "last-manager": [409, "serverError.identity.lastManager"],
  grant: [403, "serverError.identity.grant"],
  above: [403, "serverError.identity.above"],
  "arrival-denied": [403, "serverError.identity.arrivalDenied"],
  "arrival-missing": [404, "serverError.identity.arrivalMissing"],
  self: [403, "serverError.identity.self"],
  exception: [400, "serverError.identity.exception"],
  permission: [403, "serverError.identity.permission"],
  "in-use": [409, "serverError.identity.inUse"],
  name: [409, "serverError.identity.profileName"],
  "too-many": [409, "serverError.identity.tooManyProfiles"],
  fixed: [403, "serverError.identity.fixedProfile"],
  changed: [409, "serverError.identity.profileChanged"],
  domain: [400, "serverError.identity.domain"],
  env: [409, "serverError.identity.smtpEnv"],
  mail: [502, "serverError.identity.mail"],
  invalid: [400, "serverError.identity.invalid"],
  origin: [403, "serverError.identity.origin"],
};

/** What a limit that names no time of its own asks the caller to wait. */
const LIMIT_WAIT_SECONDS = 3600;

export interface Outcome {
  status: string;
  retryAfterSeconds?: number;
  until?: number;
  reason?: string;
  detail?: string;
  /** A permission the caller lacked, or the number of people a refusal counts. */
  permission?: string;
  count?: number;
}

/** Answers a refusal. False when the outcome is not one, and the route is left to answer. */
export function refused(res: ServerResponse, outcome: Outcome, statusFor: Partial<Record<string, number>> = {}): boolean {
  const found = REFUSALS[outcome.status];
  if (!found) return false;
  const [status, key] = found;
  const wait = outcome.retryAfterSeconds ?? (outcome.status === "limit" ? LIMIT_WAIT_SECONDS : undefined);
  if (wait !== undefined) res.setHeader("retry-after", String(wait));
  const params: Record<string, string | number> | undefined = outcome.permission !== undefined ? { permission: outcome.permission } : outcome.count !== undefined ? { count: outcome.count } : undefined;
  json(res, statusFor[outcome.status] ?? status, {
    ...userError(key, params),
    ...(outcome.status === "changed" ? { code: "profile_changed" } : {}),
    ...(outcome.status === "permission" && outcome.permission !== undefined ? { permission: outcome.permission } : {}),
    ...(outcome.status === "reauth_required" ? { code: "reauth_required" } : {}),
    ...(outcome.until !== undefined ? { until: outcome.until } : {}),
    ...(outcome.reason !== undefined ? { reason: outcome.reason } : {}),
    ...(outcome.detail !== undefined ? { detail: outcome.detail } : {}),
  });
  return true;
}

/** The request's body as `schema` takes it, or null when it was answered 400. */
export async function parsed<T>(req: IncomingMessage, res: ServerResponse, schema: ZodType<T>, limit?: number): Promise<T | null> {
  const result = schema.safeParse(await readBody(req, limit));
  if (result.success) return result.data;
  refused(res, { status: "invalid" });
  return null;
}
