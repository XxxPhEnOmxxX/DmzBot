// How the request gate (server/request-auth.ts) answers a refusal of the table of permissions.
import type { RequestAuthResult } from "../request-auth.ts";
import { userError } from "../user-errors.ts";
import type { Verdict } from "./route-gate.ts";

/** The refusal of the table of permissions, in the words a person reads. */
export function denyRoute(verdict: Extract<Verdict, { allow: false }>, method: string, path: string): RequestAuthResult {
  const code = verdict.code ?? "permission";
  if (code === "permission" && verdict.permission) {
    const { error, errorKey, errorParams } = userError("serverError.identity.permission", { permission: verdict.permission });
    return { auth: null, status: 403, error, errorKey, errorParams, refusal: { code, permission: verdict.permission } };
  }
  const error = `no route: ${method} ${path}`;
  return { auth: null, status: verdict.status === 401 ? 403 : verdict.status, error, refusal: { code } };
}
