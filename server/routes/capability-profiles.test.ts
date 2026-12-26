import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CAPABILITY_PROFILE_IDS, CAPABILITY_PROFILES } from "../../shared/capability-profiles.ts";
import { createCapabilityProfiles } from "../capability-profiles.ts";
import type { BotRecord } from "../store.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createCapabilityProfileRoutes } from "./capability-profiles.ts";
import { PASS, type RouteContext } from "./table.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "capability-profile-routes-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function fixture() {
  const bots = [{ id: "one", name: "Lia", capabilityProfile: "support", toolsOn: ["pages", "teamwork"] }, { id: "two", name: "Otto" }, { id: "three", name: "Hidden", capabilityProfile: "support" }] as unknown as BotRecord[];
  const record = vi.fn(), changed = vi.fn();
  const handler = createCapabilityProfileRoutes({ profiles: createCapabilityProfiles({ file: join(dir, "p.json") }), bots: () => bots.filter(({ id }) => id !== "three"), record, changed });
  const ask = async (method: string, path: string, body?: unknown) => {
    let answer: { status: number; body: any } | undefined;
    const out = await handler({ req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth: ownerTestSession(),
      json: ((_res: ServerResponse, status: number, said: unknown) => { answer = { status, body: said }; }) as RouteContext["json"], readBody: (async () => body) as RouteContext["readBody"] });
    return out === PASS ? PASS : answer!;
  };
  return { ask, record, changed };
}

it("lists the profiles, measured or not, with the bots of each the asker sees and what each keeps", async () => {
  const { ask } = fixture(), { status, body } = await ask("GET", "/api/capability-profiles") as any;
  expect(status).toBe(200);
  expect(body.profiles.map((one: any) => [one.id, one.measured, one.altered])).toEqual(CAPABILITY_PROFILE_IDS.map((id) => [id, CAPABILITY_PROFILES[id].measured !== undefined, false]));
  expect(body.profiles[0].bots).toEqual([{ id: "one", name: "Lia", keeps: ["pages"] }]);
  expect(body.profiles[1].bots).toEqual([]);
});

it("adjusts one and puts it back, telling the activity log what it was", async () => {
  const { ask, record, changed } = fixture();
  expect(await ask("PATCH", "/api/capability-profiles/chief", { off: ["voice"] })).toMatchObject({ status: 200, body: { profile: { id: "chief", off: ["voice"], altered: true } } });
  expect(record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ category: "bot", action: "capability-profile.update", target: { kind: "capability-profile", id: "chief", name: "Coordinator" }, changed: ["off"], after: { off: ["voice"] } }));
  expect(record.mock.calls[0]![1].before.off).toContain("credentials");
  expect(changed).toHaveBeenCalledTimes(1);
  await ask("PATCH", "/api/capability-profiles/chief", { off: ["voice"] });
  expect(record, "the same list again is no change").toHaveBeenCalledTimes(1);
  expect(await ask("PATCH", "/api/capability-profiles/chief", { off: null })).toMatchObject({ status: 200, body: { profile: { altered: false } } });
});

it("refuses what is not a capability and a profile there is not, and makes none", async () => {
  const { ask, record } = fixture();
  for (const body of [{}, null, { off: "voice" }, { off: ["browser"] }, { off: ["mcp:crm"] }, { off: ["memory"] }, { off: ["voice"], name: "Mine" }]) expect((await ask("PATCH", "/api/capability-profiles/chief", body) as any).status, JSON.stringify(body)).toBe(400);
  expect((await ask("PATCH", "/api/capability-profiles/mine", { off: [] }) as any).status).toBe(404);
  expect(await ask("POST", "/api/capability-profiles", { id: "mine", off: [] })).toBe(PASS);
  expect((await ask("PATCH", "/api/capability-profiles/chief", { off: ["memory", "mcp:crm"] }) as any).body.error).toBe("memory, mcp:crm can't be in off: a profile leaves Memory and MCP servers to each bot's own settings");
  expect(record).not.toHaveBeenCalled();
});
