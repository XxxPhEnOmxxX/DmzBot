// What someone had forgotten is kept as a keyed hash and its length, never as the words. A text mentions it when a run
// of that length, between the same word boundaries passageMatcher asks for, hashes the same.
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { DATA_DIR } from "./config.ts";
import { foldForMatch } from "./memory-entries.ts";

export interface ForgottenHash {
  h: string;
  n: number;
}

function hashKey(): Buffer {
  const file = join(DATA_DIR, "forgotten.key");
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(file, randomBytes(32), { mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return readFileSync(file);
}

const digest = (key: Buffer, folded: string): string => createHmac("sha256", key).update(folded).digest("base64url");

export function forgottenHash(passage: string): ForgottenHash {
  const folded = foldForMatch(passage);
  return { h: digest(hashKey(), folded), n: folded.length };
}

export function mentionsForgotten(forgotten: readonly ForgottenHash[], text: string): boolean {
  if (!forgotten.length) return false;
  const key = hashKey();
  const folded = foldForMatch(text);
  const starts = [...folded.matchAll(/(?<![\p{L}\p{N}])/gu)].map((match) => match.index);
  const ends = new Set([...folded.matchAll(/(?![\p{L}\p{N}])/gu)].map((match) => match.index));
  const hashes = new Set(forgotten.map((entry) => entry.h));
  return [...new Set(forgotten.map((entry) => entry.n))].some((length) =>
    starts.some((start) => ends.has(start + length) && hashes.has(digest(key, folded.slice(start, start + length)))));
}
