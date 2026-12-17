// A room turn that cannot start is told as a one-on-one conversation's is (2026-12-17-24): the bot's owner hears of the
// failure, who asked hears where, and nobody else's list holds either.
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Entry = { kind: string; threadId: string; forPerson?: string; body: string };

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer({ FAKE_CLAUDE_MODE: "happy" }); }, 120_000);
afterAll(async () => { await server?.stop(); });

const notices = async (cookie: string, kind: string): Promise<Entry[]> =>
  ((await server.answer("GET", "/api/notifications", cookie)).body.notifications as Entry[]).filter((entry) => entry.kind === kind);

describe("a room turn that cannot start", () => {
  it("tells the owner the failure and who asked only where, and nobody else", async () => {
    const owner = server.ownerCookie(), ana = server.cookieFor([]), bia = server.cookieFor([]);
    const bot = (await server.answer("POST", "/api/bots", owner, {}, { name: "Nova", visibility: "everyone" })).body.bot as { id: string };
    expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
    const room = (await server.answer("POST", "/api/groups", owner, {}, { name: "Hall Nova", memberIds: [bot.id] })).body.group as { id: string; threadId: string };
    const say = (cookie: string, text: string) =>
      server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text, threadId: room.threadId, sendId: randomUUID() });

    // The room's working folder is gone, so its turn fails while it is being set up.
    const folder = mkdtempSync(join(tmpdir(), "dmz-room-folder-"));
    expect((await server.answer("PATCH", `/api/groups/${room.id}`, owner, {}, { cwd: folder })).status).toBe(200);
    rmSync(folder, { recursive: true, force: true });
    expect((await say(ana, "please draft it")).status).toBe(202);

    const theirs = await vi.waitFor(async () => {
      const found = await notices(owner, "turn-failed");
      expect(found).toHaveLength(1);
      return found[0]!;
    }, { timeout: 30_000 });
    expect(theirs.body).toContain("dmz-room-folder-");
    const hers = await notices(ana, "incident");
    expect(hers).toHaveLength(1);
    expect(hers[0]!.threadId).toBe(room.threadId);
    expect(hers[0]!.body).not.toContain("dmz-room-folder-");
    expect(await notices(ana, "turn-failed")).toEqual([]);
    expect([...await notices(bia, "incident"), ...await notices(bia, "turn-failed")]).toEqual([]);
  }, 120_000);
});
