import { formatTime } from "@/lib/clock-time";
import { t, tFromServer } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { PERMISSIONS } from "../../shared/identity/permissions";
import type { ServerTextParams } from "../../shared/server-text";

const KNOWN_PERMISSIONS: ReadonlySet<string> = new Set(PERMISSIONS);

function textParams(value: unknown): ServerTextParams | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (!entries.every(([, param]) => typeof param === "string" || typeof param === "number")) return undefined;
  const params = Object.fromEntries(entries) as ServerTextParams;
  // `until` is a moment the server names; `time` is that moment on this device's clock.
  if (typeof params.until === "number") params.time = formatTime(params.until);
  // `permission` is an id the server checks ("usage.manage"): a person reads it by its name on the profiles screen.
  if (typeof params.permission === "string" && KNOWN_PERMISSIONS.has(params.permission)) {
    params.permission = t(`permission.${params.permission}.name` as LocaleKey);
  }
  return params;
}

/** Only `serverError.*` keys are taken, so a server cannot make the app show any other catalog string. */
export function serverErrorText(body: unknown, fallback: string): string {
  const { errorKey, errorParams } = Object(body) as { errorKey?: unknown; errorParams?: unknown };
  if (typeof errorKey !== "string" || !errorKey.startsWith("serverError.")) return fallback;
  return tFromServer(errorKey, fallback, textParams(errorParams));
}
