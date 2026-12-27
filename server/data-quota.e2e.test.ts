// The data quota in the real server, in server mode (2026-12-12-09, Task 1): a full data disk refuses uploads with 507
// after the identity gate, lets every other route through, and warns only the people who hold server.manage. The
// volume's reading comes from a file the test writes, through the test build's hook (DMZ_TEST_DISK_READING).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type EventStreamReader, type IdentityServer } from "./testing/identity-server.ts";

const BLOCKS = 1_000_000;
const used = (fraction: number) => JSON.stringify({ bsize: 4096, blocks: BLOCKS, bavail: Math.round(BLOCKS * (1 - fraction)) });
const isDiskWarning = (event: { data: Record<string, unknown> }) =>
  event.data.kind === "notify" && (event.data.notification as { kind?: string } | undefined)?.kind === "disk";

describe("the data quota in a server in server mode", () => {
  const folder = mkdtempSync(join(tmpdir(), "dmz-disk-reading-"));
  const reading = join(folder, "reading.json");
  let server: IdentityServer;
  let admin: string;
  let member: string;
  let adminEvents: EventStreamReader;
  let memberEvents: EventStreamReader;

  beforeAll(async () => {
    writeFileSync(reading, used(0.5));
    server = await startIdentityServer({ DMZ_TEST_DISK_READING: reading });
    admin = server.cookieFor(["server.manage"]);
    member = server.cookieFor([]);
    adminEvents = server.stream(admin);
    memberEvents = server.stream(member);
    // Both streams are open before the disk fills: a warning the member does not get is one they were there for.
    await adminEvents.waitFor((event) => event.event === "hello");
    await memberEvents.waitFor((event) => event.event === "hello");
  }, 120_000);
  afterAll(async () => {
    await server?.stop();
    rmSync(folder, { recursive: true, force: true });
  });

  it("takes uploads below the line, warns only server.manage when the disk fills, then refuses uploads alone", async () => {
    // Half full: an upload is not refused for the disk (it is judged by its own route).
    expect((await server.answer("POST", "/api/attachments", member)).status).not.toBe(507);

    writeFileSync(reading, used(0.96));
    const warning = await adminEvents.waitFor(isDiskWarning);
    expect(warning.data.notification).toMatchObject({ kind: "disk" });
    expect((await server.answer("GET", "/api/server/disk", admin)).body).toMatchObject({ level: "full", usedPercent: 96 });

    // An upload is refused with the sentence the app translates; a stranger is still stopped at the gate first.
    const refused = await server.answer("POST", "/api/attachments", member);
    expect(refused.status).toBe(507);
    expect(refused.body).toMatchObject({ code: "disk_full", errorKey: "serverError.disk.full" });
    expect(await server.call("POST", "/api/attachments")).toBe(401);

    // Every other route goes on: a write that is not an upload, and a read.
    expect((await server.answer("POST", "/api/auth/stream-ticket", member)).status).toBe(200);
    expect((await server.answer("GET", "/api/server/disk", member)).status).toBe(403);

    // The stored list follows the same rule: the warning is in the admin's and not in the member's.
    const listedDisk = async (cookie: string) => ((await server.answer("GET", "/api/notifications", cookie)).body as { notifications: { kind: string }[] })
      .notifications.some((entry) => entry.kind === "disk");
    expect(await listedDisk(admin)).toBe(true);
    expect(await listedDisk(member)).toBe(false);

    // The member's stream was open the whole time and carried no disk warning.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(memberEvents.events.filter(isDiskWarning)).toEqual([]);
    expect(adminEvents.events.filter(isDiskWarning)).toHaveLength(1);
  }, 60_000);
});
