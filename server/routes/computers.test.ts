// The mocked removal stands in for docker-over-SSH: these tests pin which aliases may reach it.
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "../config.ts";
import type { BotRecord } from "../store.ts";
import * as boat from "../boat.ts";
import { TeamComputers } from "../team-computers.ts";
import { configureUnitAccess } from "../unit-access.ts";
import * as vps from "../vps-computer.ts";
import { createComputerRoutes, type ComputerRouteDeps } from "./computers.ts";
import { PASS, type RouteContext } from "./table.ts";
import { ownerTestSession } from "../testing/session.ts";

vi.mock("../boat.ts", async (importOriginal) => ({ ...await importOriginal<typeof import("../boat.ts")>(), findBoat: vi.fn() }));

vi.mock("../vps-computer.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../vps-computer.ts")>();
  return { ...actual, removeManagedVpsComputer: vi.fn() };
});

const remove = vi.mocked(vps.removeManagedVpsComputer);
const CONTAINER = "dmzbot-vps-test-abc123";

beforeEach(() => {
  remove.mockReset();
  remove.mockResolvedValue({ removed: true, name: CONTAINER });
});

function fixture(bots: BotRecord[], cfg: AppConfig) {
  // Only what the VPS remove endpoint touches; any other dependency is absent, and a route that reached for one would throw.
  const deps = {
    store: { bot: () => null, bots, sections: [] },
    cfg,
    computerProviderConfigTransitions: new Set(),
    managedBoatOwners: () => [],
    claimManagedVpsMutation: () => () => {},
    teamComputers: { list: () => [] },
    routines: () => null,
  } as unknown as ComputerRouteDeps;
  const handler = createComputerRoutes(deps);
  const postRemove = async (body: Record<string, unknown>) => {
    const sent: Array<{ status: number; body: any }> = [];
    const out = await handler({
      req: { headers: { "content-type": "application/json" } } as unknown as IncomingMessage,
      res: {} as ServerResponse,
      url: new URL(`http://localhost/api/computers/vps/${CONTAINER}/remove`),
      path: `/api/computers/vps/${CONTAINER}/remove`,
      method: "POST",
      auth: ownerTestSession(),
      json: ((_res: ServerResponse, status: number, response: unknown) => {
        sent.push({ status, body: response });
      }) as RouteContext["json"],
      readBody: (async () => body) as RouteContext["readBody"],
    });
    expect(out).not.toBe(PASS);
    expect(sent).toHaveLength(1);
    return sent[0]!;
  };
  return { postRemove };
}

const cfgWith = (sshAlias: string): AppConfig => ({ vps: { sshAlias } }) as AppConfig;
const botWith = (vpsAlias?: string): BotRecord => ({ id: "bot-1", vpsAlias }) as BotRecord;

describe("POST /api/computers/vps/:name/remove", () => {
  it("refuses an alias no bot or default uses without touching SSH", async () => {
    const { postRemove } = fixture([botWith("alpha-vps")], cfgWith("production-vps"));

    const refused = await postRemove({ confirmName: CONTAINER, alias: "foreign-vps" });

    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/default server or a bot's own SSH alias/);
    expect(remove).not.toHaveBeenCalled();
  });

  it("lets a bot's own alias and the default through to removal", async () => {
    const { postRemove } = fixture([botWith("alpha-vps")], cfgWith("production-vps"));

    const perBot = await postRemove({ confirmName: CONTAINER, alias: "alpha-vps" });

    expect(perBot.status).toBe(200);
    expect(remove).toHaveBeenCalledWith({ vps: { sshAlias: "alpha-vps" } }, [], CONTAINER, CONTAINER);

    remove.mockClear();
    const fallback = await postRemove({ confirmName: CONTAINER, alias: "production-vps" });

    expect(fallback.status).toBe(200);
    expect(remove).toHaveBeenCalledWith({ vps: { sshAlias: "production-vps" } }, [], CONTAINER, CONTAINER);
  });

  it("keeps using the default server when no alias is given", async () => {
    const cfg = cfgWith("production-vps");
    const { postRemove } = fixture([botWith("alpha-vps")], cfg);

    const removed = await postRemove({ confirmName: CONTAINER });

    expect(removed.status).toBe(200);
    expect(remove).toHaveBeenCalledWith(cfg, [], CONTAINER, CONTAINER);
  });
});

describe("PATCH /api/team-computers/:id with a group", () => {
  it("assigns a ready computer to a living group, once no bot of that group is working", async () => {
    const directory = mkdtempSync(join(tmpdir(), "dmz-group-computer-route-"));
    const teamComputers = new TeamComputers(join(directory, "team-computers.json"), "22222222-2222-4222-8222-222222222222");
    const computer = teamComputers.create("Desk", "11111111-1111-4111-8111-111111111111");
    configureUnitAccess({ read: () => ({ units: new Map([["south", { parentId: null, defaultLevel: "chat" as const, archived: false, name: "Sul" }]]), people: new Map() }), active: () => new Set() });
    vi.mocked(boat.findBoat).mockResolvedValue({} as never);
    let working = true;
    const handler = createComputerRoutes({
      sessions: { isLive: () => true },
      store: { bot: () => null, bots: [{ id: "till", unitId: "south" }], sections: [] },
      cfg: {}, teamComputers, computerProviderConfigTransitions: new Set(), managedBoatOwners: () => [], routines: () => null,
      botHasActiveTurn: () => working, botComputerControlSnapshot: () => ({ held: false }), boatLifecycleBusyBots: new Set(),
      claimTeamComputerLifecycle: () => () => {}, teamComputerInUse: () => false,
    } as unknown as ComputerRouteDeps);
    const patch = async (body: Record<string, unknown>) => {
      let status = 0;
      await handler({ req: { headers: { "content-type": "application/json" } } as unknown as IncomingMessage, res: {} as ServerResponse,
        url: new URL(`http://localhost/api/team-computers/${computer.id}`), path: `/api/team-computers/${computer.id}`, method: "PATCH", auth: ownerTestSession(),
        json: ((_res: ServerResponse, code: number) => { status = code; }) as RouteContext["json"], readBody: (async () => body) as RouteContext["readBody"] });
      return status;
    };

    expect(await patch({ unit: "gone", acknowledgeSharedAccess: true }).catch((error: { status: number }) => error.status)).toBe(404);
    expect(await patch({ unit: "south", acknowledgeSharedAccess: true }).catch((error: { status: number }) => error.status)).toBe(409);
    working = false;
    expect(await patch({ unit: "south", acknowledgeSharedAccess: true })).toBe(200);
    expect(teamComputers.get(computer.id)).toMatchObject({ unit: "south", general: false });
    expect(await patch({ general: false, acknowledgeSharedAccess: true })).toBe(200);
    expect(teamComputers.get(computer.id)?.unit).toBeUndefined();
    configureUnitAccess(null);
    rmSync(directory, { recursive: true, force: true });
  });
});
