import { mkdirSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { holding, ownerTestSession, testSession } from "../testing/session.ts";

import type { NotificationLogEntry } from "../../shared/notification.ts";
import { DATA_DIR } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import { closeMessageDb, insertNotificationLog, recentNotificationLog } from "../message-db.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import { createPersonNotificationListing } from "../host/person-notifications.ts";
import { createNotificationRoutes, notificationListedFor, readThreadNotifications } from "./notifications.ts";
import { dispatchRoutes } from "./table.ts";

const session: SessionRecord = { id: "fixture", tokenHash: "0".repeat(64), label: "Fixture",
  createdAt: 1, lastSeenAt: 1, expiresAt: Number.MAX_SAFE_INTEGER };
const client: RequestAuth = { kind: "session", session, via: "bearer", };
const callers: Array<{ label: string; auth: RequestAuth; admin: boolean }> = [
  { label: "Team Cloud member", auth: { ...client, session: { ...session, email: "bob@notifications.test",
    membershipAuthority: "team", teamRole: "member" } }, admin: false },
  { label: "guest", auth: { ...client, via: "cookie" }, admin: false },
  { label: "paired client", auth: client, admin: false },
  { label: "caller with no session", auth: { kind: "turn" }, admin: false },
  { label: "owner session", auth: ownerTestSession(), admin: true },
  { label: "session holding usage.manage", auth: holding("usage.manage"), admin: true },
  { label: "member with everyday permissions", auth: testSession({ email: "bob@notifications.test" }), admin: false },
];
const sample: NotificationLogEntry = { id: "done", at: 1, kind: "done", botId: "scout", botName: "Scout",
  threadId: "shared", title: "Done", body: "", read: false };
let server: Server | undefined;

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  mkdirSync(DATA_DIR, { recursive: true });
  for (const entry of [sample, { ...sample, id: "spend", kind: "spend" as const, body: "$12 of $20 spent this month" },
    { ...sample, id: "workspace-spend", kind: "spend" as const, threadId: "" }]) insertNotificationLog(entry);
});
afterEach(async () => {
  if (server) await new Promise((done) => server!.close(done));
  server = undefined;
});

async function serve(auth: RequestAuth) {
  const routes = [createNotificationRoutes()];
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) {
      json(res, 404, { error: "no such route" });
    }
  });
  await new Promise<void>((ready) => server!.listen(0, "127.0.0.1", ready));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/notifications`;
}

describe.each(callers)("$label notification feed", ({ auth, admin }) => {
  it("automatically reads spend alerts in a conversation only for admins", () => {
    const frames: Record<string, unknown>[] = [];
    readThreadNotifications("shared", (frame) => frames.push(frame), notificationListedFor()(auth));
    expect(recentNotificationLog().filter((entry) => entry.read).map((entry) => entry.id).sort())
      .toEqual(admin ? ["done", "spend"] : ["done"]);
    expect(frames.map((frame) => ({ ...frame, ids: (frame.ids as string[]).sort() })))
      .toEqual([{ kind: "notifications.read", threadId: "shared", ids: admin ? ["done", "spend"] : ["done"] }]);
  });

  it("lists spend alerts only for admins, including alerts in visible shared conversations", async () => {
    const url = await serve(auth);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    const { notifications } = await res.json() as { notifications: NotificationLogEntry[] };
    expect(notifications.map((entry) => entry.id).sort()).toEqual(admin ? ["done", "spend", "workspace-spend"] : ["done"]);
  });

  it("allows only admins to mark a spend alert read", async () => {
    const url = await serve(auth);
    for (const id of ["spend", "workspace-spend"]) {
      expect((await fetch(`${url}/${id}/read`, { method: "POST" })).status, id).toBe(admin ? 200 : 404);
    }
    expect(recentNotificationLog().filter((entry) => entry.read).map((entry) => entry.id).sort())
      .toEqual(admin ? ["spend", "workspace-spend"] : []);
  });

  it("preserves admin-only unread alerts when a non-admin reads all", async () => {
    const url = await serve(auth);
    expect((await fetch(`${url}/read-all`, { method: "POST" })).status).toBe(200);
    expect(recentNotificationLog().filter((entry) => entry.read).map((entry) => entry.id).sort())
      .toEqual(admin ? ["done", "spend", "workspace-spend"] : ["done"]);
    expect(recentNotificationLog().filter((entry) => !entry.read).map((entry) => entry.id).sort())
      .toEqual(admin ? [] : ["spend", "workspace-spend"]);
  });
});

describe("a failed backup's warning (2026-12-27-73)", () => {
  const backup: NotificationLogEntry = { ...sample, id: "backup", kind: "backup", botId: "", botName: "", threadId: "" };

  // It is made one per person who manages bots (`forPerson`), so no permission filters it again here.
  it("is in the list of who it reaches, without server.manage", async () => {
    insertNotificationLog(backup);
    const url = await serve(holding("bots.manage"));
    const { notifications } = await (await fetch(url)).json() as { notifications: NotificationLogEntry[] };
    expect(notifications.some((entry) => entry.id === "backup")).toBe(true);
  });
});

describe("the data disk's warning", () => {
  const disk: NotificationLogEntry = { ...sample, id: "disk", kind: "disk", botId: "", botName: "", threadId: "" };

  it.each([
    { label: "holds server.manage", auth: holding("server.manage"), sees: true },
    { label: "holds usage.manage and bots.manage only", auth: holding("usage.manage", "bots.manage"), sees: false },
    { label: "has everyday permissions", auth: testSession(), sees: false },
  ])("is in the list, read-all and read of who $label only when they administer the server", async ({ auth, sees }) => {
    insertNotificationLog(disk);
    const url = await serve(auth);
    const { notifications } = await (await fetch(url)).json() as { notifications: NotificationLogEntry[] };
    expect(notifications.some((entry) => entry.id === "disk")).toBe(sees);
    expect((await fetch(`${url}/read-all`, { method: "POST" })).status).toBe(200);
    expect((await fetch(`${url}/disk/read`, { method: "POST" })).status).toBe(sees ? 200 : 404);
    expect(recentNotificationLog().find((entry) => entry.id === "disk")!.read).toBe(sees);
  });

  it.each([
    { permissions: ["server.manage"], sees: true },
    { permissions: ["usage.manage", "bots.manage"], sees: false },
  ])("follows the same rule in the list a person's own DmzBot reads ($permissions)", ({ permissions, sees }) => {
    const listing = createPersonNotificationListing({
      people: { byKey: () => ({ email: "bob@notifications.test" }), permissionsOf: () => new Set(permissions) } as never,
      visibleTo: () => ({ hides: () => false }),
      reaches: () => true,
    })("bob")!;
    expect(listing(disk)).toBe(sees);
  });
});
