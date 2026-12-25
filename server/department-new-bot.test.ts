// A bot made inside a department, through the create route with the bodies New bot sends for each
// "Who can use it" choice. A department shares it with nobody; nothing is open to everyone unless that was the choice.
import { testSession } from "./testing/session.ts";
import { rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it } from "vitest";

import type { WireBot } from "../shared/wire.ts";
import { VisibleSet, type DepartmentRule, type Viewer } from "./bot-visibility.ts";
import { DATA_DIR, type AppConfig } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { audienceOf, departmentHasExtraPeople, departmentLevel, departmentShares } from "./department-access.ts";
import { privateUntilShared } from "./new-bot-sharing.ts";
import type { RequestAuth } from "./request-auth.ts";
import { createBotCreateRoutes, type BotCreateRouteDeps } from "./routes/bots-create.ts";
import { PASS, type RouteContext } from "./routes/table.ts";
import { ensureSections, writeDepartmentMembers } from "./section-context.ts";
import { Store, type BotRecord } from "./store.ts";

const OLIVE = "olive@acme.test", MIRA = "mira@acme.test", LEO = "leo@acme.test", GUEST = "guest@elsewhere.test";
const RULE: DepartmentRule = { audience: audienceOf, level: departmentLevel, shares: departmentShares, extraPeople: departmentHasExtraPeople };
const TEAM = { of: () => "team" as const, person: null };
const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const PRIVATE = { everyone: "none", people: {} };

const member = (email: string): Viewer => ({ kind: "member", email });

function teamCloud() {
  const store = Object.assign(new Store(() => sonnet), { newBotSharing: privateUntilShared });
  const handler = createBotCreateRoutes({
    store, cfg: {} as AppConfig, presetStore: { resolve: () => null }, orgInstallStatuses: () => new Map(),
    maxWorkspaceBots: 100, paused: () => false, serverPeople: { isActive: () => true },
    cloudOwnerKey: null, cloudRoutineAuthors: null, routines: () => null, storedAvatarExists: () => false,
    defaultSelection: async () => sonnet, checkedModelSelection: (raw: unknown) => ({ ok: true, selection: raw as ModelSelection }),
    cloudOwnerSession: () => false, wireBot: (record: BotRecord) => record as unknown as WireBot,
  } as unknown as BotCreateRouteDeps);
  const auth = { ...testSession({ email: OLIVE, permissions: "all" }), session: { id: "s", email: OLIVE, membershipAuthority: "team" } } as unknown as RequestAuth;
  const create = async (body: Record<string, unknown>): Promise<BotRecord> => {
    const sent: Array<{ status: number; body: any }> = [];
    const out = await handler({
      req: { headers: {} } as unknown as IncomingMessage, res: {} as ServerResponse, url: new URL("http://localhost/api/bots"),
      path: "/api/bots", method: "POST", auth,
      json: ((_res: ServerResponse, status: number, response: unknown) => { sent.push({ status, body: response }); }) as RouteContext["json"],
      readBody: (async () => body) as RouteContext["readBody"],
    });
    expect(out).not.toBe(PASS);
    expect(sent[0]!.status, JSON.stringify(sent[0]!.body)).toBe(201);
    return store.bot(sent[0]!.body.bot.id)!;
  };
  const sees = (bot: BotRecord, email: string) => new VisibleSet([bot], [], member(email), undefined, TEAM, RULE);
  return { create, sees };
}

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  ensureSections(["Marketing", "Engineering"]);
  writeDepartmentMembers("Marketing", [{ name: "Olive", email: OLIVE }, { name: "Mira", email: MIRA }, { name: "Guest", email: GUEST }]);
  writeDepartmentMembers("Engineering", [{ name: "Leo", email: LEO }]);
});

describe("a bot made in a department", () => {
  it("is nobody else's by default, whoever the department's list names", async () => {
    const { create, sees } = teamCloud();
    const echo = await create({ name: "Echo", section: "Marketing", useDefaults: false });
    expect(echo.section).toBe("Marketing");
    expect(echo.access).toEqual(PRIVATE);
    for (const email of [MIRA, LEO, GUEST]) expect(sees(echo, email).bot(echo.id), email).toBe(false);
  });

  it("is only its maker's when Only me files it outside any department", async () => {
    const { create, sees } = teamCloud();
    const mine = await create({ name: "Notes", section: "", useDefaults: false });
    expect(mine.section).toBeUndefined();
    expect(mine.access).toEqual(PRIVATE);
    for (const email of [MIRA, LEO]) expect(sees(mine, email).bot(mine.id)).toBe(false);
  });

  it("is everyone's only when Everyone was chosen", async () => {
    const { create, sees } = teamCloud();
    const open = await create({ name: "Herald", section: "Marketing", visibility: "everyone", useDefaults: false });
    expect(open.access).toBeUndefined();
    expect(open.visibility).toBeUndefined();
    for (const email of [MIRA, LEO]) expect(sees(open, email).bot(open.id)).toBe(true);
  });
});
