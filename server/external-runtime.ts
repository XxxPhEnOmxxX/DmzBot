import { createHash, timingSafeEqual } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
type RuntimeBot = { id: string; hidden?: boolean; tasks?: ReadonlyArray<{ threadId: string; archivedAt?: number }> };
type BotLookup = (id: string) => RuntimeBot | null | undefined;
/** `agentId`: registered on the server (host/external-agents.ts), not in the operator's file. */
export type Registration = { botId: string; tokenHash: string; threadId: string; agentId?: string };
export type ExternalRuntimeGrant = Registration;
/** The server's own registrations, beside the file's. */
export type ManagedRegistrations = () => readonly Registration[];
const NONE: ManagedRegistrations = () => [];
const MAX_FILE_BYTES = 1_048_576;
const ID = /^[\w-]{1,128}$/;
export const fingerprint = (token: string) => createHash("sha256").update(token).digest("hex");
const sameFingerprint = (left: string, right: string) => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Read through the descriptor whose permissions were checked: a pipe must not block, nor a path swap replace the file before the read. */
export function fileRegistrations(file: string): Registration[] {
  let fd: number | undefined;
  try {
    fd = openSync(file, constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK));
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return [];
    if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
      console.warn("[comms] ignoring external runtime credentials: use a private file (chmod 600)");
      return [];
    }
    const bytes = Buffer.alloc(stat.size + 1);
    let count = 0;
    for (;;) {
      const read = readSync(fd, bytes, count, bytes.length - count, null);
      if (!read) break;
      count += read;
      if (count > stat.size) return [];
    }
    const parsed: unknown = JSON.parse(bytes.subarray(0, count).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    return Object.entries(parsed).flatMap(([botId, value]) => {
      if (!ID.test(botId) || !value || typeof value !== "object" || Array.isArray(value)) return [];
      const { token, threadId } = value as { token?: unknown; threadId?: unknown };
      if (typeof token !== "string" || token.length < 32 || token.length > 4096 || /\s/.test(token)) return [];
      if (typeof threadId !== "string" || !ID.test(threadId)) return [];
      return [{ botId, tokenHash: fingerprint(token), threadId }];
    });
  } catch {
    return [];
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function resolveRegistration(file: string, tokenHash: string, botForId: BotLookup, managed: ManagedRegistrations): ExternalRuntimeGrant | null {
  const matches = [...fileRegistrations(file), ...managed()].filter(entry => sameFingerprint(entry.tokenHash, tokenHash));
  // A copied secret must not select a different bot based on JSON key order.
  if (matches.length !== 1) return null;
  const registration = matches[0];
  const bot = botForId(registration.botId);
  if (!bot || bot.hidden) return null;
  // There is no durable "main thread" (bot.threadId is the UI selection), so every grant needs an explicit binding.
  const task = bot.tasks?.find(candidate => candidate.threadId === registration.threadId);
  if (!task || task.archivedAt !== undefined) return null;
  return { botId: bot.id, threadId: task.threadId, tokenHash, ...(registration.agentId ? { agentId: registration.agentId } : {}) };
}

export function authorizeExternalRuntime(file: string, header: string | string[] | undefined, botForId: BotLookup, managed = NONE): ExternalRuntimeGrant | null {
  if (typeof header !== "string" || !/^Bearer \S{32,4096}$/.test(header)) return null;
  return resolveRegistration(file, fingerprint(header.slice(7)), botForId, managed);
}

/** Re-check after every wait: the captured identity is not a lease, and rotation, rebinding, deletion and archive apply now. */
export function externalRuntimeIsActive(file: string, grant: ExternalRuntimeGrant, botForId: BotLookup, managed = NONE): boolean {
  const current = resolveRegistration(file, grant.tokenHash, botForId, managed);
  return current?.botId === grant.botId && current.threadId === grant.threadId && current.agentId === grant.agentId;
}
