// Restoring a team backup on the real server in server mode (2026-12-27-89): each person gets back what they may connect,
// the rest is written down as missing, and the summary before it writes nothing at all.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, root: string, file: Any;
const ok = async (cookie: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await server.answer(method, path, cookie, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body as Any;
};
const LISTED = ["images", "browser", "computer"];
const look = (cookie: string, sent: unknown = file) => ok(cookie, "POST", "/api/teams/import?preview=1", sent);
const restore = async (cookie: string, sent: unknown = file) => {
  const answer = await ok(cookie, "POST", "/api/teams/import", sent), said = answer.reconnected[0] as Any;
  const bot = ((await ok(root, "GET", "/api/bots")).bots as Any[]).find(({ id }) => id === said.bot)!;
  return { said, bot };
};
/** Leaves the profile of `cookie` with only `permissions`. */
const narrow = async (cookie: string, permissions: string[]) => {
  const id = server.profileOf(cookie), { profiles } = await ok(root, "GET", "/api/identity/profiles");
  const { name, updatedAt } = (profiles as Any[]).find((one) => one.id === id)!;
  await ok(root, "PATCH", `/api/identity/profiles/${id}`, { name, requiresCode: false, permissions, updatedAt });
};
const dataDir = () => dirname(server.dumpPath);
const missingOf = (bot: string) => {
  const path = join(dataDir(), "connection-requests.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")).requests as Any[]).filter((one) => one.bot === bot).map(({ item, origin }) => [item, origin]) : [];
};
/** What comes and goes while the server only runs: the temporary file of a write under way, and the record of each engine
 * process. Nothing a restore keeps is here. */
const passing = (name: string): boolean => name.endsWith(".tmp") || name.split(sep)[0] === "engine-runs";
/** Every file the server keeps and what is in it, byte for byte, its databases and their logs included. */
function everything(folder = dataDir()): Record<string, string> {
  return Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).flatMap((one) => {
    const path = join(one.parentPath, one.name), name = relative(folder, path);
    if (passing(name)) return [];
    try {
      const bytes = readFileSync(path);
      return [[name, `${bytes.length} ${createHash("sha256").update(bytes).digest("hex")}`]];
    } catch (error) {
      // Gone since the folder was listed: the next reading says so, as a difference.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }));
}
const changed = (before: Record<string, string>, after: Record<string, string>) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name] !== after[name]);
/** Longer than the server holds back what it saves. */
const later = () => new Promise((done) => setTimeout(done, 1_500));

beforeAll(async () => {
  // A Chrome that is already there: the server would fetch one in the background, into the folder read here.
  server = await startIdentityServer({ DMZ_CHROME_PATH: process.execPath });
  root = server.ownerCookie();
  const { bot } = await ok(root, "POST", "/api/bots", { name: "Caixa", connections: LISTED });
  await ok(root, "POST", `/api/bots/${bot.id}/tasks`, {});
  file = await ok(root, "POST", "/api/teams/export", { format: "backup" });
  file.bots = (file.bots as Any[]).filter((one) => one.name === "Caixa");
  file.routines = []; file.groups = [];
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("restoring a backup", () => {
  it("gives everything back to who may connect it all", async () => {
    expect(file.bots[0].connections).toEqual(LISTED);
    const { said, bot } = await restore(root);
    expect(said).toMatchObject({ connected: LISTED, missing: [] });
    expect(bot.connections).toEqual(LISTED);
    expect(missingOf(bot.id)).toEqual([]);
  }, 60_000);

  it("gives back a part to who may connect a part, and keeps the rest as missing, from the backup", async () => {
    const keeper = server.cookieFor(["server.manage"]), before = (await look(keeper)).bots[0] as Any, { said, bot } = await restore(keeper);
    expect(before).toMatchObject({ connected: ["images", "browser"], missing: [{ item: "computer", who: "bots.trust" }] });
    expect([said.connected, said.missing]).toEqual([before.connected, before.missing]);
    expect(bot.connections).toEqual(["images", "browser"]);
    expect(missingOf(bot.id)).toEqual([["computer", "backup"]]);
  }, 60_000);

  it("holds who does not manage bots to the administrator's default, and not who does", async () => {
    await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: { browser: false } } });
    try {
      const keeper = server.cookieFor(["server.manage"]), { said, bot } = await restore(keeper);
      expect(said).toMatchObject({ connected: ["images"], missing: [{ item: "browser", because: "manager-limit" }, { item: "computer" }] });
      expect(bot).toMatchObject({ connections: ["images"], browser: false, managerLimits: { browser: false } });
      expect(missingOf(bot.id)).toEqual([["browser", "backup"], ["computer", "backup"]]);
      expect((await restore(root)).bot.connections).toEqual(LISTED);
    } finally { await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: {} } }); }
  }, 60_000);

  it("goes by what the person may do as it is saved, whatever the summary said", async () => {
    const keeper = server.cookieFor(["server.manage", "bots.manage", "bots.trust"]);
    expect((await look(keeper)).bots[0].connected).toEqual(LISTED);
    await narrow(keeper, ["server.manage"]);
    expect((await restore(keeper)).bot.connections).toEqual(["images", "browser"]);
  }, 60_000);

  it("takes no name it does not know, in the summary either", async () => {
    const odd = { ...file, bots: [{ ...file.bots[0], connections: ["images", "telepathy"] }] };
    for (const path of ["/api/teams/import", "/api/teams/import?preview=1"]) expect(await server.answer("POST", path, root, {}, odd), path).toMatchObject({ status: 400, body: { error: expect.stringMatching(/Invalid backup/) } });
  }, 60_000);
});

describe("the summary before it", () => {
  it("changes no file and no row of a database", async () => {
    // What the restores above left to be saved is saved first: the server does that on its own time.
    let before = everything();
    await expect.poll(async () => { const last = before; await later(); before = everything(); return changed(last, before); }, { timeout: 20_000 }).toEqual([]);
    expect((await look(root)).bots[0]).toMatchObject({ connected: LISTED, missing: [] });
    expect((await server.answer("POST", "/api/teams/import?preview=", root, {}, file)).body).toMatchObject({ preview: true });
    await later();
    expect(changed(before, everything())).toEqual([]);
    // And the same reading sees a restore.
    await restore(root);
    await later();
    expect(changed(before, everything())).toContain("bots.json");
  }, 60_000);

  it("is only for who may restore, and only of a backup", async () => {
    const member = server.cookieFor(["bots.manage", "bots.trust"]);
    expect((await server.answer("POST", "/api/teams/import?preview=1", member, {}, file)).status).toBe(403);
    expect((await server.answer("POST", "/api/teams/import?preview=1", root, {}, { format: "dmzbot.team", version: 2 })).status).toBe(400);
  }, 60_000);
});
