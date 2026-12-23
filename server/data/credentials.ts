// Security: an address given to data_load may carry a password or a token. It reaches the database or the site it names,
// and nothing else: not the sheet's record of the source, and not a failure, which DuckDB words with the address inside.
import type { DataError } from "../../shared/data-surface.ts";

const DSN_PASSWORD = /\b(password|passwd|pwd|sslpassword)\s*=\s*('[^']*'|\S+)/gi;
const SECRET_PARAMETER = /token|key|secret|password|passwd|pwd|sig|signature|credential|auth|^x-amz-/i;
/** For an address `URL` cannot read: up to the last @, since a password written as it is may hold one, or a slash. */
const USERINFO = /:\/\/([^/@:]+):(.*)@/;
/** Below this a parameter's value is a word like `asc`, and masking it everywhere would only garble the failure. */
const PARAMETER_SECRET_MIN = 6;

/** Removes userinfo passwords, `password=` in a DSN, and query parameters that carry tokens or signatures. */
export function stripCredentials(source: string): string {
  const dsn = source.replace(DSN_PASSWORD, "$1=***");
  try {
    const url = new URL(dsn);
    if (url.password) url.password = "";
    // Listed first: setting a repeated parameter removes its other entries while they would be read.
    const keys = [...url.searchParams.keys()];
    for (const key of keys) if (SECRET_PARAMETER.test(key)) url.searchParams.set(key, "***");
    return url.href;
  } catch {
    return dsn.replace(USERINFO, "://$1@");
  }
}

const decoded = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

/** Every form a credential of this address may appear in: as written, decoded, encoded again, and inside a SQL literal. */
function credentialsIn(source: string): string[] {
  const found = [...source.matchAll(DSN_PASSWORD)].map((match) => match[2]!.replace(/^'(.*)'$/, "$1"));
  const userinfo = USERINFO.exec(source);
  if (userinfo) found.push(userinfo[2]!);
  try {
    const url = new URL(source);
    found.push(url.password);
    for (const pair of url.search.slice(1).split("&")) {
      const [key = "", ...value] = pair.split("=");
      if (SECRET_PARAMETER.test(decoded(key)) && value.join("=").length >= PARAMETER_SECRET_MIN) found.push(value.join("="));
    }
  } catch { /* the two patterns above read what URL cannot */ }
  const forms = found.filter(Boolean).flatMap((value) => [value, decoded(value), encodeURIComponent(decoded(value))]);
  return [...new Set(forms.flatMap((value) => [value, value.replaceAll("'", "''")]))].sort((a, b) => b.length - a.length);
}

/** The failure with the address as `stripCredentials` shows it, and its credentials masked where they stand alone. */
export function withoutCredentials(error: DataError, source: string): DataError {
  const secrets = credentialsIn(source);
  if (!secrets.length) return error;
  const shown = stripCredentials(source);
  const clean = (text: string) => secrets.reduce((out, secret) => out.replaceAll(secret, "***"), text.replaceAll(source, shown).replaceAll(source.replaceAll("'", "''"), shown.replaceAll("'", "''")));
  return {
    ...error,
    message: clean(error.message),
    ...(error.sql === undefined ? {} : { sql: clean(error.sql) }),
    ...(error.hint === undefined ? {} : { hint: clean(error.hint) }),
    ...(error.candidates ? { candidates: error.candidates.map(clean) } : {}),
  };
}
