// What someone had forgotten is kept as a keyed hash and how many word ends it spans, never as the words. A text
// mentions it when a run over that many ends, between the same boundaries passageMatcher asks for, hashes the same.
import { createHmac, createSecretKey, randomBytes, type KeyObject } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { DATA_DIR } from "./config.ts";
import { foldForMatch } from "./memory-entries.ts";

export interface ForgottenHash {
  h: string;
  n: number;
}

// One hash per start and per span length, on the server's thread: the span is capped to keep that small. A longer
// passage is known by its beginning.
const MAX_SPAN = 8;
const WORD_END = /(?<! )(?![\p{L}\p{N}])/gu;
const WORD_START = /(?<![\p{L}\p{N}])(?! )/gu;

const positions = (folded: string, boundary: RegExp): number[] => [...folded.matchAll(boundary)].map((match) => match.index);

function hashKey(): KeyObject {
  const file = join(DATA_DIR, "forgotten.key");
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(file, randomBytes(32), { mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return createSecretKey(readFileSync(file));
}

const digest = (key: KeyObject, folded: string): string => createHmac("sha256", key).update(folded).digest("base64url");

export function forgottenHash(passage: string): ForgottenHash {
  const folded = foldForMatch(passage);
  const ends = positions(folded, WORD_END).filter((end) => end > 0);
  const span = Math.min(ends.length, MAX_SPAN);
  return { h: digest(hashKey(), folded.slice(0, ends[span - 1])), n: span };
}

export function mentionsForgotten(forgotten: readonly ForgottenHash[], text: string): boolean {
  if (!forgotten.length) return false;
  const key = hashKey();
  const folded = foldForMatch(text);
  const ends = positions(folded, WORD_END);
  const hashes = new Set(forgotten.map((entry) => entry.h));
  const spans = [...new Set(forgotten.map((entry) => entry.n))];
  const missed = new Set<string>();
  let next = 0;
  for (const start of positions(folded, WORD_START)) {
    while (next < ends.length && ends[next]! <= start) next += 1;
    for (const span of spans) {
      const end = ends[next + span - 1];
      if (end === undefined) continue;
      const run = folded.slice(start, end);
      if (missed.has(run)) continue;
      if (hashes.has(digest(key, run))) return true;
      missed.add(run);
    }
  }
  return false;
}
