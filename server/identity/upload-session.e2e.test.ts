// A body can take minutes to arrive (2026-12-17-26): a session ended, a person deactivated or a permission taken
// meanwhile writes nothing and spends nothing.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { PUBLIC_IDENTITY_POSTS } from "./route-permissions.ts";
import { freePortBlock } from "../testing/ports.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

let server: IdentityServer;
/** The conversation of the person about to send a message. */
let threadId = "";
let owner: string;
let speech: Server;
let heard = 0;
let seeded = 0;
/** The bot whose skills and whose theme the rows below write. */
let botId: string;
let roomId: string;
let otherBotId: string;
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
  const make = async (path: string, body: object) => (await server.answer("POST", path, owner, {}, body)).body as { bot?: { id: string }; group?: { id: string } };
  otherBotId = (await make("/api/bots", { name: "Other" })).bot!.id;
  await server.answer("PUT", `/api/bots/${otherBotId}/access`, owner, {}, { everyone: "chat", people: {} });
  themeId = (await server.answer("POST", "/api/themes/import", owner, {}, theme("Base"))).body.id as string;
}, 90_000);
afterAll(async () => { await server?.stop(); speech?.close(); });

/** Changes what the person's profile holds; their session stands. */
const setPermissions = async (profile: string, permissions: readonly Permission[]) => {
  const found = ((await get("/api/identity/profiles")).profiles as { id: string; updatedAt: number; name: string; requiresCode: boolean }[]).find((one) => one.id === profile)!;
  return server.answer("PATCH", `/api/identity/profiles/${profile}`, owner, {}, { name: found.name, requiresCode: found.requiresCode, permissions, updatedAt: found.updatedAt });
};

const person = async (permissions: readonly Permission[]) => {
  const cookie = server.cookieFor(permissions);
  const email = `person${++seeded}@example.test`;
  const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
  const made = { cookie, profile: server.profileOf(cookie), id: people.find((one) => one.email === email)!.id };
  created.push(made);
  return made;
};
/** A server holds 50 company profiles at most: each test's is removed once its person moves to the first one. */
const created: { id: string; profile: string }[] = [];
let keeper = "";
afterEach(async () => {
  for (const { id, profile } of created.splice(0)) {
    if (!keeper) { keeper = server.profileOf(server.cookieFor([])); seeded += 1; }
    await server.answer("PATCH", `/api/identity/people/${id}`, owner, {}, { profileId: keeper });
    expect((await server.answer("DELETE", `/api/identity/profiles/${profile}`, owner)).status).toBe(200);
  }
});
const data = () => dirname(server.dumpPath);
const get = async (path: string) => (await server.answer("GET", path, owner)).body;
/** Who may use the shared bot: everyone, at this level. */
const share = (everyone: string) => server.answer("PUT", `/api/bots/${botId}/access`, owner, {}, { everyone, people: {} });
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

const sent = () => {
  const db = new DatabaseSync(join(data(), "messages.db"), { readOnly: true });
  try { return (db.prepare("SELECT count(*) AS n FROM messages WHERE json LIKE '%SENDMARK%'").get() as { n: number }).n; } finally { db.close(); }
};

interface Row {
  what: string;
  method?: string;
  path: () => string;
  type?: string;
  body: () => Buffer;
  /** What the route asks of the person, and how they stop having it. */
  needs?: readonly Permission[];
  loses?: "profile" | "bot";
  /** What the profile still holds after the loss. */
  keeps?: readonly Permission[];
  /** Everything the route would change. */
  state: () => unknown;
}

const ROUTES: Row[] = [
  { what: "a picture", path: () => "/api/attachments", type: "image/png", body: () => padded("picture"), state: stored },
  { what: "a file", path: () => "/api/files?name=notes.txt", type: "text/plain", body: () => padded("file"), state: stored },
  { what: "a message", path: () => `/api/bots/${botId}/messages`, body: () => json({ text: `SENDMARK ${++n}`, threadId }), loses: "bot", state: sent },
  { what: "a bot's settings", method: "PATCH", path: () => `/api/bots/${botId}`, body: () => json({ name: `Renamed ${++n}` }), needs: ["bots.manage"],
    state: async () => ((await get("/api/bots")).bots as { id: string; name: string }[]).find((bot) => bot.id === botId)!.name },
  { what: "a team imported into a chosen folder", path: () => `/api/teams/import?mode=project&cwd=${encodeURIComponent(data())}`, body: () => json(team()), needs: ["server.manage", "bots.trust"], loses: "profile", keeps: ["server.manage"], state: bots },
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
    await share("chat");
    const made = await person(row.needs ?? []);
    threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, made.cookie, {}, {})).body.task as { threadId: string } | undefined)?.threadId ?? "";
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
    const take = () => (row.loses === "bot" ? share("view") : setPermissions(profile, row.keeps ?? []));
    expect(await send(cookie, async () => expect(await take()).toMatchObject({ status: 200 }))).toBe(403);
    expect(await row.state()).toEqual(before);
  }, 30_000);

  it("is still taken when the profile changes but keeps the route's permission, and the session is used meanwhile", async () => {
    const { cookie, profile } = await sender();
    const change = async () => {
      expect(await setPermissions(profile, [...(row.needs ?? []), "rooms.create"])).toMatchObject({ status: 200 });
      expect((await server.answer("GET", "/api/bots", cookie)).status).toBe(200);
    };
    expect(await send(cookie, change)).toBeLessThan(300);
  }, 30_000);
});

const onDisk = <T>(file: string) => JSON.parse(readFileSync(join(data(), file), "utf8")) as T;
const bot = () => onDisk<{ id: string; name: string; alwaysAllow?: string[]; modelSelection?: unknown }[]>("bots.json").find((one) => one.id === botId)!;

/** A person's key, as ownership names them. */
const keyOf = async (id: string) => {
  const email = ((await get("/api/identity/people")).people as { id: string; email: string }[]).find((one) => one.id === id)!.email;
  return ((await get("/api/team/people")).people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
};

it("does not hand a bot on for who loses bots.manage while the body arrives", async () => {
  await share("chat");
  const { cookie, profile } = await person(["bots.manage"]);
  const heir = await keyOf((await person([])).id);
  const before = bot();
  expect(await upload("PUT", `/api/bots/${botId}/reports-to`, "application/json", json({ person: heir }), cookie,
    async () => expect(await setPermissions(profile, [])).toMatchObject({ status: 200 }))).toBe(403);
  expect(bot()).toEqual(before);
}, 30_000);

it("does not make a routine on a bot a manager may only view, once they stop managing bots while the body arrives", async () => {
  await share("view");
  const { cookie, profile } = await person(["routines.create", "bots.manage"]);
  const routines = async () => ((await get("/api/routines")).routines as unknown[]).length;
  const body = () => json({ name: `Daily ${++n}`, prompt: "Report.", botId, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, enabled: false });
  // While they manage bots, it is theirs to make.
  expect(await upload("POST", "/api/routines", "application/json", body(), cookie, async () => {})).toBe(201);
  const before = await routines();
  expect(await upload("POST", "/api/routines", "application/json", body(), cookie,
    async () => expect(await setPermissions(profile, ["routines.create"])).toMatchObject({ status: 200 }))).toBe(403);
  expect(await routines()).toBe(before);
}, 30_000);

/** Routes the gate asks nothing of (`base`), or less than their handler does: `full` is what the body below takes,
 * `less` what a profile short of it holds. */
const HANDLERS: (Pick<Row, "what" | "method" | "path" | "body" | "state"> & { full: readonly Permission[]; less: readonly Permission[] })[] = [
  { what: "a bot's name", method: "PATCH", path: () => `/api/bots/${botId}`, body: () => json({ name: `Renamed ${++n}` }), full: ["bots.manage"], less: [], state: () => bot().name },
  { what: "a tool a bot no longer asks to use", method: "PATCH", path: () => `/api/bots/${botId}`, body: () => json({ alwaysAllow: [`Tool${++n}`] }),
    full: ["bots.manage", "bots.trust"], less: ["bots.manage"], state: () => bot().alwaysAllow ?? [] },
  { what: "a room's members", method: "PATCH", path: () => `/api/groups/${roomId}`, body: () => json({ memberIds: [botId, otherBotId] }), full: ["rooms.create", "bots.manage"], less: ["rooms.create"],
    state: () => onDisk<{ id: string; memberIds: string[] }[]>("groups.json").find((one) => one.id === roomId)!.memberIds },
  { what: "a bot's default model", method: "PATCH", path: () => `/api/bots/${botId}/tasks/${threadId}`,
    body: () => json({ modelSelection: { instanceId: "claude", model: ++n % 2 ? "claude-opus-5-5" : "claude-haiku-5-5" }, updateBotDefault: true }), full: ["bots.manage"], less: [], state: () => bot().modelSelection },
  { what: "a new bot's department", path: () => "/api/bots", body: () => json({ name: `Made ${++n}`, section: "Ops" }), full: ["bots.create", "bots.manage"], less: ["bots.create"], state: bots },
];

describe.each(HANDLERS)("$what, which the handler decides", (row) => {
  const halfway = async (from: readonly Permission[], to: readonly Permission[]) => {
    await share("chat");
    const { cookie, profile } = await person(from);
    // A room of their own: nobody else's is shown to them.
    if (from.includes("rooms.create")) roomId = ((await server.answer("POST", "/api/groups", cookie, {}, { name: `Room ${++n}`, memberIds: [botId] })).body.group as { id: string }).id;
    threadId = ((await server.answer("POST", `/api/bots/${botId}/tasks`, cookie, {}, {})).body.task as { threadId: string }).threadId;
    const before = await row.state();
    const status = await upload(row.method ?? "POST", row.path(), "application/json", row.body(), cookie, async () => expect(await setPermissions(profile, to)).toMatchObject({ status: 200 }));
    return { status, before, after: await row.state() };
  };

  it("is refused to who loses the permission while the body arrives", async () => {
    const { status, before, after } = await halfway(row.full, row.less);
    expect(status).toBe(403);
    expect(after).toEqual(before);
  }, 30_000);

  it("is taken from who is given the permission while the body arrives", async () => {
    const { status, before, after } = await halfway(row.less, row.full);
    expect(status).toBeLessThan(300);
    expect(after).not.toEqual(before);
  }, 30_000);
});

// The posts that need no session are answered before the gate, so a cookie whose session ended changes nothing.
let ended = "";
it.each([...PUBLIC_IDENTITY_POSTS])("%s answers the same with the cookie of an ended session", async (path) => {
  if (!ended) {
    const { cookie, id } = await person([]);
    await server.answer("POST", `/api/identity/people/${id}/sign-out`, owner, {}, {});
    ended = cookie;
  }
  const cookie = ended;
  expect((await server.answer("GET", "/api/bots", cookie)).status).toBe(401);
  const without = await server.answer("POST", path, undefined, {}, {});
  expect((await server.answer("POST", path, cookie, {}, {})).status).toBe(without.status);
}, 30_000);

it("signs out with a body, which ends the very session that sent it", async () => {
  const { cookie } = await person([]);
  expect((await server.answer("POST", "/api/auth/logout", cookie, {}, {})).status).toBe(200);
  expect((await server.answer("GET", "/api/bots", cookie)).status).toBe(401);
}, 30_000);
