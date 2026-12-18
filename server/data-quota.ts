// How full the data folder's volume is, on a server in server mode (2026-12-12-09, Tarefa 1). The installer gives the data
// folder a file system of its own (DATA_QUOTA_GB), so its statfs is this install's quota. From WARN_AT the admins see a
// warning (GET /api/server/disk, server.manage only); from REFUSE_AT the server refuses uploads, the requests that put a
// person's files on disk, so a full disk cannot stop the database, sign-ins or the bots' own writes first. Nothing else
// is refused: chat, sign-in and deleting files go on, and deleting is how an admin makes room.
import type { IncomingMessage, ServerResponse } from "node:http";
import { statfs } from "node:fs/promises";

import { createRouteTable, type Method } from "./identity/route-match.ts";
import { may as mayDo, type RequestAuth } from "./request-auth.ts";
import { PASS, type RouteHandler } from "./routes/table.ts";
import { userError, type UserError } from "./user-errors.ts";

export const WARN_AT = 0.8;
export const REFUSE_AT = 0.95;
/** How often the volume is read again; uploads are judged by the last reading, so a request never waits on statfs. */
export const REFRESH_MS = 30_000;

export type DiskLevel = "ok" | "warn" | "full";
const LEVEL_RANK: Record<DiskLevel, number> = { ok: 0, warn: 1, full: 2 };
export interface VolumeReading { bsize: number; blocks: number; bavail: number }
export interface DataQuotaStatus { level: DiskLevel; usedPercent: number; totalBytes: number; freeBytes: number; at: number }

/** The level of a statfs answer. Free is what the server's user may still write (`bavail`), not the blocks kept for root. */
export function diskLevel(reading: VolumeReading): { level: DiskLevel; usedPercent: number; totalBytes: number; freeBytes: number } {
  const totalBytes = reading.blocks * reading.bsize;
  const freeBytes = Math.min(reading.bavail, reading.blocks) * reading.bsize;
  const used = totalBytes > 0 ? 1 - freeBytes / totalBytes : 1;
  const level: DiskLevel = used >= REFUSE_AT ? "full" : used >= WARN_AT ? "warn" : "ok";
  return { level, usedPercent: Math.round(used * 100), totalBytes, freeBytes };
}

/** A whole segment of a pattern, written through a template so server/testing/api-routes.ts samples it as the route's own id. */
const ANY = ":id";
/** The routes that write a person's file to disk. A new upload route adds its line here. */
export const UPLOAD_ROUTES: ReadonlyArray<{ methods: readonly Method[]; path: string }> = [
  { methods: ["POST"], path: "/api/attachments" },
  { methods: ["POST"], path: `/api/bots/${ANY}/browser/upload` },
  { methods: ["POST", "PUT"], path: "/api/files" },
  { methods: ["PUT"], path: "/api/team-files/file" },
  { methods: ["POST"], path: "/api/share/import" },
];
const UPLOADS = createRouteTable(UPLOAD_ROUTES);

export function isUploadRoute(method: string, path: string): boolean {
  return method !== "GET" && UPLOADS.find(method, path) !== null;
}

/** What a refused upload answers: a sentence the app shows in the person's language (serverError.disk.full). */
export function diskFullRefusal(): UserError & { code: "disk_full" } {
  return { ...userError("serverError.disk.full"), code: "disk_full" };
}

/**
 * The guard server/index.ts runs on each request once the person may reach the route: a full data disk takes no new files.
 * Answers 507 itself (the body is drained, not read) and says whether it did. `reply` is the server's `json`.
 */
export function refuseUploadOnFullDisk(
  quota: DataQuota | null,
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  path: string,
  reply: (res: ServerResponse, status: number, body: unknown) => void,
): boolean {
  if (!quota?.refusesUpload(method, path)) return false;
  req.resume();
  reply(res, 507, diskFullRefusal());
  return true;
}

export interface DataQuota {
  refresh(): Promise<void>;
  refusesUpload(method: string, path: string): boolean;
  status(): DataQuotaStatus | null;
  /** Reads now and then every refreshMs (REFRESH_MS); the timer does not keep the process alive. */
  start(): void;
  stop(): void;
}

export interface DataQuotaOptions {
  dataDir: string;
  read?: (dir: string) => Promise<VolumeReading>;
  log?: (line: string) => void;
  now?: () => number;
  /** How often the volume is read again once started; REFRESH_MS when absent (a test's hook reads faster). */
  refreshMs?: number;
  /** Each time the level rises (ok to warn, warn to full, ok to full), once: the admins' warning. */
  onRise?: (status: DataQuotaStatus) => void;
}

export function createDataQuota(options: DataQuotaOptions): DataQuota {
  const read = options.read ?? ((dir: string) => statfs(dir));
  const log = options.log ?? ((line: string) => console.warn(line));
  const now = options.now ?? Date.now;
  let last: DataQuotaStatus | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function refresh(): Promise<void> {
    let reading: VolumeReading;
    // A failed reading keeps the last one: a passing EIO neither opens uploads on a full disk nor shuts them on an empty one.
    try { reading = await read(options.dataDir); } catch { return; }
    const next = { ...diskLevel(reading), at: now() };
    if (next.level !== last?.level) {
      log(next.level === "ok"
        ? `data disk: ${next.usedPercent} % used`
        : `data disk: ${next.usedPercent} % used, ${next.level === "full" ? "uploads are refused" : "admins are warned"}`);
    }
    const rose = LEVEL_RANK[next.level] > LEVEL_RANK[last?.level ?? "ok"];
    last = next;
    if (rose) options.onRise?.(next);
  }

  return {
    refresh,
    refusesUpload: (method, path) => last?.level === "full" && isUploadRoute(method, path),
    status: () => last,
    start() {
      if (timer) return;
      void refresh();
      timer = setInterval(() => void refresh(), options.refreshMs ?? REFRESH_MS);
      timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

/** GET /api/server/disk: the level, for an admin (server.manage). */
export function createDataQuotaRoutes(deps: { quota: DataQuota | null; may?: (auth: RequestAuth) => boolean }): RouteHandler {
  const allowed = deps.may ?? ((auth: RequestAuth) => mayDo(auth, "server.manage"));
  return async ({ res, path, method, json, auth }) => {
    if (path !== "/api/server/disk" || method !== "GET" || !deps.quota) return PASS;
    if (!allowed(auth)) return json(res, 403, { error: "Only an admin of this server sees its disk.", code: "admin_only" });
    json(res, 200, deps.quota.status() ?? { level: null });
  };
}
