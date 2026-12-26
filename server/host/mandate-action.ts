// What the server keeps of a waiting call (ADR 0021): a keyed hash that tells it from another, and a short name of what it
// acts on for the responsible to read.
// Security invariants: the arguments are never kept; the hash is keyed with a secret of this data folder, so a short,
// guessable argument cannot be recovered from the file; the name takes only fields that say where, never the content, and
// every value is redacted of what reads as a secret.
import { createHmac, createSecretKey, randomBytes, type KeyObject } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { redactSecretsInText } from "../redact.ts";

const KEY_FILE = "mandate.key";
/** Fixed: a screen line, not a limit of what runs. */
const VALUE_MAX = 120, TARGET_MAX = 240;
/** The fields that say what is acted on. A body, a text or a message is never one of them. */
const NAMING = ["command", "to", "recipient", "recipient_email", "recipients", "channel", "channel_id", "email", "url", "path", "file", "name", "title", "id", "groupId"];

const stable = (value: unknown): string => JSON.stringify(value ?? null, (_key, one: unknown) =>
  one && typeof one === "object" && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))) : one);

/** An address without its user, query and fragment: those carry tokens. */
function bare(value: string): string {
  try {
    const url = new URL(value);
    return url.host ? `${url.protocol}//${url.host}${url.pathname}` : value;
  } catch {
    return value;
  }
}

/** A cut value ends in "…": whoever reads the name must not take it for the whole one. */
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function actionTarget(args: unknown): string | undefined {
  if (!args || typeof args !== "object") return undefined;
  const named = NAMING.flatMap((field) => {
    const value = (args as Record<string, unknown>)[field];
    const text = (Array.isArray(value) ? value : [value]).filter((one): one is string => typeof one === "string").join(", ");
    return text ? [`${field}: ${cut(redactSecretsInText(bare(text)), VALUE_MAX)}`] : [];
  });
  return named.length ? cut(named.join("; "), TARGET_MAX) : undefined;
}

export function createActionDigest(beside: string) {
  let key: KeyObject | undefined;
  const load = (): KeyObject => {
    const file = join(dirname(beside), KEY_FILE);
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    try {
      writeFileSync(file, randomBytes(32), { mode: 0o600, flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    return createSecretKey(readFileSync(file));
  };
  return (args: unknown): string => createHmac("sha256", (key ??= load())).update(stable(args)).digest("base64url");
}
