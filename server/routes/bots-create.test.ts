// The route that makes a bot: where it works, its MCP servers, its finish and how it is saved.
import { rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { WireBot } from "../../shared/wire.ts";
import { OwnedFile } from "../atomic.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { privateUntilShared } from "../new-bot-sharing.ts";
import { personKeyOf } from "../person-key.ts";
import { BOTS_FILE } from "../registry-store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store, type BotRecord } from "../store.ts";
import { createBotCreateRoutes, type BotCreateRouteDeps } from "./bots-create.ts";
import { PASS, type RouteContext } from "./table.ts";
import { ownerTestSession, testSession } from "../testing/session.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
});

function fixture(options: { cfg?: Partial<AppConfig>; serverPeople?: BotCreateRouteDeps["serverPeople"]; routines?: BotCreateRouteDeps["routines"] } = {}) {
  const store = new Store(() => sonnet);
  store.newBotSharing = privateUntilShared;
  const deps = {
    store,
    cfg: { ...options.cfg } as AppConfig,
    presetStore: { resolve: () => null },
    orgInstallStatuses: () => new Map(),
    maxWorkspaceBots: 100,
    paused: () => false,
    cloudOwnerKey: null,
    cloudRoutineAuthors: null,
    routines: options.routines ?? (() => null),
    storedAvatarExists: () => false,
    defaultSelection: async () => sonnet,
    checkedModelSelection: (raw: unknown) => ({ ok: true, selection: raw as ModelSelection }),
    cloudOwnerSession: () => false,
    wireBot: (record: BotRecord) => record as unknown as WireBot,
    serverPeople: options.serverPeople ?? { isActive: () => true },
  } as unknown as BotCreateRouteDeps;
  const handler = createBotCreateRoutes(deps);
  const post = async (body: Record<string, unknown>, auth: RequestAuth = ownerTestSession()) => {
    const sent: Array<{ status: number; body: any }> = [];
    const out = await handler({
      req: { headers: {} } as unknown as IncomingMessage,
      res: {} as ServerResponse,
      url: new URL("http://localhost/api/bots"),
      path: "/api/bots",
      method: "POST",
      auth,
      json: ((_res: ServerResponse, status: number, response: unknown) => { sent.push({ status, body: response }); }) as RouteContext["json"],
      readBody: (async () => body) as RouteContext["readBody"],
    });
    expect(out).not.toBe(PASS);
    expect(sent).toHaveLength(1);
    return sent[0]!;
  };
  const create = async (body: Record<string, unknown>, auth?: RequestAuth) => {
    const sent = await post(body, auth);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    return store.bot(sent.body.bot.id)!;
  };
  return { create, post, store };
}

it("Ipê validates before creation and publishes the chosen identity in the first frame", async () => {
  const { store, create, post } = fixture();
  const frames = new Map<string, unknown>();
  store.onChange(change => { if (change.type === "bot" && !frames.has(change.botId)) frames.set(change.botId, store.bot(change.botId)?.avatarId); });
  await expect(post({ settings: { avatarId: "invalid" } })).rejects.toMatchObject({ status: 400 });
  expect(store.bots).toHaveLength(0);
  await Promise.all([create({ name: "A" }), create({ name: "B" })]);
  const avatarId = "estacao-ipe.lupi.neve";
  expect(await create({ settings: { avatarId, color: "green" } })).toMatchObject({ avatarId, color: "green" });
  expect([...frames.values()]).toEqual(["estacao-ipe.luma.original", "estacao-ipe.luma.escuta", avatarId]);
});

describe("who makes a bot on a server", () => {
  const ANA = personKeyOf("ana"), MIA = personKeyOf("mia"), GONE = personKeyOf("gone");
  const person = (userId: string, permissions: string[]) => ({
    kind: "session", via: "cookie", session: { id: `s-${userId}`, userId, identityPerson: true, email: `${userId}@acme.test` }, principal: { permissions: new Set(permissions) },
  }) as unknown as RequestAuth;
  const ana = person("ana", ["bots.create"]), mia = person("mia", ["bots.create", "bots.manage"]);
  const server = () => fixture({ serverPeople: { isActive: (key) => key === ANA || key === MIA } });

  it("a member with bots.create makes one that is theirs alone, named by their key and no address", async () => {
    const bot = await server().create({ name: "Reports" }, ana);
    expect(bot).toMatchObject({ createdBy: ANA, access: { everyone: "none", people: {} }, visibility: { people: [ANA] } });
    expect(JSON.stringify(bot)).not.toContain("@acme.test");
  });

  it("refuses Custom approval without naming a desktop app", async () => {
    const refused = await server().post({ name: "Reports", settings: { approvalMode: "custom" } });
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused)).toContain("Custom approval can't be set when creating a bot. Choose another level.");
  });

  it("a member cannot say who uses it, nor make one without bots.create", async () => {
    const fx = server();
    for (const body of [{ visibility: "everyone" }, { settings: { visibility: "everyone" } }, { access: { everyone: "chat", people: {} } }, { reportsTo: MIA }]) {
      expect([body, (await fx.post({ name: "Reports", ...body }, ana)).status]).toEqual([body, 403]);
    }
    expect((await fx.post({ name: "Reports" }, person("ana", []))).status).toBe(403);
    expect(fx.store.bots).toHaveLength(0);
  });

  it("whoever manages bots may say who uses theirs, by key, and keeps using it", async () => {
    const fx = server();
    expect(await fx.create({ name: "Shared", visibility: { people: [ANA] } }, mia)).toMatchObject({ createdBy: MIA, visibility: { people: [MIA, ANA] } });
    expect((await fx.create({ name: "Open", visibility: "everyone" }, mia)).visibility ?? "everyone").toBe("everyone");
    expect((await fx.create({ name: "Mine", visibility: "admins" }, mia)).visibility).toEqual({ people: [MIA] });
    for (const people of [["ana@acme.test"], [GONE]]) expect((await fx.post({ name: "Nobody", visibility: { people } }, mia)).status).toBe(400);
  });

});

describe("where a new bot works", () => {
  it("keeps the place a request or the New bot defaults name, Auto included, and is Auto when neither does", async () => {
    const fx = fixture();
    expect((await fx.create({ name: "Ada", useDefaults: false, settings: { computer: "vm" } })).computer).toBe("vm");
    expect((await fx.create({ name: "Bea", useDefaults: false, settings: { computer: null } })).computer).toBeUndefined();
    expect((await fx.create({ name: "Cy" })).computer).toBeUndefined();
    const saved = fixture({ cfg: { newBotDefaults: { profile: { computer: "browser" }, memory: {}, skills: [], routines: [] } } as Partial<AppConfig> });
    expect((await saved.create({ name: "Di" })).computer).toBe("browser");
  });
});

describe("a new bot's MCP servers", () => {
  const names = (count: number) => Array.from({ length: count }, (_, i) => `server${i}`);

  it("keeps more than 20, up to as many as the install holds", async () => {
    const fx = fixture();
    expect((await fx.create({ name: "Ada", useDefaults: false, settings: { mcpServers: names(30) } })).mcpServers).toHaveLength(30);
    await expect(fx.post({ name: "Bea", useDefaults: false, settings: { mcpServers: names(101) } })).rejects.toThrow("mcpServers is not valid");
  });
});

describe("saving a new bot", () => {
  const botsFileWrites = async (run: () => unknown) => {
    const write = vi.spyOn(OwnedFile.prototype, "write");
    try {
      await run();
      return write.mock.results.filter((result, call) => result.value === true && (write.mock.contexts[call] as OwnedFile).path === BOTS_FILE).length;
    } finally {
      write.mockRestore();
    }
  };

  it("writes bots.json once for the POST and not again for a PATCH that changes nothing", async () => {
    const fx = fixture();
    await fx.create({ name: "Warm" });
    let bot = await fx.create({ name: "Other" });
    expect(await botsFileWrites(async () => { bot = await fx.create({ name: "Ada", modelSelection: sonnet, requireAvailableModel: true, useDefaults: false }); })).toBe(1);
    expect(await botsFileWrites(() => fx.store.patchBot(bot.id, { name: bot.name, notifications: bot.notifications }))).toBe(0);
    expect(new Store(() => sonnet).bot(bot.id)!.tasks).toEqual(fx.store.bot(bot.id)!.tasks!.map(({ busy: _busy, activity: _activity, ...task }) => expect.objectContaining(task)));
  });


  it("writes bots.json once, with the request's settings already in it", async () => {
    const fx = fixture();
    await fx.create({ name: "Warm" });
    const write = vi.spyOn(OwnedFile.prototype, "write");
    try {
      const bot = await fx.create({ name: "Ada", useDefaults: false, settings: { soul: "Be brief.", approvalMode: "auto", browser: false } });
      const written = write.mock.results.flatMap((result, call) => result.value === true && (write.mock.contexts[call] as OwnedFile).path === BOTS_FILE ? [write.mock.calls[call]![0]] : []);
      expect(written).toHaveLength(1);
      expect(JSON.parse(written[0]!)[0]).toMatchObject({ id: bot.id, name: "Ada", soul: "Be brief.", autoApprove: true, browser: false });
    } finally {
      write.mockRestore();
    }
  });
});

describe("a new bot's finish", () => {
  it("is Matte when neither the request nor the New bot defaults name one", async () => {
    expect((await fixture().create({ name: "Ada" })).mascotMaterial).toBe("matte");
  });

  it("keeps the finish a request or the New bot defaults name, Flat included", async () => {
    const fx = fixture();
    expect((await fx.create({ name: "Ada", useDefaults: false, settings: { mascotMaterial: "fluffy" } })).mascotMaterial).toBe("fluffy");
    expect((await fx.create({ name: "Bea", useDefaults: false, settings: { mascotMaterial: null } })).mascotMaterial ?? null).toBeNull();
    const flatTemplate = fixture({ cfg: { newBotDefaults: { profile: { mascotMaterial: null }, memory: {}, skills: [], routines: [] } } });
    expect((await flatTemplate.create({ name: "Cy" })).mascotMaterial ?? null).toBeNull();
  });
});

it("leaves the routines of the saved defaults paused and names the ones to turn on, for a person to choose each mandate", async () => {
  const made: Array<{ name: string; enabled: boolean }> = [];
  const update = vi.fn();
  const routines = () => ({ create: (input: { name: string; enabled: boolean }) => { made.push(input); return { id: `r${made.length}` }; }, update, remove: vi.fn() }) as unknown as ReturnType<BotCreateRouteDeps["routines"]>;
  const schedule = { type: "daily", time: "09:00", weekdays: [1] };
  const { post } = fixture({ routines, cfg: { newBotDefaults: { profile: {}, memory: {}, skills: [], routines: [{ name: "On", prompt: "p", schedule }, { name: "Off", prompt: "p", schedule, enabled: false }] } } as Partial<AppConfig> });
  const sent = await post({});
  expect(sent.status, JSON.stringify(sent.body)).toBe(201);
  expect(made.map((one) => one.enabled)).toEqual([false, false]);
  expect(update).not.toHaveBeenCalled();
  expect(sent.body.routinesToTurnOn).toEqual([{ id: "r1", name: "On" }]);
});

it("no longer makes a department Chief out of a new bot", async () => {
  const { create } = fixture();
  const made = await create({ name: "Lead", settings: { chiefOfStaff: true, managedSections: ["Sales"] }, acknowledgePeerScope: true });
  expect(Object.keys(made).filter((key) => key === "chiefOfStaff" || key === "managedSections")).toEqual([]);
});

// What the short window of a group's "+" asks before the bot is made (2026-12-27-89).
describe("GET /api/new-bot?model=", () => {
  const ask = async (model: string, auth: RequestAuth) => {
    const resources = { grants: { list: () => [], granted: () => false }, mcpServers: () => ({}), connectedApps: async () => [], personApps: () => [], bot: () => null, cutTakesEffect: () => "now" };
    const handler = createBotCreateRoutes({
      store: new Store(() => sonnet), cfg: {} as AppConfig, routines: () => null, defaultSelection: async () => sonnet,
      engineOf: () => "claudeAgent", company: () => ({ resources, appAccounts: async () => ({}), units: () => new Map() }),
    } as unknown as BotCreateRouteDeps);
    const sent: Array<{ status: number; body: any }> = [];
    await handler({
      req: { headers: {} } as unknown as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://localhost/api/new-bot?model=${model}`),
      path: "/api/new-bot", method: "GET", auth, readBody: (async () => ({})) as RouteContext["readBody"],
      json: ((_res: ServerResponse, status: number, body: unknown) => { sent.push({ status, body }); }) as RouteContext["json"],
    });
    return sent[0]!;
  };

  it("says what the bot would be born connected to and missing, for who asks", async () => {
    const answer = await ask("inbox", testSession({ permissions: "all" }));
    expect(answer.status).toBe(200);
    expect(answer.body.born.connected).toEqual(["automations", "email"]);
    expect(answer.body.born.missing).toEqual([expect.objectContaining({ item: "app:gmail", who: "connectors.manage" })]);
    expect((await ask("new", testSession({ permissions: "all" }))).body.born).toEqual({ connected: [], missing: [] });
  });

  it("refuses a model that is not there, and the personal one", async () => {
    for (const model of ["nobody", "personal"]) expect((await ask(model, testSession({ permissions: "all" }))).status).toBe(400);
  });
});
