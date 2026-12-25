// A group's context on the real server (ADR 0014; 2026-12-13-11 F6a1): who writes it, and the prompt its bots get.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-org-context-"));
const dump = join(folder, "spawn.json");
let server: IdentityServer;
let owner: string, gina: string, caio: string;

type Any = Record<string, any>;
const me = async (cookie: string) => (await server.answer("GET", "/api/identity/me", cookie)).body.person as { id: string };
const unit = async (name: string, parentId?: string) => ((await server.answer("POST", "/api/org/units", owner, {}, { name, ...(parentId ? { parentId } : {}) })).body as Any).unit.id as string;
const read = (cookie: string, id: string) => server.answer("GET", `/api/org/units/${id}/context`, cookie);
const write = (cookie: string, id: string, text: string) => server.answer("PUT", `/api/org/units/${id}/context`, cookie, {}, { text });
const bot = async (name: string) => ((await server.answer("POST", "/api/bots", owner, {}, { name, visibility: "everyone" })).body as Any).bot.id as string;
/** The system prompt the engine of this bot's new conversation was launched with. */
const promptOf = async (botId: string, text: string) => {
  const threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, owner, {}, { title: text })).body as Any).task.threadId as string;
  rmSync(dump, { force: true });
  expect((await server.answer("POST", `/api/bots/${botId}/messages`, owner, {}, { text, threadId })).status).toBeLessThan(300);
  return await vi.waitFor(() => {
    const seen = JSON.parse(existsSync(dump) ? readFileSync(dump, "utf8") : "{}") as { cwd?: string; systemPrompt?: string };
    expect(seen.cwd).toContain(threadId);
    return seen.systemPrompt!;
  }, { timeout: 30_000, interval: 100 });
};

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump });
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
  caio = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

describe("a group's context", () => {
  it("is written by whoever manages the group at that moment, and reaches the prompts of its bots and those below", async () => {
    const company = await unit("Company"), south = await unit("South", company), north = await unit("North", company);
    const gid = (await me(gina)).id, cid = (await me(caio)).id;
    expect((await server.answer("PUT", `/api/org/units/${south}/people/${gid}`, owner, {}, { role: "responsible" })).status).toBe(200);
    expect((await server.answer("PUT", `/api/org/units/${south}/people/${cid}`, owner, {}, { role: "member" })).status).toBe(200);

    expect((await write(owner, company, "We close on Sundays.")).status).toBe(200);
    expect((await write(gina, south, "The south counter opens at nine.")).status).toBe(200);
    for (const [cookie, id] of [[gina, company], [gina, north], [caio, south]] as const) {
      expect((await write(cookie, id, "not mine")).status).toBe(403);
      expect((await read(cookie, id)).status).toBe(403);
    }
    // Only the group asked for, and of the groups above only how much room they take.
    const own = await read(gina, south);
    expect(own.body).toMatchObject({ text: "The south counter opens at nine.", inheritedBytes: 20, maxBytes: 24_000 });
    expect(JSON.stringify(own.body)).not.toContain("Sundays");
    expect((await write(gina, south, "x".repeat(24_001))).status).toBe(400);

    const clerk = await bot("Clerk"), loose = await bot("Loose");
    expect((await server.answer("PUT", `/api/bots/${clerk}/unit`, owner, {}, { unitId: south })).status).toBe(200);
    const inside = await promptOf(clerk, "what are the hours");
    expect(inside).toContain("We close on Sundays.");
    expect(inside).toContain("The south counter opens at nine.");
    expect(await promptOf(loose, "what are the hours here")).not.toContain("GROUP CONTEXT");

    // A responsible who has just lost the group writes nothing more.
    expect((await server.answer("DELETE", `/api/org/units/${south}/people/${gid}`, owner)).status).toBe(200);
    expect((await write(gina, south, "after losing it")).status).toBe(403);
    expect((await read(owner, south)).body).toMatchObject({ text: "The south counter opens at nine." });

    const audit = JSON.stringify((await server.answer("GET", "/api/identity/audit?limit=50", owner)).body);
    expect(audit).toContain("org.context-changed");
    expect(audit).not.toContain("counter opens");
  }, 180_000);

  it("goes back to the version before, as a new version, for who manages the group at that moment and nobody else", async () => {
    const east = await unit("East");
    const gid = (await me(gina)).id;
    expect((await server.answer("PUT", `/api/org/units/${east}/people/${gid}`, owner, {}, { role: "responsible" })).status).toBe(200);
    const auditor = server.cookieFor(["audit.view"]);
    expect((await write(gina, east, "First words.")).status).toBe(200);
    expect((await write(gina, east, "Second words.")).status).toBe(200);
    const seen = (await read(gina, east)).body as Any;
    expect(seen).toMatchObject({ text: "Second words.", previous: { version: 2, text: "First words." } });
    const undo = (cookie: string, version: number) => server.answer("PUT", `/api/org/units/${east}/context`, cookie, {}, { undo: version });
    for (const cookie of [auditor, caio]) {
      const refused = await read(cookie, east);
      expect(refused.status).toBe(403);
      expect(JSON.stringify(refused.body)).not.toContain("words");
      expect((await undo(cookie, 2)).status).toBe(403);
    }
    expect((await undo(gina, 1)).status).toBe(409);
    expect((await undo(gina, 2)).body).toMatchObject({ text: "First words.", previous: { version: 3, text: "Second words." } });
    const audit = JSON.stringify((await server.answer("GET", "/api/identity/audit?limit=50", auditor)).body);
    expect(audit).toContain('"version":3');
    expect(audit).not.toContain("words");
    expect((await server.answer("DELETE", `/api/org/units/${east}/people/${gid}`, owner)).status).toBe(200);
    expect((await read(gina, east)).status).toBe(403);
    expect((await undo(gina, 3)).status).toBe(403);
    expect((await server.answer("DELETE", `/api/org/units/${east}`, owner)).status).toBe(200);
    expect((await read(owner, east)).status).toBe(404);
    expect((await undo(owner, 3)).status).toBe(404);
    expect(readFileSync(join(dirname(server.dumpPath), "unit-context-history.jsonl"), "utf8")).toContain("Second words.");
  }, 120_000);

  it("is kept when the group is archived, which deletes nothing, and no longer served", async () => {
    const gone = await unit("Gone");
    expect((await write(owner, gone, "Old words.")).status).toBe(200);
    expect((await server.answer("DELETE", `/api/org/units/${gone}`, owner)).status).toBe(200);
    expect((await read(owner, gone)).status).toBe(404);
    expect((await write(owner, gone, "again")).status).toBe(404);
    // It stays in the data folder, which the backup copies whole, and survives a restart (ADR 0014, 1.6).
    let stored = "";
    await server.restart((dataDir) => { stored = readFileSync(join(dataDir, "unit-contexts.json"), "utf8"); });
    expect(stored).toContain("The south counter opens at nine.");
    expect(stored).toContain("Old words.");
  }, 120_000);
});
