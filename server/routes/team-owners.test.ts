import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import { memberLevel } from "../bot-visibility.ts";
import { personKey, personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../identity/session-record.ts";
import type { BotRecord } from "../store.ts";
import { callRoute } from "./call-route.ts";
import { PASS } from "./table.ts";
import { createTeamOwnerRoutes, TEAM_PEOPLE_PATH } from "./team-owners.ts";

const ADA = "ada@acme.test", BOB = "bob@acme.test";

const session = (over: Partial<SessionRecord> = {}): SessionRecord => ({
  id: "s-bob", tokenHash: "0".repeat(64), label: "Desktop", createdAt: 1_000, lastSeenAt: 1_000, expiresAt: 9_000,
  email: BOB, teamRole: "member", membershipAuthority: "team", ...over,
});
const asSession = (record: SessionRecord): RequestAuth => ({ kind: "session", session: record, via: "cookie" }) as unknown as RequestAuth;
const BOB_SESSION = asSession(session());

describe("teammates' pictures", () => {

  it("is nothing off a team", async () => {
    const route = createTeamOwnerRoutes({ store: {} as never, sees: () => true, publicBot: (bot) => bot });
    const answers: number[] = [];
    const path = `${TEAM_PEOPLE_PATH}/${personKey({ id: "", email: ADA })}/picture`;
    await route({ req: { headers: {} } as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://x${path}`), path, method: "GET", auth: BOB_SESSION,
      json: ((_res: ServerResponse, status: number) => { answers.push(status); }) as never, readBody: (async () => ({})) as never });
    expect(answers).toEqual([404]);
    expect(await route({ req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL("http://x/api/team/people/x/picture"), path: "/api/team/people/x/picture", method: "GET",
      auth: BOB_SESSION, json: (() => {}) as never, readBody: (async () => ({})) as never })).toBe(PASS);
  });
});

describe("the people a server-mode app can name", () => {
  it("come from the directory, with key, name, address and whether they are here, whoever asks", async () => {
    const directory = { active: () => [{ key: "p_ana", id: "1", name: "Ana", email: ADA }], isActive: () => true, nameOf: () => null, managersOfBots: () => ["p_ana"] };
    const route = createTeamOwnerRoutes({ directory, store: {} as never, sees: () => true, publicBot: (bot) => bot });
    const answers: Array<[number, unknown]> = [];
    await route({ req: { headers: {} } as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://x${TEAM_PEOPLE_PATH}`), path: TEAM_PEOPLE_PATH, method: "GET",
      auth: asSession(session({ membershipAuthority: undefined, teamRole: undefined })), json: ((_res: ServerResponse, status: number, body: unknown) => { answers.push([status, body]); }) as never, readBody: (async () => ({})) as never });
    expect(answers).toEqual([[200, { people: [{ key: "p_ana", name: "Ana", email: ADA, here: false }] }]]);
  });

  it("say who manages bots, to nobody but who manages bots", async () => {
    const directory = { active: () => ["ana", "mia"].map((id) => ({ key: `p_${id}`, id, name: id, email: `${id}@acme.test` })), isActive: () => true, nameOf: () => null, managersOfBots: () => ["p_mia"] };
    const route = createTeamOwnerRoutes({ directory, store: {} as never, sees: () => true, publicBot: (bot) => bot });
    const asked = async (permissions: string[]) => {
      const auth = { kind: "session", session: { id: "s", userId: "x", identityPerson: true }, principal: { permissions: new Set(permissions) } } as unknown as RequestAuth;
      return ((await callRoute(route, { method: "GET", path: TEAM_PEOPLE_PATH, auth })).body.people as Array<{ key: string; managesBots?: true }>).map((one) => [one.key, one.managesBots]);
    };
    expect(await asked(["bots.manage"])).toEqual([["p_ana", undefined], ["p_mia", true]]);
    expect(await asked(["usage.manage"])).toEqual([["p_ana", undefined], ["p_mia", undefined]]);
  });
});

describe("who owns a bot on a server", () => {
  const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego"), GONE = personKeyOf("gone");
  const person = (id: string, permissions: string[] = []): RequestAuth => ({
    kind: "session", session: { id: `s-${id}`, userId: id, identityPerson: true }, principal: { permissions: new Set(permissions) },
  }) as unknown as RequestAuth;
  const ana = person("ana"), diego = person("diego"), mia = person("mia", ["bots.manage"]), otto = person("otto", ["server.manage"]);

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
    const route = createTeamOwnerRoutes({ store: store as never, sees: (auth) => auth !== otto, publicBot: (bot) => bot,
      directory: { active: () => [], managersOfBots: () => [], isActive: (key) => key === ANA || key === DIEGO, nameOf: (key) => ({ [ANA]: "Ana", [DIEGO]: "Diego" })[key] ?? null },
      record: (_auth, row) => { rows.push(row); }, audienceMoved: (bot) => { moved.push(bot.id); } });
    const put = (auth: RequestAuth, id: string, body: unknown) => callRoute(route, { method: "PUT", path: `/api/bots/${id}/reports-to`, body, auth });
    const bulk = (auth: RequestAuth, body: unknown) => callRoute(route, { method: "PUT", path: "/api/team/reports-to", body, auth });
    return { store, rows, moved, put, bulk };
  }

  it("is changed by who manages bots, who gives the new one the bot to edit", async () => {
    const { store, put, rows, moved } = server();
    const answer = await put(mia, "reports", { person: DIEGO });
    expect([answer.status, (answer.body.bot as BotRecord).reportsTo]).toEqual([200, DIEGO]);
    expect(memberLevel(store.bot("reports")!, { person: DIEGO })).toBe("edit");
    expect(memberLevel(store.bot("reports")!, { person: ANA }), "whoever owned it keeps it").toBe("edit");
    expect(rows).toEqual([{ category: "bot", action: "owner.update", target: { kind: "bot", id: "reports", name: "Reports" }, before: { owner: ANA }, after: { owner: DIEGO } }]);
    expect(moved).toEqual([]);
  });

  it("is not changed by its owner without bots.manage, whatever they could do before", async () => {
    const { store, put, rows, moved } = server();
    const refused = await put(ana, "reports", { person: DIEGO });
    expect([refused.status, refused.body.errorKey]).toEqual([403, "serverError.owner.notAllowed"]);
    expect([store.bot("reports")!.reportsTo, memberLevel(store.bot("reports")!, { person: DIEGO }), rows, moved]).toEqual([undefined, "view", [], []]);
  });

  it("tells the streams again when the new owner did not see the bot before", async () => {
    const { store, put, moved } = server();
    expect((await put(mia, "payroll", { person: DIEGO })).status).toBe(200);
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
      const refused = await put(mia, "reports", { person: to });
      expect([to, refused.status, refused.body.errorKey]).toEqual([to, 400, "serverError.owner.inactive"]);
    }
    for (const body of [{ email: "diego@acme.test" }, { person: null }, {}]) expect((await put(mia, "reports", body)).status).toBe(400);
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
