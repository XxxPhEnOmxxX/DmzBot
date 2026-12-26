// `dmzbot team apply` makes groups of a file's teams (2026-12-13-11 R1f), through the command line as it runs in the
// container: on behalf of a person, against the server's own port.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runHeadless } from "../headless/main.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Json = Record<string, any>;
let server: IdentityServer, owner: string, dataDir: string, port: string, dir: string;

const ok = async (method: string, path: string, body?: unknown): Promise<Json> => {
  const answer = await server.answer(method, path, owner, {}, body ?? {});
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
};
const dmz = async (args: string[]) => {
  const out: string[] = [], err: string[] = [];
  const io = { out: (text: string) => { out.push(text); }, err: (text: string) => { err.push(text); }, readStdin: async () => "" };
  const code = await runHeadless(args, { io, env: { DMZ_DATA_DIR: dataDir, DMZ_PORT: port, DMZ_PUBLIC_URL: "https://dmz.example.test" } });
  return { code, out: out.join("\n"), err: err.join("\n") };
};

const FILE = `version: 1
teams:
  - name: Sales
    brief: We sell.
  - name: Support
    brief: We answer.
bots:
  - name: Ana
    team: Sales
  - name: Bia
    team: Support
    chief: true
rooms:
  - name: Desk
    team: Support
    members: [Bia, Ana]
`;

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  dir = mkdtempSync(join(tmpdir(), "dmz-team-apply-groups-"));
  await server.restart((folder) => { dataDir = folder; });
  port = String(server.port());
}, 180_000);
afterAll(async () => { await server?.stop(); await removeTempDir(dir); });

describe("team apply on a server", () => {
  it("makes a group of each team, makes no department, and then changes nothing", async () => {
    const path = join(dir, "team.yaml");
    writeFileSync(path, FILE);
    const applied = await dmz(["team", "apply", path, "--as", "owner@example.test"]);
    expect(applied.code, applied.err + applied.out).toBe(0);

    const org = await ok("GET", "/api/org") as { units: Json[]; movable: Json[] };
    const unit = (name: string) => org.units.find((one) => one.name === name)!;
    expect((await ok("GET", `/api/org/units/${unit("Sales").id}/context`)).text).toBe("We sell.");
    const { bots, groups } = await ok("GET", "/api/bots?messages=0") as { bots: Json[]; groups: Json[] };
    const bot = (name: string) => bots.find((one) => one.name === name)!;
    const unitOf = (name: string) => org.movable.find((one) => one.id === bot(name).id)!.unitId;
    expect([unitOf("Ana"), unitOf("Bia")]).toEqual([unit("Sales").id, unit("Support").id]);
    expect([bot("Ana").section, bot("Bia").section]).toEqual([undefined, undefined]);
    expect((await ok("GET", "/api/sidebar-sections")).sections).toEqual([]);
    expect(unit("Support").coordinatorId).toBe(bot("Bia").id);
    expect(groups.find((one) => one.name === "Desk")?.section).toBeUndefined();

    // `--team` picks a group's bots for a person, on the operator credential
    const paused = await dmz(["bots", "pause", "--team", "Sales", "--as", "owner@example.test", "--dry-run", "--json"]);
    expect(paused.code, paused.err + paused.out).toBe(0);
    const asked = (JSON.parse(paused.out) as { requests: Json[] }).requests.map((one) => one.id);
    expect(asked).toEqual([bot("Ana").id]);

    const again = await dmz(["team", "apply", path, "--as", "owner@example.test", "--check"]);
    expect(again.code, again.err + again.out).toBe(0);

    const out = join(dir, "exported.yaml");
    const exported = await dmz(["team", "export", "--out", out, "--as", "owner@example.test"]);
    expect(exported.code, exported.err + exported.out).toBe(0);
    const back = await dmz(["team", "apply", out, "--as", "owner@example.test", "--check"]);
    expect(back.code, back.err + back.out).toBe(0);
  }, 120_000);
});
