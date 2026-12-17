// A body can take minutes to arrive (2026-12-17-26): a session ended, a person deactivated or a permission taken
// meanwhile writes nothing and spends nothing.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { freePortBlock } from "../testing/ports.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
let owner: string;
let speech: Server;
let heard = 0;
let seeded = 0;
/** The bot whose skills and whose theme the rows below write. */
let botId: string;
let themeId: string;

const theme = (name: string) => ({ dmzbotTheme: 1, theme: { name, canvas: "#101010" } });

beforeAll(async () => {
  speech = createServer((req, res) => { heard += 1; req.resume(); res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ text: "heard" })); });
  const port = await freePortBlock([0]);
  await new Promise<void>((resolve) => speech.listen(port, "127.0.0.1", resolve));
  server = await startIdentityServer({ DMZ_FISH_AUDIO_API: `http://127.0.0.1:${port}`, DMZ_FISH_AUDIO_API_KEY: "fixture-fish-key" });
  owner = server.ownerCookie();
  const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Shared", modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } });
  botId = (made.body.bot as { id: string }).id;
  themeId = (await server.answer("POST", "/api/themes/import", owner, {}, theme("Base"))).body.id as string;
}, 90_000);
afterAll(async () => { await server?.stop(); speech?.close(); });

/** Leaves the person's profile holding nothing; their session stands. */
const strip = async (profile: string) => {
  const found = ((await get("/api/identity/profiles")).profiles as { id: string; updatedAt: number; name: string; requiresCode: boolean }[]).find((one) => one.id === profile)!;
  return server.answer("PATCH", `/api/identity/profiles/${profile}`, owner, {}, { name: found.name, requiresCode: found.requiresCode, permissions: [], updatedAt: found.updatedAt });
};

const person = async (permissions: readonly Permission[]) => {
  const cookie = server.cookieFor(permissions);
  const email = `person${++seeded}@example.test`;
  const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
  return { cookie, profile: server.profileOf(cookie), id: people.find((one) => one.email === email)!.id };
};
const data = () => dirname(server.dumpPath);
const get = async (path: string) => (await server.answer("GET", path, owner)).body;
const bots = () => (JSON.parse(readFileSync(join(data(), "bots.json"), "utf8")) as { id: string }[]).map((bot) => bot.id).sort();
const stored = (): string[] => {
  const root = join(data(), "attachments");
  return existsSync(root) ? (readdirSync(root, { recursive: true }) as string[]).filter((name) => statSync(join(root, name)).isFile()).sort() : [];
};

/** Sends the first half of `body`, runs `between`, then sends the rest. */
async function upload(method: string, path: string, type: string, body: Buffer, cookie: string, between: () => Promise<unknown>): Promise<number> {
  const port = Number(/dmzbot server on http:\/\/127\.0\.0\.1:(\d+)/.exec(server.output())![1]);
  const req = request({ host: "127.0.0.1", port, method, path, headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https",
    origin: "https://dmz.example.test", "sec-fetch-site": "same-origin", cookie, "content-type": type, "content-length": String(body.length) } });
  const status = new Promise<number>((resolve, reject) => { req.on("response", (res) => { res.resume(); resolve(res.statusCode!); }); req.on("error", reject); });
  req.write(body.subarray(0, body.length / 2));
  await new Promise((resolve) => setTimeout(resolve, 750));
  await between();
  req.end(body.subarray(body.length / 2));
  return status;
}

let n = 0;
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
const padded = (text: string) => Buffer.from(`${text} ${++n} `.repeat(2_000));
const team = () => ({ format: "dmzbot.team", version: 2, team: { name: `Team ${++n}`, members: [{ key: "writer", name: `Writer ${n}`, appearance: { color: "purple" } }] } });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

interface Row {
  what: string;
  method?: string;
  path: () => string;
  type?: string;
  body: () => Buffer;
  /** What the route asks of the person, and how they stop having it. */
  needs?: readonly Permission[];
  loses?: "profile";
  /** Everything the route would change. */
  state: () => unknown;
}

const ROUTES: Row[] = [
  { what: "a picture", path: () => "/api/attachments", type: "image/png", body: () => padded("picture"), state: stored },
  { what: "a file", path: () => "/api/files?name=notes.txt", type: "text/plain", body: () => padded("file"), state: stored },
  { what: "a recording to transcribe", path: () => "/api/tts/transcribe", type: "audio/wav", body: () => padded("RIFF"), state: () => heard },
  { what: "the workspace banner", method: "PUT", path: () => "/api/workspace/banner", type: "image/png", body: () => PNG, needs: ["server.manage"], loses: "profile", state: stored },
  { what: "a team to import", path: () => "/api/teams/import", body: () => json(team()), needs: ["server.manage"], loses: "profile", state: bots },
  { what: "a shared bot to import", path: () => "/api/share/import", body: () => json({ files: { "team.dmzbot.json": JSON.stringify(team()) } }), needs: ["bots.create"], loses: "profile", state: bots },
  { what: "a skill folder", path: () => `/api/bots/${botId}/skills?from=folder`, needs: ["bots.manage"], loses: "profile",
    body: () => json({ files: [{ path: "SKILL.md", base64: Buffer.from(`---\nname: folder-${++n}\ndescription: A fixture skill.\n---\nDo it.\n`).toString("base64"), executable: false }] }),
    state: () => get(`/api/bots/${botId}/skills`) },
  { what: "a theme to import", path: () => "/api/themes/import", body: () => json(theme(`Imported ${++n}`)), needs: ["server.manage"], loses: "profile", state: () => get("/api/themes") },
  { what: "a saved theme", method: "PUT", path: () => `/api/themes/${themeId}`, body: () => json({ theme: theme(`Saved ${++n}`).theme }), needs: ["server.manage"], loses: "profile", state: () => get(`/api/themes/${themeId}`) },
];

describe.each(ROUTES)("$what whose sender loses access while it arrives", (row) => {
  const send = (cookie: string, between: () => Promise<unknown>) => upload(row.method ?? "POST", row.path(), row.type ?? "application/json", row.body(), cookie, between);
  const sender = async () => {
    const made = await person(row.needs ?? []);
    // Their first request gives them their own DmzBot, which is not what the upload writes.
    await server.answer("GET", "/api/bots", made.cookie);
    return made;
  };

  it("is taken while they keep it", async () => {
    const { cookie } = await sender();
    const before = await row.state();
    expect(await send(cookie, async () => {})).toBeLessThan(300);
    expect(await row.state()).not.toEqual(before);
  }, 30_000);

  it.each([
    { how: "their session is ended", end: (id: string) => server.answer("POST", `/api/identity/people/${id}/sign-out`, owner, {}, {}) },
    { how: "they are deactivated", end: (id: string) => server.answer("PATCH", `/api/identity/people/${id}`, owner, {}, { state: "disabled" }) },
  ])("is refused when $how halfway", async ({ end }) => {
    const { cookie, id } = await sender();
    const before = await row.state();
    expect(await send(cookie, async () => expect((await end(id)).status).toBe(200))).toBe(401);
    expect(await row.state()).toEqual(before);
  }, 30_000);

  it.runIf(row.loses)("is refused when the permission is taken halfway", async () => {
    const { cookie, profile } = await sender();
    const before = await row.state();
    expect(await send(cookie, async () => expect(await strip(profile)).toMatchObject({ status: 200 }))).toBe(403);
    expect(await row.state()).toEqual(before);
  }, 30_000);
});
