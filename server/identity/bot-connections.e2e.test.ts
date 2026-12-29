// Connecting and disconnecting on the real server in server mode (2026-12-27-89): one line for each cell of who may connect
// what, both ways, and the only way into a bot's `connections`.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Who = "owner" | "ownerTrusts" | "editor" | "responsible" | "responsibleTrusts" | "manager" | "managerTrusts" | "trusts" | "connectors" | "talks";
let server: IdentityServer, root: string, who: Record<Who, string>, unit: string;

const send = async (cookie: string, method: string, path: string, body?: unknown) => {
  const { status, body: answer } = await server.answer(method, path, cookie, {}, body);
  return { status, body: answer as any };
};
const ok = async (cookie: string, method: string, path: string, body?: unknown) => {
  const answer = await send(cookie, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
const idOf = async (cookie: string) => (await ok(cookie, "GET", "/api/identity/me")).person.id as string;
/** The bot as who manages everything reads it. */
const saved = async (id: string) => ((await ok(root, "GET", "/api/bots")).bots as { id: string; name: string; connections?: string[]; toolsOff?: string[]; browser?: boolean; managerLimits?: object }[]).find((bot) => bot.id === id)!;
const connect = (bot: string, ...items: string[]) => [{ op: "connect_bot", bot, items }], disconnect = (bot: string, ...items: string[]) => [{ op: "disconnect_bot", bot, items }];
const preview = (cookie: string, operations: object[]) => send(cookie, "POST", "/api/studio/preview", { operations });
const apply = (cookie: string, operations: object[], mark?: string) => send(cookie, "POST", "/api/studio/apply", { operations, ...(mark ? { mark } : {}) });
const agree = async (cookie: string, operations: object[]) => apply(cookie, operations, (await preview(cookie, operations)).body.mark);
const activity = () => {
  const folder = join(dirname(server.dumpPath), "admin-activity");
  return (existsSync(folder) ? readdirSync(folder) : []).flatMap((file) => readFileSync(join(folder, file), "utf8").trim().split("\n").map((line) => JSON.parse(line)));
};

/** A bot in the group, whose owner is `cookie`, which the editor may edit and the last one only talks to. */
async function born(cookie = who.owner): Promise<string> {
  const { bot } = await ok(cookie, "POST", "/api/bots", { name: "Caixa" });
  await ok(root, "PUT", `/api/bots/${bot.id}/unit`, { unitId: unit });
  await ok(root, "PUT", `/api/bots/${bot.id}/access`, { everyone: "none", people: { [personKeyOf(await idOf(who.editor))]: "edit", [personKeyOf(await idOf(who.talks))]: "chat" } });
  return bot.id;
}

beforeAll(async () => {
  server = await startIdentityServer();
  root = server.ownerCookie();
  who = {
    owner: server.cookieFor(["bots.create"]), ownerTrusts: server.cookieFor(["bots.create", "bots.trust"]), editor: server.cookieFor([]),
    responsible: server.cookieFor([]), responsibleTrusts: server.cookieFor(["bots.trust"]), manager: server.cookieFor(["bots.manage"]),
    managerTrusts: server.cookieFor(["bots.manage", "bots.trust"]), trusts: server.cookieFor(["bots.trust"]), connectors: server.cookieFor(["connectors.manage"]), talks: server.cookieFor([]),
  };
  unit = (await ok(root, "POST", "/api/org/units", { name: "Contas" })).unit.id;
  for (const one of ["responsible", "responsibleTrusts"] as const) await ok(root, "PUT", `/api/org/units/${unit}/people/${await idOf(who[one])}`, { role: "responsible" });
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("who may connect what", () => {
  it.each<[Who, boolean, boolean, boolean]>([
    ["owner", true, true, false], ["ownerTrusts", true, true, false], ["editor", true, false, false], ["responsible", true, true, false], ["responsibleTrusts", true, true, true],
    ["manager", true, true, false], ["managerTrusts", true, true, true], ["trusts", false, false, false], ["connectors", false, false, false], ["talks", false, false, false],
  ])("%s: a capability %s, the browser %s, a computer %s", async (one, ...cells) => {
    const bot = await born(one === "ownerTrusts" ? who.ownerTrusts : who.owner);
    for (const [at, item] of ["images", "browser", "computer"].entries()) {
      const { status, body } = await agree(who[one], connect(bot, item));
      if (cells[at]) expect([status, body.undoable], item).toEqual([200, true]);
      else expect([403, 404], `${item}: ${JSON.stringify(body)}`).toContain(status);
      expect((await saved(bot)).connections?.includes(item) ?? false, item).toBe(cells[at]);
      // And the other way: who may connect it may disconnect it, and so may who edits the bot.
      if (cells[at]) expect((await apply(who[one], disconnect(bot, item))).status, `${item} back`).toBe(200);
    }
  }, 60_000);
});

describe("the ways into a bot's connections", () => {
  it("are not its settings, for anyone", async () => {
    const bot = await born();
    for (const cookie of [root, who.owner, who.manager]) expect((await send(cookie, "PATCH", `/api/bots/${bot}`, { connections: ["images"] })).status).toBe(403);
    expect(await send(root, "PATCH", `/api/bots/${bot}`, { connections: ["images"], name: "Outro" })).toMatchObject({ status: 403, body: { errorKey: "serverError.bot.connectionsByOperation" } });
    expect(await saved(bot)).toMatchObject({ name: "Caixa" });
    expect((await saved(bot)).connections).toBeUndefined();
  }, 60_000);

  it("take a yes that still holds when the permission is gone", async () => {
    const bot = await born(), lead = server.cookieFor([]), person = await idOf(lead);
    await ok(root, "PUT", `/api/org/units/${unit}/people/${person}`, { role: "responsible" });
    const { mark } = (await preview(lead, connect(bot, "images"))).body;
    await ok(root, "DELETE", `/api/org/units/${unit}/people/${person}`);
    expect([403, 404]).toContain((await apply(lead, connect(bot, "images"), mark)).status);
    expect((await saved(bot)).connections).toBeUndefined();
  }, 60_000);
});

describe("what who manages the bot closes", () => {
  it("stays closed to its owner until they open it, and is all in the activity", async () => {
    const bot = await born();
    await agree(who.owner, connect(bot, "images", "browser"));
    expect((await apply(who.responsible, disconnect(bot, "images", "browser"))).status).toBe(200);
    expect(await saved(bot)).toMatchObject({ toolsOff: ["images"], browser: false, managerLimits: { toolsOff: ["images"], browser: false } });

    const refused = await preview(who.owner, connect(bot, "pages", "images"));
    expect(refused).toMatchObject({ status: 403, body: { code: "denied", error: expect.stringMatching(/Images and video/) } });
    expect((await saved(bot)).connections ?? []).toEqual([]);

    expect(await agree(who.manager, connect(bot, "images"))).toMatchObject({ status: 200, body: { notice: expect.stringMatching(/Images and video/) } });
    expect(await saved(bot)).toMatchObject({ connections: ["images"], managerLimits: { browser: false } });
    await vi.waitFor(async () => {
      const rows = activity().filter((row) => row.target?.id === bot);
      expect(rows.filter((row) => row.changed?.includes("connections")).map((row) => row.after.connections)).toEqual([["images", "browser"], [], ["images"]]);
      // The limit opened again is in the line of the connection, with who did it.
      expect(rows.findLast((row) => row.changed?.includes("connections"))).toMatchObject({
        changed: expect.arrayContaining(["connections", "toolsOff", "managerLimits"]), before: { toolsOff: ["images"] }, after: { toolsOff: [] }, actor: { userId: await idOf(who.manager) },
      });
      expect(rows.filter((row) => row.action === "bot.connect-denied").map((row) => row.changed)).toEqual([["images"]]);
    });
  }, 60_000);
});

describe("making a bot with a list", () => {
  const make = (cookie: string, body: object) => send(cookie, "POST", "/api/bots", { name: "Nova", ...body });
  const count = async () => ((await ok(root, "GET", "/api/bots")).bots as unknown[]).length;
  const requested = () => { const file = join(dirname(server.dumpPath), "connection-requests.json"); return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).requests as { bot: string; item: string }[]) : []; };
  const askedFor = (bot: string) => requested().filter((one) => one.bot === bot).map((one) => one.item);

  it("connects what whoever makes it may, tells the rest and why, and keeps it as missing", async () => {
    const { status, body } = await make(who.owner, { connections: ["computer", "images", "browser"] });
    expect([status, body.missing]).toEqual([201, [{ item: "computer", because: "computer", who: "bots.trust" }]]);
    expect((await saved(body.bot.id)).connections).toEqual(["images", "browser"]);
    expect(askedFor(body.bot.id)).toEqual(["computer"]);
    const trusted = await make(root, { connections: ["computer"] });
    expect([trusted.status, "missing" in trusted.body, (await saved(trusted.body.bot.id)).connections]).toEqual([201, false, ["computer"]]);
    expect(askedFor(trusted.body.bot.id)).toEqual([]);
    expect((await saved((await make(who.owner, {})).body.bot.id)).connections).toBeUndefined();
  }, 60_000);

  it("closes the request once it is connected, and takes it along when the bot goes", async () => {
    const [one, two] = [(await make(who.owner, { connections: ["computer"] })).body.bot.id, (await make(who.owner, { connections: ["computer"] })).body.bot.id];
    expect((await agree(who.managerTrusts, connect(one, "computer"))).status).toBe(200);
    expect(askedFor(one)).toEqual([]);
    await ok(root, "DELETE", `/api/bots/${two}`);
    expect(askedFor(two)).toEqual([]);
  }, 60_000);

  it("holds it to the administrator's default from the first save", async () => {
    await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: { browser: false } } });
    try {
      const { body } = await make(who.owner, { connections: ["browser", "pages"] });
      expect(body.missing).toEqual([{ item: "browser", because: "manager-limit", who: "manages-bot" }]);
      expect(await saved(body.bot.id)).toMatchObject({ connections: ["pages"], browser: false, managerLimits: { browser: false } });
    } finally { await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: {} } }); }
  }, 60_000);

  it("takes the request back when something after it fails, with the bot", async () => {
    const maker = server.cookieFor(["bots.create", "bots.manage"]), skill = { name: "one", description: "One.", source: "Company", enabled: true, text: "---\nname: one\ndescription: One.\n---\nText\n" };
    await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: {}, skills: [skill, skill] } });
    try {
      const [bots, requests] = [await count(), requested()];
      expect((await make(maker, { useDefaults: true, connections: ["computer"] })).status).toBe(422);
      expect([await count(), requested()]).toEqual([bots, requests]);
    } finally { await ok(root, "PATCH", "/api/config", { newBotDefaults: { profile: {} } }); }
    expect((await make(maker, { connections: ["computer"] })).body.missing).toHaveLength(1);
  }, 60_000);

  it.each<[string, object]>([
    ["an unknown item", { connections: ["laser"] }], ["one every bot has", { connections: ["memory"] }], ["one twice", { connections: ["images", "images"] }],
    ["something that is no list", { connections: "images" }], ["a list among its settings", { settings: { connections: ["images"] } }],
  ])("refuses %s, and makes nothing", async (_name, body) => {
    const before = await count();
    for (const cookie of [who.owner, root]) expect((await make(cookie, body)).status).toBeGreaterThanOrEqual(400);
    expect(await count()).toBe(before);
  }, 60_000);

  it("leaves neither bot nor request when the requests cannot be kept, and makes one that misses nothing", async () => {
    await server.restart((dataDir) => writeFileSync(join(dataDir, "connection-requests.json"), "{"));
    const before = await count();
    expect((await make(who.owner, { connections: ["images", "computer"] })).status).toBe(503);
    expect(await count()).toBe(before);
    expect((await make(who.owner, { connections: ["images"] })).status).toBe(201);
    expect(readFileSync(join(dirname(server.dumpPath), "connection-requests.json"), "utf8")).toBe("{");
  }, 120_000);
});
