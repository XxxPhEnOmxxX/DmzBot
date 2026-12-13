// The client of /api/identity/*: what the screens send and how a refusal comes back. A link's token travels by POST,
// never in an address.
import { t } from "@/lib/i18n";
import { serverErrorText } from "@/lib/server-error";

export interface Refusal {
  status: number;
  /** The sentence to show: the server's own (from the catalogue), or "could not reach the server". */
  message: string;
  errorKey?: string;
  /** `reauth_required`: the session is good, the password has to be asked again. */
  code?: string;
  reason?: string;
  retryAfter?: number;
  until?: number;
  detail?: string;
}
export type Result<T> = { ok: true; data: T } | { ok: false; refusal: Refusal };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export async function identityRequest<T>(method: Method, path: string, body?: unknown): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    return { ok: false, refusal: { status: 0, message: t("identity.error.unreachable") } };
  }
  const answer: unknown = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, data: answer as T };
  const record = Object(answer) as Record<string, unknown>;
  const wait = Number(res.headers.get("retry-after"));
  return {
    ok: false,
    refusal: {
      status: res.status,
      message: serverErrorText(answer, t("identity.error.generic")),
      ...(typeof record.errorKey === "string" ? { errorKey: record.errorKey } : {}),
      ...(typeof record.code === "string" ? { code: record.code } : {}),
      ...(typeof record.reason === "string" ? { reason: record.reason } : {}),
      ...(typeof record.detail === "string" ? { detail: record.detail } : {}),
      ...(typeof record.until === "number" ? { until: record.until } : {}),
      ...(Number.isFinite(wait) && wait > 0 ? { retryAfter: wait } : {}),
    },
  };
}

export const identityGet = <T>(path: string) => identityRequest<T>("GET", path);
export const identityPost = <T>(path: string, body?: unknown) => identityRequest<T>("POST", path, body ?? {});
export const identityPut = <T>(path: string, body?: unknown) => identityRequest<T>("PUT", path, body ?? {});
export const identityPatch = <T>(path: string, body?: unknown) => identityRequest<T>("PATCH", path, body ?? {});
export const identityDelete = <T>(path: string) => identityRequest<T>("DELETE", path);

/** A mailed link's token: read from the fragment, then taken off the address bar and out of this history entry, so it
 * is never kept, shared or sent. Never read from the query. */
export function takeLinkToken(): string | null {
  const token = /^#([A-Za-z0-9_-]{8,128})$/.exec(location.hash)?.[1] ?? null;
  if (location.hash) history.replaceState(history.state ?? null, "", location.pathname + location.search);
  return token;
}

/** Why a password was refused, in words (`reason` of a 400 `password`). */
export function passwordReasonText(reason: string | undefined): string {
  switch (reason) {
    case "short": return t("identity.password.short");
    case "long": return t("identity.password.long");
    case "common": return t("identity.password.common");
    case "email": return t("identity.password.email");
    case "name": return t("identity.password.name");
    case "server": return t("identity.password.server");
    default: return t("identity.password.refused");
  }
}

/** The shortest a password may be. The server decides; this only draws the meter. */
export const PASSWORD_MIN = 12;
