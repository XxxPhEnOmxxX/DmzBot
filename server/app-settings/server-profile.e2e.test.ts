// A person's own profile asked for through a bot on a server (2026-12-18-07, item 11): the name, the "about you" and the
// photo are theirs alone, with no permission beyond being signed in, asked in their own private conversation; the one
// profile of the server's owner is never written, and a room, a routine and another person's line are refused.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Launch = { url: string; token: string; threadId?: string };
type Answer = { status: number; body: Record<string, unknown> };
type Me = { name: string; email: string; aboutMe: string; avatarUrl?: string };

const PHOTO = "/api/attachments/ana-photo.png";

let server: IdentityServer;
let folder: string, release: string;
let owner: string, ana: string, beto: string;
let bot: { id: string };

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-server-profile-"));
  release = join(folder, "release");
  server = await startIdentityServer({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  ana = server.cookieFor([]);
  beto = server.cookieFor([]);
  bot = (await server.answer("POST", "/api/bots", owner, {}, withOnly({ name: "Nova", visibility: "everyone" }, "setup"))).body.bot as { id: string };
  expect((await server.answer("PUT", `/api/bots/${bot.id}/access`, owner, {}, { everyone: "chat", people: {} })).status).toBe(200);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

async function started(say: () => Promise<{ status: number }>, text: string): Promise<Launch> {
  expect((await say()).status).toBeLessThan(300);
  let dump: { prompt: unknown; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } } | undefined;
  await vi.waitFor(() => {
    dump = JSON.parse(readFileSync(server.dumpPath, "utf8"));
    expect(JSON.stringify(dump!.prompt)).toContain(text);
  }, { timeout: 30_000, interval: 50 });
  const { DMZ_HARNESS_URL: url, DMZ_COMMS_TOKEN: token } = dump!.mcpConfig.mcpServers.agents.env;
  return { url: url!, token: token! };
}

async function privately(cookie: string, text: string): Promise<Launch> {
  const { threadId } = (await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title: "Alone" })).body.task as { threadId: string };
  return { ...(await started(() => server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() }), text)), threadId };
}

async function inRoom(cookie: string, text: string): Promise<Launch> {
  const room = (await server.answer("POST", "/api/groups", owner, {}, { name: `Hall ${randomUUID().slice(0, 6)}`, memberIds: [bot.id] })).body.group as { id: string; threadId: string };
  const launch = await started(() => server.answer("POST", `/api/groups/${room.id}/messages`, cookie, {}, { text: `@Nova ${text}`, threadId: room.threadId, sendId: randomUUID() }), text);
  return { ...launch, threadId: room.threadId };
}

async function tool(launch: Launch, body: Record<string, unknown>): Promise<Answer> {
  const res = await fetch(`${launch.url}/api/internal/app-settings`, { method: "POST", headers: { authorization: `Bearer ${launch.token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function settle(launch: Launch): Promise<void> {
  writeFileSync(release, "");
  await vi.waitFor(async () => expect((await tool(launch, { action: "places" })).status).toBe(401), { timeout: 30_000, interval: 50 });
  rmSync(release);
}

const meOf = async (cookie: string) => (await server.answer("GET", "/api/me", cookie)).body as Me;
const ownerConfig = async () => (await server.answer("GET", "/api/config", owner)).body.profile;
const renames = () => server.database((db) =>
  (db.prepare("SELECT actor, target, details FROM audit WHERE event = 'person.renamed' ORDER BY seq").all() as { actor: string; target: string; details: string }[])
    .map((line) => ({ ...line, details: JSON.parse(line.details) as { from: string; to: string } })));
const shown = async (launch: Launch, id: string) => JSON.parse(String((await tool(launch, { action: "get", id })).body.text)) as { value: string };

describe("a person's own profile asked for through a bot on a server", () => {
  it("lets each person change their own name, about-you and photo in their own conversation, and nobody else's", async () => {
    const [betoBefore, configBefore, renamedBefore] = [await meOf(beto), await ownerConfig(), renames().length];
    expect(await server.answer("PUT", "/api/me", ana, {}, { avatarUrl: PHOTO })).toMatchObject({ status: 200 });

    const launch = await privately(ana, "change my name, said ana");
    try {
      const named = await tool(launch, { action: "set", id: "profile.name", value: "Ana Clara" });
      expect(named.status, JSON.stringify(named.body)).toBe(200);
      const about = await tool(launch, { action: "set", id: "profile.aboutMe", value: "I run finance." });
      expect(about.status, JSON.stringify(about.body)).toBe(200);
      const off = await tool(launch, { action: "set", id: "profile.photo", value: { path: "" } });
      expect(off.status, JSON.stringify(off.body)).toBe(200);

      expect(await meOf(ana)).toMatchObject({ name: "Ana Clara", aboutMe: "I run finance." });
      expect((await meOf(ana)).avatarUrl).toBeUndefined();
      expect(await meOf(beto)).toEqual(betoBefore);
      expect(await ownerConfig()).toEqual(configBefore);
      expect(renames().slice(renamedBefore)).toEqual([{ actor: expect.any(String), target: expect.any(String), details: { from: expect.any(String), to: "Ana Clara" } }]);
      expect(renames().at(-1)!.actor).toBe(renames().at(-1)!.target);

      expect((await shown(launch, "profile.name")).value).toBe("Ana Clara");
      expect((await shown(launch, "profile.aboutMe")).value).toBe("I run finance.");
    } finally { await settle(launch); }
  }, 90_000);

  it("lets the next person change theirs without touching Ana's", async () => {
    const anaNow = await meOf(ana);
    const launch = await privately(beto, "change my name, said beto");
    try {
      expect((await tool(launch, { action: "set", id: "profile.name", value: "Beto Lima" })).status).toBe(200);
      expect((await tool(launch, { action: "set", id: "profile.aboutMe", value: "I run sales." })).status).toBe(200);
      expect(await meOf(beto)).toMatchObject({ name: "Beto Lima", aboutMe: "I run sales." });
      expect(await meOf(ana)).toEqual(anaNow);
      expect((await shown(launch, "profile.name")).value).toBe("Beto Lima");
    } finally { await settle(launch); }
  }, 90_000);

  it("refuses the address, which is the account's, with a clear line", async () => {
    const launch = await privately(ana, "change my email, said ana");
    try {
      const refused = await tool(launch, { action: "set", id: "profile.email", value: "new@example.test" });
      expect(refused.status).toBe(403);
      expect(JSON.stringify(refused.body)).toMatch(/only by the person, in Settings → Your account/);
    } finally { await settle(launch); }
  }, 90_000);

  it("refuses a name with a control or direction character, and keeps the one they have", async () => {
    const before = await meOf(ana), renamedBefore = renames().length;
    const launch = await privately(ana, "try a bad name, said ana");
    try {
      for (const value of ["Ana\u0007Clara", "Ana\u202eClara", "Ana\u0000", ""]) {
        const refused = await tool(launch, { action: "set", id: "profile.name", value });
        expect([JSON.stringify(value), refused.status >= 400 || JSON.stringify(refused.body).includes("control characters") || JSON.stringify(refused.body).includes("1 to 80")]).toEqual([JSON.stringify(value), true]);
      }
      expect(await meOf(ana)).toEqual(before);
      expect(renames()).toHaveLength(renamedBefore);
    } finally { await settle(launch); }
  }, 90_000);

  it("undoes a name changed by chat back to the account's name, for a person who never chose one", async () => {
    const carla = server.cookieFor([]);
    const before = (await meOf(carla)).name;
    expect(before, "the account has a name before any change").not.toBe("");
    const launch = await privately(carla, "change my name, said carla");
    try {
      const named = await tool(launch, { action: "set", id: "profile.name", value: "Carla Dias" });
      expect(named.status, JSON.stringify(named.body)).toBe(200);
      expect(JSON.stringify(named.body)).toContain(before);
      expect((await meOf(carla)).name).toBe("Carla Dias");
      const lines = (await server.answer("GET", `/api/threads/${launch.threadId}/messages`, carla)).body.messages as Array<{ card?: { requestId: string; subtitle?: string; appSettingRequest?: { settingId: string } } }>;
      const card = lines.flatMap((line) => (line.card?.appSettingRequest?.settingId === "profile.name" ? [line.card] : [])).at(-1)!;
      expect(card.subtitle).not.toMatch(/not set/);
      const undone = await server.answer("POST", `/api/threads/${launch.threadId}/undo`, carla, {}, { requestId: card.requestId });
      expect(undone.status, JSON.stringify(undone.body)).toBe(200);
      expect((await meOf(carla)).name).toBe(before);
    } finally { await settle(launch); }
  }, 90_000);

  it("is refused in a room, and nothing changes", async () => {
    const before = await meOf(ana);
    const launch = await inRoom(ana, "change my name in the hall, said ana");
    try {
      const refused = await tool(launch, { action: "set", id: "profile.name", value: "Taken" });
      expect(refused.status, JSON.stringify(refused.body)).toBe(403);
      expect(await meOf(ana)).toEqual(before);
    } finally { await settle(launch); }
  }, 90_000);
});
