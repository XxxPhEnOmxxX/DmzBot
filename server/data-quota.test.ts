import { describe, expect, it, vi } from "vitest";

import { createDataQuota, createDataQuotaRoutes, diskFullRefusal, diskLevel, isUploadRoute, REFRESH_MS, REFUSE_AT, refuseUploadOnFullDisk, WARN_AT } from "./data-quota.ts";
import type { RequestAuth } from "./request-auth.ts";
import { PASS } from "./routes/table.ts";

const GB = 1024 ** 3;
/** A statfs answer for a volume of `total` bytes with `used` of them taken (4 KiB blocks). */
const volume = (total: number, used: number) => ({ bsize: 4096, blocks: total / 4096, bavail: (total - used) / 4096 });

describe("diskLevel", () => {
  it("is ok below 80 %, warns from 80 % and is full from 95 %", () => {
    expect(WARN_AT).toBe(0.8);
    expect(REFUSE_AT).toBe(0.95);
    expect(diskLevel(volume(100 * GB, 79 * GB)).level).toBe("ok");
    expect(diskLevel(volume(100 * GB, 80 * GB)).level).toBe("warn");
    expect(diskLevel(volume(100 * GB, 94 * GB)).level).toBe("warn");
    expect(diskLevel(volume(100 * GB, 95 * GB)).level).toBe("full");
  });

  it("counts what the server's user may still write, not the blocks kept for root", () => {
    const answer = diskLevel({ bsize: 4096, blocks: 1000, bavail: 40 });
    expect(answer.usedPercent).toBe(96);
    expect(answer.level).toBe("full");
  });

  it("calls an empty or unreadable volume full rather than ok", () => {
    expect(diskLevel({ bsize: 4096, blocks: 0, bavail: 0 }).level).toBe("full");
  });
});

describe("isUploadRoute", () => {
  it.each([
    ["POST", "/api/attachments"],
    ["POST", "/api/bots/b1/browser/upload"],
    ["POST", "/api/files"],
    ["PUT", "/api/files"],
    ["PUT", "/api/team-files/file"],
    ["POST", "/api/share/import"],
  ])("%s %s is an upload", (method, path) => {
    expect(isUploadRoute(method, path)).toBe(true);
  });

  it.each([
    ["GET", "/api/attachments/a1"],
    ["DELETE", "/api/attachments/a1"],
    ["GET", "/api/team-files/file"],
    ["POST", "/api/identity/sign-in"],
    ["POST", "/api/threads/t1/messages"],
  ])("%s %s is not", (method, path) => {
    expect(isUploadRoute(method, path)).toBe(false);
  });
});

describe("diskFullRefusal", () => {
  it("is a translated sentence the app shows in the person's language, with its own code", () => {
    expect(diskFullRefusal()).toEqual({
      error: "This server's disk is almost full, so it takes no new files now. An admin can make room by deleting files or chats.",
      errorKey: "serverError.disk.full",
      code: "disk_full",
    });
  });
});

describe("createDataQuota", () => {
  it("refuses uploads only while the volume is full, and only uploads", async () => {
    let used = 50 * GB;
    const quota = createDataQuota({ dataDir: "/data", read: async () => volume(100 * GB, used), log: () => {} });
    await quota.refresh();
    expect(quota.refusesUpload("POST", "/api/attachments")).toBe(false);
    used = 96 * GB;
    await quota.refresh();
    expect(quota.refusesUpload("POST", "/api/attachments")).toBe(true);
    expect(quota.refusesUpload("POST", "/api/threads/t1/messages")).toBe(false);
    used = 90 * GB;
    await quota.refresh();
    expect(quota.refusesUpload("POST", "/api/attachments")).toBe(false);
  });

  it("refuses nothing before its first reading, and keeps the last one when a reading fails", async () => {
    let fail = false;
    const quota = createDataQuota({ dataDir: "/data", read: async () => { if (fail) throw new Error("EIO"); return volume(100 * GB, 99 * GB); }, log: () => {} });
    expect(quota.refusesUpload("POST", "/api/files")).toBe(false);
    expect(quota.status()).toBeNull();
    await quota.refresh();
    fail = true;
    await quota.refresh();
    expect(quota.refusesUpload("POST", "/api/files")).toBe(true);
  });

  it("reads the data folder and logs once each time the level changes", async () => {
    let used = 85 * GB;
    const read = vi.fn(async () => volume(100 * GB, used));
    const log = vi.fn();
    const quota = createDataQuota({ dataDir: "/srv/data", read, log });
    await quota.refresh();
    await quota.refresh();
    expect(read).toHaveBeenCalledWith("/srv/data");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toMatch(/85 %/);
    used = 96 * GB;
    await quota.refresh();
    expect(log).toHaveBeenCalledTimes(2);
    expect(quota.status()).toMatchObject({ level: "full", usedPercent: 96, totalBytes: 100 * GB, freeBytes: 4 * GB });
  });

  it("reads again every refreshMs once started, REFRESH_MS when not given", async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn(async () => volume(100 * GB, 10 * GB));
      const quota = createDataQuota({ dataDir: "/data", read, log: () => {}, refreshMs: 200 });
      quota.start();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(read).toHaveBeenCalledTimes(6);
      quota.stop();
      const slow = vi.fn(async () => volume(100 * GB, 10 * GB));
      const plain = createDataQuota({ dataDir: "/data", read: slow, log: () => {} });
      plain.start();
      await vi.advanceTimersByTimeAsync(REFRESH_MS - 1);
      expect(slow).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(slow).toHaveBeenCalledTimes(2);
      plain.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("rising levels", () => {
  it("tells each rise once (ok to warn, warn to full), never a level held or a fall", async () => {
    let used = 50 * GB;
    const rose = vi.fn();
    const quota = createDataQuota({ dataDir: "/data", read: async () => volume(100 * GB, used), log: () => {}, onRise: rose });
    for (const next of [50, 81, 85, 96, 97, 90, 96, 70, 82]) { used = next * GB; await quota.refresh(); }
    expect(rose.mock.calls.map(([status]) => [status.level, status.usedPercent])).toEqual([["warn", 81], ["full", 96], ["full", 96], ["warn", 82]]);
  });

  it("tells a first reading already above the warning", async () => {
    const rose = vi.fn();
    const quota = createDataQuota({ dataDir: "/data", read: async () => volume(100 * GB, 96 * GB), log: () => {}, onRise: rose });
    await quota.refresh();
    expect(rose).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/server/disk", () => {
  const admin = { kind: "session", session: {}, permissions: ["server.manage"] } as unknown as RequestAuth;
  const member = { kind: "session", session: {}, permissions: [] } as unknown as RequestAuth;

  async function call(auth: RequestAuth, path = "/api/server/disk", method = "GET") {
    const quota = createDataQuota({ dataDir: "/data", read: async () => volume(100 * GB, 82 * GB), log: () => {} });
    await quota.refresh();
    const answers: Array<{ status: number; body: unknown }> = [];
    const handled = await createDataQuotaRoutes({ quota, may: (who) => who === admin })({
      path, method, auth, res: {} as never, json: (_res: unknown, status: number, body: unknown) => { answers.push({ status, body }); },
    } as never);
    return { handled, answers };
  }

  it("shows an admin the level, the warning included", async () => {
    const { answers } = await call(admin);
    expect(answers).toEqual([{ status: 200, body: expect.objectContaining({ level: "warn", usedPercent: 82 }) }]);
  });

  it("refuses anyone without server.manage", async () => {
    const { answers } = await call(member);
    expect(answers[0]!.status).toBe(403);
  });

  it("passes other routes on", async () => {
    const { handled, answers } = await call(admin, "/api/server/other");
    expect(handled).toBe(PASS);
    expect(answers).toEqual([]);
  });
});

describe("refuseUploadOnFullDisk", () => {
  const fakeRequest = () => { const req = { resume: vi.fn() }; return req as unknown as import("node:http").IncomingMessage & { resume: ReturnType<typeof vi.fn> }; };
  const fakeResponse = () => ({}) as unknown as import("node:http").ServerResponse;

  it("answers 507 and drains the body of an upload while the disk is full, and says so", async () => {
    const quota = createDataQuota({ dataDir: "/data", read: async () => volume(100 * GB, 96 * GB), log: () => {} });
    await quota.refresh();
    const req = fakeRequest();
    const replies: Array<[number, unknown]> = [];
    expect(refuseUploadOnFullDisk(quota, req, fakeResponse(), "POST", "/api/attachments", (_res, status, body) => void replies.push([status, body]))).toBe(true);
    expect(req.resume).toHaveBeenCalledTimes(1);
    expect(replies).toEqual([[507, diskFullRefusal()]]);
  });

  it("lets everything else through: other routes, a disk with room, a server without a quota", async () => {
    const quota = createDataQuota({ dataDir: "/data", read: async () => volume(100 * GB, 96 * GB), log: () => {} });
    await quota.refresh();
    const send = vi.fn();
    expect(refuseUploadOnFullDisk(quota, fakeRequest(), fakeResponse(), "POST", "/api/threads/t1/messages", send)).toBe(false);
    expect(refuseUploadOnFullDisk(null, fakeRequest(), fakeResponse(), "POST", "/api/attachments", send)).toBe(false);
    const roomy = createDataQuota({ dataDir: "/data", read: async () => volume(100 * GB, 10 * GB), log: () => {} });
    await roomy.refresh();
    expect(refuseUploadOnFullDisk(roomy, fakeRequest(), fakeResponse(), "POST", "/api/attachments", send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});
