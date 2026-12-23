// Native protocol logs keep the shape of credentials, never their values: they get pasted into issues.

const SECRET_KEY_PARTS = ["token", "secret", "password", "passwd", "apikey", "api_key", "authorization", "auth_token"];

export function isSecretName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower === "dmz_gate_upstream" || lower === "dmz_remote_mcp_server" || lower.startsWith("dmz_remote_mcp_config_")) return true;
  if (SECRET_KEY_PARTS.some((part) => lower.includes(part))) return true;
  return /(^|[_.-])keys?$/.test(lower);
}

import { mask, maskAddressSignatures, redactSecretsInText, redactTechnicalText } from "../shared/redact.ts";

export { addHeldSecretScrubber, HELD_SECRET_MASK, mask, redactParams, redactSecretsInText, redactTechnicalText, scrubHeldSecrets, setHeldSecretMates } from "../shared/redact.ts";

export const redactSecrets = (input: unknown): unknown => redacted(input, redactSecretsInText);

/** For a log's record: a signed address loses its signature too. */
export const redactForLog = (input: unknown): unknown => redacted(input, redactTechnicalText);

/** Rows kept with their addresses whole, as a screen reads them; an export takes the rows themselves. */
export function forScreen<T>(rows: T): T {
  if (typeof rows === "string") return maskAddressSignatures(rows) as T;
  if (rows === null || typeof rows !== "object") return rows;
  if (Array.isArray(rows)) return rows.map(forScreen) as T;
  return Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, forScreen(value)])) as T;
}

function redacted(input: unknown, clean: (text: string) => string, depth = 0): unknown {
  if (typeof input === "string") return clean(input);
  if (depth > 12 || input === null || typeof input !== "object") return input;

  if (Array.isArray(input)) {
    return input.map((item) => {
      if (
        item !== null &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        typeof (item as { name?: unknown }).name === "string" &&
        typeof (item as { value?: unknown }).value === "string"
      ) {
        const entry = item as { name: string; value: string };
        // A non-secret name does not clear the value: it still gets the content pass.
        return isSecretName(entry.name)
          ? { ...entry, value: mask(entry.value) }
          : { ...entry, value: clean(entry.value) };
      }
      return redacted(item, clean, depth + 1);
    });
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (typeof value === "string" && isSecretName(key)) {
      out[key] = mask(value);
      continue;
    }
    out[key] = redacted(value, clean, depth + 1);
  }
  return out;
}
