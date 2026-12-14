import { mkdirSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ATTACHMENTS_DIR } from "../attachments.ts";
import { memberLevel } from "../bot-visibility.ts";
import { personKey, personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../sessions.ts";
import type { BotRecord } from "../store.ts";
import { callRoute } from "./call-route.ts";
import { PASS } from "./table.ts";
import { createTeamOwnerRoutes, TEAM_PEOPLE_PATH } from "./team-owners.ts";

const TEAM = { id: "team-acme-1", name: "Acme" } as never;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const ADA = "ada@acme.test", BOB = "bob@acme.test";

const session = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: "s-bob", tokenHash: "0".repeat(64), label: "Desktop", scopes: ["client"], createdAt: 1_000, lastSeenAt: 1_000, expiresAt: 9_000,
  email: BOB, teamRole: "member", membershipAuthority: "team", ...over,
});
const asSession = (record: SessionRecord): RequestAuth => ({ kind: "session", scopes: record.scopes, session: record, via: "cookie" }) as unknown as RequestAuth;
const BOB_SESSION = asSession(session());

type Role = "owner" | "member";

/** The roster as these routes read it: Ada the owner and Bob, until one leaves. */
function roster() {
  const roles = new Map<string, Role>([[ADA, "owner"], [BOB, "member"]]);
  return {
    list: () => [...roles].map(([email, role]) => ({ email, role })),
    has: (email: string) => roles.has(email),
    left: (email: string) => { roles.delete(email); },
  };
}

function world() {
  mkdirSync(ATTACHMENTS_DIR, { recursive: true });
  writeFileSync(join(ATTACHMENTS_DIR, "ada-1.png"), PNG);
  writeFileSync(join(ATTACHMENTS_DIR, "ada-2.png"), Buffer.concat([PNG, Buffer.from([0])]));
  const people = roster();
  const profiles: Record<string, { name?: string; avatarUrl?: string; aboutMe?: string }> = {
    [ADA]: { name: "Ada Lovelace", avatarUrl: "/api/attachments/ada-1.png", aboutMe: "Ada likes tea." },
    [BOB]: { name: "Bob" },
  };
  const route = createTeamOwnerRoutes({ team: TEAM, people, store: { bots: [], bot: () => undefined, patchBot: () => undefined } as never,
    profileOf: (email) => profiles[email] ?? {}, sees: () => true, publicBot: (bot) => bot });
  const call = async (auth: RequestAuth, url: string, headers: Record<string, string> = {}) => {
    const parsed = new URL(`http://x${url}`);
    const answer: { status?: number; headers?: Record<string, string>; body?: unknown; bytes?: Buffer } = {};
    const res = {
      writeHead(status: number, sent: Record<string, string>) { answer.status = status; answer.headers = sent; },
      end(bytes?: Buffer) { answer.bytes = bytes; },
    } as unknown as ServerResponse;
    const json = ((_res: ServerResponse, status: number, body: unknown) => { answer.status = status; answer.body = body; }) as never;
    const out = await route({ req: { headers } as IncomingMessage, res, url: parsed, path: parsed.pathname, method: "GET", auth, json, readBody: (async () => ({})) as never });
    return { out, ...answer };
  };
  const listed = async (auth: RequestAuth) => ((await call(auth, TEAM_PEOPLE_PATH)).body as { people: Array<Record<string, unknown>> }).people;
  return { people, profiles, call, listed };
}

describe("teammates' pictures on a Team Cloud", () => {
  it("lists each member's picture for a member and serves its bytes to them", async () => {
    const { call, listed } = world();
    const people = await listed(BOB_SESSION);
    expect(people).toEqual([
      { email: ADA, name: "Ada Lovelace", role: "owner", pictureUrl: expect.stringMatching(new RegExp(`^/api/team/people/${personKey({ id: "", email: ADA })}/picture\\?v=[\\w-]{16}$`)) },
      { email: BOB, name: "Bob", role: "member", you: true },
    ]);
    expect(JSON.stringify(people), "never the upload's own address, nor About you").not.toMatch(/ada-1|attachments|likes tea/);
    const served = await call(BOB_SESSION, String(people[0]!.pictureUrl));
    expect(served.status).toBe(200);
    expect(served.bytes).toEqual(PNG);
    expect(served.headers).toMatchObject({ "content-type": "image/png", "cache-control": "private, no-cache", "x-content-type-options": "nosniff" });
    const again = await call(BOB_SESSION, String(people[0]!.pictureUrl), { "if-none-match": served.headers!.etag! });
    expect(again.status).toBe(304);
  });

  it("gives a changed picture a new address", async () => {
    const { listed, profiles, call } = world();
    const before = (await listed(BOB_SESSION))[0]!.pictureUrl as string;
    profiles[ADA]!.avatarUrl = "/api/attachments/ada-2.png";
    const after = (await listed(BOB_SESSION))[0]!.pictureUrl as string;
    expect(after).not.toBe(before);
    expect(after.split("?")[0]).toBe(before.split("?")[0]);
    const served = await call(BOB_SESSION, after, { "if-none-match": `"${new URLSearchParams(before.split("?")[1]).get("v")}"` });
    expect(served.status, "the old copy is not reused").toBe(200);
    expect(served.bytes?.byteLength).toBe(PNG.byteLength + 1);
    profiles[ADA]!.avatarUrl = "";
    expect((await listed(BOB_SESSION))[0]).not.toHaveProperty("pictureUrl");
    expect((await call(BOB_SESSION, after)).status).toBe(404);
  });

  it("refuses anyone who isn't a member of this team, and serves no one else's picture", async () => {
    const { call, listed, people } = world();
    const url = String((await listed(BOB_SESSION))[0]!.pictureUrl);
    const strangers: Array<[string, RequestAuth]> = [
      ["a loopback caller", { kind: "loopback", scopes: ["admin", "client"] } as unknown as RequestAuth],
      ["a session the Admin never signed", asSession(session({ membershipAuthority: undefined, teamRole: undefined, scopes: ["admin", "client"] }))],
    ];
    for (const [who, auth] of strangers) {
      const refused = await call(auth, url);
      expect(refused.status, who).toBe(403);
      expect(refused.bytes, who).toBeUndefined();
      expect((await listed(auth)).some((person) => "pictureUrl" in person), who).toBe(false);
    }
    expect((await call(BOB_SESSION, `${TEAM_PEOPLE_PATH}/${personKey({ id: "", email: "cleo@else.test" })}/picture`)).status, "not a member here").toBe(404);
    people.left(ADA);
    expect((await call(BOB_SESSION, url)).status, "a member who left").toBe(404);
  });

  it("is nothing off a team", async () => {
    const route = createTeamOwnerRoutes({ team: null, people: null, store: {} as never, sees: () => true, publicBot: (bot) => bot });
    const answers: number[] = [];
    const path = `${TEAM_PEOPLE_PATH}/${personKey({ id: "", email: ADA })}/picture`;
    await route({ req: { headers: {} } as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://x${path}`), path, method: "GET", auth: BOB_SESSION,
      json: ((_res: ServerResponse, status: number) => { answers.push(status); }) as never, readBody: (async () => ({})) as never });
    expect(answers).toEqual([404]);
    expect(await route({ req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL("http://x/api/team/people/x/picture"), path: "/api/team/people/x/picture", method: "GET",
      auth: BOB_SESSION, json: (() => {}) as never, readBody: (async () => ({})) as never })).toBe(PASS);
  });
});

describe("who a bot reports to, in Settings → Activity", () => {
  it("records each owner change with who made it, before and after, and nothing when it stays the same", async () => {
    const people = roster();
    const bots = [{ id: "ledger", name: "Ledger", reportsTo: ADA }, { id: "payroll", name: "Payroll", reportsTo: ADA }] as unknown as BotRecord[];
    const store = {
      get bots() { return bots; },
      bot: (id: string) => bots.find((bot) => bot.id === id),
      patchBot: (id: string, patch: Partial<BotRecord>) => { const bot = bots.find((one) => one.id === id)!; Object.assign(bot, patch); return bot; },
    };
    const rows: Array<{ auth: RequestAuth; row: { action: string; target?: unknown; before?: unknown; after?: unknown } }> = [];
    const route = createTeamOwnerRoutes({ team: TEAM, people, store: store as never, sees: () => true, publicBot: (bot) => bot, record: (auth, row) => { rows.push({ auth, row }); } });
    const admin = asSession(session({ id: "s-ada", email: ADA, teamRole: "owner", scopes: ["admin", "client"] }));
    const put = (path: string, body: unknown) => route({ req: { headers: {} } as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://x${path}`), path, method: "PUT", auth: admin,
      json: (() => undefined) as never, readBody: (async () => body) as never });
    await put("/api/bots/ledger/reports-to", { email: BOB });
    expect(rows).toEqual([{ auth: admin, row: expect.objectContaining({ category: "bot", action: "owner.update", target: { kind: "bot", id: "ledger", name: "Ledger" }, before: { owner: ADA }, after: { owner: BOB } }) }]);
    await put("/api/team/reports-to", { botIds: ["ledger", "payroll"], email: BOB });
    expect(rows.map((one) => (one.row.target as { id: string }).id)).toEqual(["ledger", "payroll"]);
  });
});

describe("the people a server-mode app can name", () => {
  it("come from the directory, with key, name, address and whether they are here, whoever asks", async () => {
    const directory = { active: () => [{ key: "p_ana", id: "1", name: "Ana", email: ADA }], isActive: () => true, nameOf: () => null, managersOfBots: () => ["p_ana"] };
    const route = createTeamOwnerRoutes({ team: null, people: null, directory, store: {} as never, sees: () => true, publicBot: (bot) => bot });
    const answers: Array<[number, unknown]> = [];
    await route({ req: { headers: {} } as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://x${TEAM_PEOPLE_PATH}`), path: TEAM_PEOPLE_PATH, method: "GET",
      auth: asSession(session({ membershipAuthority: undefined, teamRole: undefined })), json: ((_res: ServerResponse, status: number, body: unknown) => { answers.push([status, body]); }) as never, readBody: (async () => ({})) as never });
    expect(answers).toEqual([[200, { people: [{ key: "p_ana", name: "Ana", email: ADA, here: false }] }]]);
  });

  it("say who manages bots, to nobody but who manages bots", async () => {
    const directory = { active: () => ["ana", "mia"].map((id) => ({ key: `p_${id}`, id, name: id, email: `${id}@acme.test` })), isActive: () => true, nameOf: () => null, managersOfBots: () => ["p_mia"] };
    const route = createTeamOwnerRoutes({ team: null, people: null, directory, store: {} as never, sees: () => true, publicBot: (bot) => bot });
    const asked = async (permissions: string[]) => {
      const auth = { kind: "session", scopes: ["client"], session: { id: "s", userId: "x", identityPerson: true }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth;
      return ((await callRoute(route, { method: "GET", path: TEAM_PEOPLE_PATH, auth })).body.people as Array<{ key: string; managesBots?: true }>).map((one) => [one.key, one.managesBots]);
    };
    expect(await asked(["bots.manage"])).toEqual([["p_ana", undefined], ["p_mia", true]]);
    expect(await asked(["usage.manage"])).toEqual([["p_ana", undefined], ["p_mia", undefined]]);
  });
});

describe("who owns a bot on a server", () => {
  const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego"), GONE = personKeyOf("gone");
  const person = (id: string, permissions: string[] = [], admin = false): RequestAuth => ({
    kind: "session", scopes: admin ? ["admin", "client"] : ["client"], session: { id: `s-${id}`, userId: id, identityPerson: true }, principal: { permissions: new Set(permissions) },
  }) as unknown as RequestAuth;
  const ana = person("ana"), diego = person("diego"), mia = person("mia", ["bots.manage"]), otto = person("otto", ["server.manage"], true);

  function server(extra: Array<Partial<BotRecord> & { id: string }> = []) {
    const bots = [
      { id: "reports", name: "Reports", createdBy: ANA, access: { everyone: "none", people: { [DIEGO]: "view" } }, visibility: { people: [ANA, DIEGO] } },
      { id: "payroll", name: "Payroll", createdBy: ANA, visibility: { people: [ANA] } },
      { id: "dmz", name: "DmzBot", defaultBot: { person: ANA } }, ...extra,
    ] as unknown as BotRecord[];
    const store = {
      get bots() { return bots; },
      bot: (id: string) => bots.find((bot) => bot.id === id) ?? null,
      patchBot: (id: string, patch: Partial<BotRecord>) => Object.assign(bots.find((one) => one.id === id)!, patch),
    };
    const rows: unknown[] = [], moved: string[] = [];
    const route = createTeamOwnerRoutes({ team: null, people: null, store: store as never, sees: (auth) => auth !== otto, publicBot: (bot) => bot,
      directory: { active: () => [], managersOfBots: () => [], isActive: (key) => key === ANA || key === DIEGO, nameOf: (key) => ({ [ANA]: "Ana", [DIEGO]: "Diego" })[key] ?? null },
      record: (_auth, row) => { rows.push(row); }, audienceMoved: (bot) => { moved.push(bot.id); } });
    const put = (auth: RequestAuth, id: string, body: unknown) => callRoute(route, { method: "PUT", path: `/api/bots/${id}/reports-to`, body, auth });
    const bulk = (auth: RequestAuth, body: unknown) => callRoute(route, { method: "PUT", path: "/api/team/reports-to", body, auth });
    return { store, rows, moved, put, bulk };
  }

  it("is changed by the owner now and by who manages bots, who gives the new one the bot to edit", async () => {
    for (const auth of [ana, mia]) {
      const { store, put, rows, moved } = server();
      const answer = await put(auth, "reports", { person: DIEGO });
      expect([answer.status, (answer.body.bot as BotRecord).reportsTo]).toEqual([200, DIEGO]);
      expect(memberLevel(store.bot("reports")!, { person: DIEGO })).toBe("edit");
      expect(memberLevel(store.bot("reports")!, { person: ANA }), "whoever handed it on keeps it").toBe("edit");
      expect(rows).toEqual([{ category: "bot", action: "owner.update", target: { kind: "bot", id: "reports", name: "Reports" }, before: { owner: ANA }, after: { owner: DIEGO } }]);
      expect(moved).toEqual([]);
    }
  });

  it("tells the streams again when the new owner did not see the bot before", async () => {
    const { store, put, moved } = server();
    expect((await put(ana, "payroll", { person: DIEGO })).status).toBe(200);
    expect(memberLevel(store.bot("payroll")!, { person: DIEGO })).toBe("edit");
    expect(memberLevel(store.bot("payroll")!, { person: ANA })).toBe("edit");
    expect(moved).toEqual(["payroll"]);
  });

  it("is not changed by anyone else, and a bot the caller does not see is no bot", async () => {
    const { store, put, rows } = server();
    const refused = await put(diego, "reports", { person: DIEGO });
    expect([refused.status, refused.body.errorKey]).toEqual([403, "serverError.owner.notAllowed"]);
    const hidden = await put(otto, "reports", { person: DIEGO });
    expect([hidden.status, hidden.body.errorKey]).toEqual([404, "serverError.bot.missing"]);
    expect([store.bot("reports")!.reportsTo, rows]).toEqual([undefined, []]);
  });

  it("never goes to someone disabled or unknown, nor to an address", async () => {
    const { store, put } = server();
    for (const to of [GONE, "diego@acme.test"]) {
      const refused = await put(ana, "reports", { person: to });
      expect([to, refused.status, refused.body.errorKey]).toEqual([to, 400, "serverError.owner.inactive"]);
    }
    for (const body of [{ email: "diego@acme.test" }, { person: null }, {}]) expect((await put(ana, "reports", body)).status).toBe(400);
    expect(store.bot("reports")!.reportsTo).toBeUndefined();
  });

  it("stays the person's on their own DmzBot, and refuses a second Chief of Staff by name", async () => {
    const { put } = server([{ id: "c1", name: "C1", chiefOfStaff: true, createdBy: ANA }, { id: "c2", name: "C2", chiefOfStaff: true, createdBy: DIEGO }]);
    const own = await put(mia, "dmz", { person: DIEGO });
    expect([own.status, own.body.errorKey, own.body.errorParams]).toEqual([409, "serverError.owner.personal", { bot: "DmzBot", name: "Ana" }]);
    const second = await put(mia, "c1", { person: DIEGO });
    expect([second.status, second.body.errorKey, second.body.errorParams]).toEqual([409, "serverError.owner.chiefConflict", { name: "Diego" }]);
  });

  it("is changed for many bots at once only by who manages bots", async () => {
    const { store, bulk, rows } = server();
    const body = { botIds: ["reports", "payroll", "dmz"], person: DIEGO };
    const refused = await bulk(ana, body);
    expect([refused.status, refused.body.errorKey]).toEqual([403, "serverError.owner.notAllowed"]);
    expect((await bulk(mia, { ...body, person: GONE })).body.errorKey).toBe("serverError.owner.inactive");
    expect((await bulk(mia, { ...body, botIds: ["reports", "nothing"] })).status).toBe(404);
    expect(rows).toEqual([]);
    expect((await bulk(mia, body)).status).toBe(200);
    expect(["reports", "payroll", "dmz"].map((id) => store.bot(id)!.reportsTo)).toEqual([DIEGO, DIEGO, undefined]);
    expect(rows).toHaveLength(2);
  });
});
