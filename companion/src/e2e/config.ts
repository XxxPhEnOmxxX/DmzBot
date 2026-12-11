// What turns end-to-end on: the transport key. The desktop app sends it over its private port; a standalone sidecar
// keeps its own key file.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fromB64u } from "./credentials.ts";
import { generateKeyPair, keyPairFromPrivate, type KeyPair } from "./noise.ts";
import { DATA_DIR, ensureDataDir, writeFileAtomic } from "../state.ts";

export interface E2EConfig {
  /** Null turns end-to-end off. */
  transportKey: KeyPair | null;
}

/** The desktop app's `openmausbot:companion-e2e` message: `{transportKey}`, b64u of the 32-byte private
 * scalar. */
export function parseE2EMessage(message: Record<string, unknown>): E2EConfig | null {
  let transportKey: KeyPair | null = null;
  if (message.transportKey !== null) {
    const raw = typeof message.transportKey === "string" ? fromB64u(message.transportKey) : null;
    if (!raw || raw.length !== 32) return null;
    try {
      transportKey = keyPairFromPrivate(raw);
    } catch {
      return null;
    }
  }
  return { transportKey };
}

const KEY_FILE = () => join(DATA_DIR, "e2e-key.json");

/** A standalone sidecar's transport key, created once with mode 0600 beside devices.json. */
export function standaloneTransportKey(): KeyPair {
  const file = KEY_FILE();
  if (existsSync(file)) {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { v?: unknown; privateKey?: unknown };
    const raw = parsed.v === 1 && typeof parsed.privateKey === "string" ? fromB64u(parsed.privateKey) : null;
    if (!raw || raw.length !== 32) throw new Error(`${file} is not a transport key`);
    return keyPairFromPrivate(raw);
  }
  const key = generateKeyPair();
  ensureDataDir();
  writeFileAtomic(file, JSON.stringify({ v: 1, privateKey: key.privateKey.toString("base64url") }));
  return key;
}
