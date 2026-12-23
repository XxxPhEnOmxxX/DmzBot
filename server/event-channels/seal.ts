// What event-channels.db never holds in the clear: secrets, waiting fields, what a subject remembers. Security: the key is
// a 0600 file of its own, so the database alone, or a copy of it, reveals none of them.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";

export const CHANNELS_KEY_FILE = "event-channels-key";

export type SealPurpose = "secret" | "token" | "subject" | "batch" | "call" | "cursor";
export type RefPurpose = "subject" | "event" | "check" | "basis" | "item" | "compared" | "summary";

export interface Seal {
  /** `bound` ties the text to its row: a sealed value copied to another row does not open. */
  seal(purpose: SealPurpose, bound: string, text: string): Uint8Array;
  /** Null when it was not sealed by this key for this place. */
  open(purpose: SealPurpose, bound: string, sealed: Uint8Array): string | null;
  /** The same parts always give the same reference, which tells nothing about them without the key. */
  ref(purpose: RefPurpose, ...parts: string[]): string;
}

const NONCE = 12, TAG = 16;

function sealWith(key: Buffer): Seal {
  const keys = new Map<string, Buffer>();
  const keyFor = (use: string): Buffer => {
    let own = keys.get(use);
    if (!own) keys.set(use, own = Buffer.from(hkdfSync("sha256", key, "", `dmzbot/event-channels/${use}`, 32)));
    return own;
  };
  return {
    seal(purpose, bound, text) {
      const nonce = randomBytes(NONCE), cipher = createCipheriv("aes-256-gcm", keyFor(`seal/${purpose}`), nonce);
      cipher.setAAD(Buffer.from(bound));
      return Buffer.concat([nonce, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
    },
    open(purpose, bound, sealed) {
      if (sealed.length < NONCE + TAG) return null;
      const data = Buffer.from(sealed);
      try {
        const decipher = createDecipheriv("aes-256-gcm", keyFor(`seal/${purpose}`), data.subarray(0, NONCE), { authTagLength: TAG });
        decipher.setAAD(Buffer.from(bound));
        decipher.setAuthTag(data.subarray(-TAG));
        return Buffer.concat([decipher.update(data.subarray(NONCE, -TAG)), decipher.final()]).toString("utf8");
      } catch { return null; }
    },
    ref: (purpose, ...parts) => createHmac("sha256", keyFor(`ref/${purpose}`)).update(JSON.stringify(parts)).digest("base64url"),
  };
}

/** The key beside the database; null when it is missing or damaged. */
export function readSeal(dataDir: string): Seal | null {
  try {
    const key = readFileSync(join(dataDir, CHANNELS_KEY_FILE), "utf8").trim();
    return /^[a-f0-9]{64}$/.test(key) ? sealWith(Buffer.from(key, "hex")) : null;
  } catch { return null; }
}

/** A new key in place of whatever is there. */
export function createSeal(dataDir: string): Seal {
  const key = randomBytes(32);
  mkdirSync(dataDir, { recursive: true });
  writeFileAtomic(join(dataDir, CHANNELS_KEY_FILE), `${key.toString("hex")}\n`, { mode: 0o600 });
  return sealWith(key);
}
