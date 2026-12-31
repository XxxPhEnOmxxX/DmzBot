// What the messengers never keep in the clear: ids, phones, names, credentials, sessions and content that waits. Security:
// the key is a 0600 file of its own, so the database alone, or a copy of it, reveals none of them.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";

export const MESSENGERS_KEY_FILE = "messengers-key";

export type SealPurpose = "contact" | "person" | "conversation" | "member" | "incoming" | "outgoing" | "ask" | "secret" | "cursor" | "address" | "session" | "account" | "matter" | "message-left" | "trigger-event" | "key-check" | "group-call" | "group-leave";

export interface Seal {
  /** `bound` ties the value to its row: sealed for one row, it does not open in another. */
  seal(purpose: SealPurpose, bound: string, value: string | Uint8Array): Uint8Array;
  /** Null when it was not sealed by this key for this row. */
  open(purpose: SealPurpose, bound: string, sealed: Uint8Array): Buffer | null;
  /** The same id in the same space always gives the same reference, which tells nothing about it without the key. */
  refOf(space: string, id: string): string;
}

const NONCE = 12, TAG = 16;

function sealWith(key: Buffer): Seal {
  const keys = new Map<string, Buffer>();
  const keyFor = (use: string): Buffer => {
    let own = keys.get(use);
    if (!own) keys.set(use, own = Buffer.from(hkdfSync("sha256", key, "", `dmzbot/messengers/${use}`, 32)));
    return own;
  };
  return {
    seal(purpose, bound, value) {
      const nonce = randomBytes(NONCE), cipher = createCipheriv("aes-256-gcm", keyFor(`seal/${purpose}`), nonce);
      cipher.setAAD(Buffer.from(bound));
      return Buffer.concat([nonce, cipher.update(value), cipher.final(), cipher.getAuthTag()]);
    },
    open(purpose, bound, sealed) {
      if (sealed.length < NONCE + TAG) return null;
      const data = Buffer.from(sealed);
      try {
        const decipher = createDecipheriv("aes-256-gcm", keyFor(`seal/${purpose}`), data.subarray(0, NONCE), { authTagLength: TAG });
        decipher.setAAD(Buffer.from(bound));
        decipher.setAuthTag(data.subarray(-TAG));
        return Buffer.concat([decipher.update(data.subarray(NONCE, -TAG)), decipher.final()]);
      } catch { return null; }
    },
    refOf: (space, id) => createHmac("sha256", keyFor("ref")).update(JSON.stringify([space, id])).digest("base64url"),
  };
}

/** The key beside the database; null when it is missing or damaged. */
export function readSeal(dataDir: string): Seal | null {
  try {
    const key = readFileSync(join(dataDir, MESSENGERS_KEY_FILE), "utf8").trim();
    return /^[a-f0-9]{64}$/.test(key) ? sealWith(Buffer.from(key, "hex")) : null;
  } catch { return null; }
}

/** A new key in place of whatever is there: what the old one sealed never opens again. */
export function createSeal(dataDir: string): Seal {
  const key = randomBytes(32);
  mkdirSync(dataDir, { recursive: true });
  writeFileAtomic(join(dataDir, MESSENGERS_KEY_FILE), `${key.toString("hex")}\n`, { mode: 0o600 });
  return sealWith(key);
}
