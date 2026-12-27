// The failed backup's warning in the real server, in server mode (2026-12-27-08): what deploy/backup.sh writes in the
// folder the host mounts reaches who manages bots, in their bell, and nobody else.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type EventStreamReader, type IdentityServer } from "./testing/identity-server.ts";

const isWarning = (event: { data: Record<string, unknown> }) =>
  event.data.kind === "notify" && (event.data.notification as { kind?: string } | undefined)?.kind === "backup";

describe("a failed backup in a server in server mode", () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-backup-status-"));
  let server: IdentityServer;
  let manager: string;
  let member: string;
  let managerEvents: EventStreamReader;
  let memberEvents: EventStreamReader;

  beforeAll(async () => {
    server = await startIdentityServer({ DMZ_BACKUP_STATUS_DIR: folder });
    manager = server.cookieFor(["bots.manage"]);
    member = server.cookieFor([]);
    managerEvents = server.stream(manager);
    memberEvents = server.stream(member);
    await managerEvents.waitFor((event) => event.event === "hello");
    await memberEvents.waitFor((event) => event.event === "hello");
  }, 120_000);
  afterAll(async () => {
    await server?.stop();
    rmSync(folder, { recursive: true, force: true });
  });

  it("warns who manages bots, live and in the feed, and nobody else", async () => {
    writeFileSync(join(folder, "last"), "result=failed\nat=1800000000\n");
    const warning = await managerEvents.waitFor(isWarning, 45_000);
    expect(warning.data.notification).toMatchObject({ kind: "backup", botId: "", threadId: "", title: "This server's backup failed" });
    const feed = async (cookie: string) => ((await server.answer("GET", "/api/notifications", cookie)).body as { notifications: Array<{ title: string }> })
      .notifications.filter((entry) => entry.title === "This server's backup failed");
    expect(await feed(manager)).toHaveLength(1);
    expect(await feed(member)).toEqual([]);
    expect(memberEvents.events.filter(isWarning)).toEqual([]);
  }, 60_000);
});
