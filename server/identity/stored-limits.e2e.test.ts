// A limit damaged on disk, on the real server (2026-12-28-04): the bot comes back at the most closed there is, never with
// no limit, the file holds that from then on, and the activity says which bot and which fields.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, owner: string;
const ok = async (method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await server.answer(method, path, owner, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
const make = async (name: string) => (await ok("POST", "/api/bots", { name, useDefaults: false })).bot.id as string;
const saved = (id: string) => (JSON.parse(readFileSync(join(dirname(server.dumpPath), "bots.json"), "utf8")) as Any[]).find((bot) => bot.id === id)!;

beforeAll(async () => { server = await startIdentityServer(); owner = server.ownerCookie(); }, 120_000);
afterAll(async () => { await server?.stop(); });

it("closes it, saves it closed and records it once", async () => {
  const [level, many, fine] = [await make("Nivel"), await make("Muitos"), await make("Inteiro")];
  await ok("PATCH", `/api/bots/${fine}`, { approvalMode: "auto", toolsOff: ["web"], networkAllow: ["example.com"] });
  const before = saved(fine);
  await server.restart((dataDir) => {
    const file = join(dataDir, "bots.json"), bots = JSON.parse(readFileSync(file, "utf8")) as Any[];
    Object.assign(bots.find((bot) => bot.id === level)!, { approvalMode: "MARCA-DANO" });
    Object.assign(bots.find((bot) => bot.id === many)!, { composio: "nao", browser: "nao", memoryEnabled: "nao", networkAllow: "x", mcpServers: "x", outbound: { policy: "x" }, toolsOff: "web" });
    writeFileSync(file, JSON.stringify(bots));
  });
  const listed = (await ok("GET", "/api/bots")).bots as Any[], seen = (id: string) => listed.find((bot) => bot.id === id)!;
  expect(seen(level).approvalMode).toBe("ask");
  expect(seen(many)).toMatchObject({ composio: false, browser: false, memoryEnabled: false, mcpServers: [], outbound: { policy: "ask" } });
  expect(seen(many).toolsOff).toContain("web");
  expect((await ok("GET", `/api/bots/${many}/network`)).networkAllow).toEqual(["none.invalid"]);
  expect(saved(level)).toMatchObject({ approvalMode: "ask", autoApprove: false });
  expect(saved(many)).toMatchObject({ composio: false, browser: false, networkAllow: ["none.invalid"] });
  expect(saved(fine)).toEqual(before);

  const rows = async () => ((await ok("GET", "/api/admin-activity?what=bot&limit=200")).entries as Any[]).filter((row) => row.action === "bot.limits-closed");
  const told = await rows();
  expect(told.map((row) => [row.target.name, [...row.changed].sort()]).sort()).toEqual([
    ["Muitos", ["browser", "composio", "mcpServers", "memoryEnabled", "networkAllow", "outbound", "toolsOff"]], ["Nivel", ["approvalMode"]],
  ]);
  expect(JSON.stringify(told)).not.toContain("MARCA-DANO");
  await server.restart();
  expect(await rows()).toHaveLength(2);
}, 120_000);
