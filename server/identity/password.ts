// Passwords of server mode: the rules, the scrypt hash and a cap on how much hashing runs at once.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const MIN_CHARACTERS = 12;
const MAX_CHARACTERS = 128;
/** A name or server name shorter than this is part of too many passwords to refuse them for it. */
const MIN_CONTEXT_CHARACTERS = 3;
const COST = { ln: 17, r: 8, p: 1 };
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const STORED = /^scrypt\$ln=(\d+),r=(\d+),p=(\d+)\$([\w-]+)\$([\w-]+)$/;
const MAX_RUNNING = 2;
const MAX_WAITING = 32;

export type PasswordRefusal = "short" | "long" | "common" | "email" | "name" | "server";

export interface PasswordContext {
  email: string;
  name: string;
  serverName: string;
}

/** Every hash and check runs on this form, so the same characters typed two ways are one password. */
export function normalizePassword(password: string): string {
  return password.normalize("NFC");
}

const folded = (value: string) => value.normalize("NFC").trim().toLowerCase();

let common: Set<string> | undefined;

/** Beside this module in a checkout; under identity/ beside the bundled server. */
function commonPasswords(): Set<string> {
  if (common) return common;
  const beside = new URL("./common-passwords.txt", import.meta.url);
  const file = existsSync(beside) ? beside : new URL("./identity/common-passwords.txt", import.meta.url);
  // The first line says where the list comes from.
  const [, ...entries] = readFileSync(file, "utf8").split(/\r?\n/);
  common = new Set(entries.filter(Boolean).map(folded));
  return common;
}

/** Why this password may not be used, or null when it may. */
export function passwordRefusal(password: string, context: PasswordContext): PasswordRefusal | null {
  const normalized = normalizePassword(password);
  const characters = [...normalized].length;
  if (characters < MIN_CHARACTERS) return "short";
  if (characters > MAX_CHARACTERS) return "long";
  const candidate = normalized.toLowerCase();
  if (commonPasswords().has(candidate)) return "common";
  const parts = [["email", context.email], ["name", context.name], ["server", context.serverName]] as const;
  for (const [reason, value] of parts) {
    const part = folded(value);
    if ([...part].length >= MIN_CONTEXT_CHARACTERS && candidate.includes(part)) return reason;
  }
  return null;
}

export class PasswordQueueFull extends Error {
  readonly retryAfterSeconds = 5;

  constructor() {
    super("too many password checks are waiting");
    this.name = "PasswordQueueFull";
  }
}

let running = 0;
const waiting: Array<() => void> = [];

async function limited<T>(work: () => Promise<T>): Promise<T> {
  if (running < MAX_RUNNING) running += 1;
  else if (waiting.length < MAX_WAITING) await new Promise<void>((resume) => waiting.push(resume));
  else throw new PasswordQueueFull();
  try {
    return await work();
  } finally {
    // A waiting call takes this slot over, so the count stays as it is.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

function derive(password: string, salt: Buffer, length: number, cost: typeof COST): Promise<Buffer> {
  const N = 2 ** cost.ln;
  // Node refuses the 128 MiB that N=2^17 needs unless it is allowed here.
  const options = { N, r: cost.r, p: cost.p, maxmem: 256 * N * cost.r };
  return new Promise((resolve, reject) => {
    scrypt(password, salt, length, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** `scrypt$ln=17,r=8,p=1$<salt>$<key>`: the cost travels with the hash, so it can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await limited(() => derive(normalizePassword(password), salt, KEY_BYTES, COST));
  return `scrypt$ln=${COST.ln},r=${COST.r},p=${COST.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** A hash no password matches, at the cost of a real one: checked when there is no account to check. */
export const unmatchableHash = (): string =>
  `scrypt$ln=${COST.ln},r=${COST.r},p=${COST.p}$${randomBytes(SALT_BYTES).toString("base64url")}$${randomBytes(KEY_BYTES).toString("base64url")}`;

/** False for a wrong password and for a hash this code cannot read. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = STORED.exec(stored);
  if (!match) return false;
  const [ln, r, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const salt = Buffer.from(match[4]!, "base64url");
  const expected = Buffer.from(match[5]!, "base64url");
  // A damaged row must not ask for gigabytes of memory.
  if (ln < 1 || ln > 20 || r < 1 || r > 16 || p < 1 || p > 4 || expected.length < 16) return false;
  const key = await limited(() => derive(normalizePassword(password), salt, expected.length, { ln, r, p }));
  return timingSafeEqual(key, expected);
}
