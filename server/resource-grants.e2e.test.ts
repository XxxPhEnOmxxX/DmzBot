// Releasing a company's MCP server to a bot, on a real server with the fake engine: who may, what the bot's turns mount
// before and after, and a turn nobody is at (a webhook's).
import { existsSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { fixtureApi } from "./testing/fixture-fetch.ts";
import { seedFixturePerson } from "./testing/server-fixture.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));

it("mounts a company server only while it is released, and only who manages connections releases", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "happy" });
  const { url, dataDir } = fixture.info;
  try {
    const owner = fixtureApi(url, fixture.auth!);
    const api = async (method: string, path: string, body?: unknown, status = 200) => {
      const answer = await owner(method, path, body);
      expect({ path, status: answer.status }).toEqual({ path, status });
      return answer.body as any;
    };
    const control = (args: string[]) => runControlDmz(args, { env: fixture.auth!.env }) as Promise<any>;
    await api("POST", "/api/mcp/servers", { name: "notes", command: process.execPath, args: ["--experimental-strip-types", FAKE_MCP] }, 201);
    await api("PATCH", "/api/mcp/servers/notes", { enabled: true });
    const { bot } = await control(["new-bot", "--name", "Scout"]);
    const released = async () => (await api("GET", `/api/bots/${bot.id}/resources`)).mcp;

    /** The MCP servers the engine was started with for the turn `start` sets off. */
    const mounted = async (start: () => Promise<unknown>) => {
      rmSync(fixture.fixtureDumpPath, { force: true });
      await start();
      await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 30_000 }).toBe(true);
      const { mcpConfig } = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { mcpConfig: { mcpServers: Record<string, unknown> } };
      expect((await control(["wait", "--bot", bot.id, "--timeout", "30"])).status).toBe("settled");
      return Object.keys(mcpConfig.mcpServers).filter((name) => name === "notes");
    };
    const send = () => control(["send", "--bot", bot.id, "--text", "Reply briefly."]);

    expect(await released()).toEqual([{ name: "notes", enabled: true, on: true, released: false }]);
    expect(await mounted(send)).toEqual([]);

    const member = seedFixturePerson(dataDir, url, { profile: "member" });
    expect((await member.api("PUT", "/api/resource-grants/mcp/notes", { scope: "all" })).status).toBe(403);
    expect((await member.api("GET", "/api/resource-grants")).status).toBe(403);
    expect(await released()).toMatchObject([{ released: false }]);

    expect(await api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [bot.id] })).toMatchObject({ bots: [bot.id] });
    expect(await released()).toMatchObject([{ released: true }]);
    expect(await mounted(send)).toEqual(["notes"]);

    // Withdrawn: a command server's running turn keeps it, so the answer says the next one (no box here).
    expect(await api("PUT", "/api/resource-grants/mcp/notes", { scope: "none" })).toMatchObject({ bots: [], takesEffect: "next-turn" });
    expect(await mounted(send)).toEqual([]);

    // A turn with no person at it follows the same release.
    const hook = await api("POST", "/api/webhooks", { name: "Leads", prompt: "Reply briefly.", botId: bot.id }, 201);
    await api("PATCH", `/api/webhooks/${hook.webhook.id}`, { enabled: true, verificationPending: false });
    const deliver = async () => {
      const answer = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect({ status: answer.status, body: await answer.text() }).toMatchObject({ status: 202 });
    };
    expect(await mounted(() => deliver())).toEqual([]);
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "all" });
    expect(await mounted(() => deliver())).toEqual(["notes"]);

    // Released to a group (F8): the bots of it and of the groups below, for as long as they are there.
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "none" });
    const group = async (name: string, parentId?: string) => (await api("POST", "/api/org/units", { name, ...(parentId ? { parentId } : {}) })).unit.id as string;
    const sales = await group("Sales"), desk = await group("Desk", sales), stock = await group("Stock");
    const me = (await api("GET", "/api/org")).candidates[0].id as string;
    for (const unit of [sales, desk, stock]) await api("PUT", `/api/org/units/${unit}/people/${me}`, { role: "responsible" });
    const move = (unitId: string | null) => api("PUT", `/api/bots/${bot.id}/unit`, { unitId });
    await move(desk);
    expect((await member.api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [], groups: [sales] })).status).toBe(403);
    expect(await api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [], groups: [sales] })).toMatchObject({ bots: [], groups: [sales] });
    expect(await released()).toMatchObject([{ released: true }]);
    // The screens read it: who gets it through the group, and what entering a group would bring, by name.
    expect((await api("GET", "/api/resource-grants")).grants["mcp:notes"]).toMatchObject({ groups: [sales], through: [bot.id] });
    expect(await api("GET", `/api/org/units/${desk}/gains`)).toEqual({ gains: ["notes"] });
    expect(await api("GET", `/api/org/units/${desk}/gains?bot=${bot.id}`)).toEqual({ gains: [] });
    expect((await member.api("GET", `/api/org/units/${desk}/gains`)).status).toBe(403);
    expect(await mounted(send)).toEqual(["notes"]);
    const hookEvents = async () => (await api("GET", `/api/automations/${hook.webhook.id}/activity`)).events.filter((event: any) => event.type === "resource-revoked").map((event: any) => [event.source, event.reason]);
    await move(stock);
    expect(await released()).toMatchObject([{ released: false }]);
    expect(await mounted(send)).toEqual([]);
    expect(await hookEvents()).toEqual([["mcp:notes", "release-withdrawn"]]);
    await move(desk);
    expect(await mounted(send)).toEqual(["notes"]);
    // The group that holds the bot moves out from under the released one.
    await api("PATCH", `/api/org/units/${desk}`, { parentId: stock });
    expect(await mounted(send)).toEqual([]);
    // A bot made straight into the released group has it from the start, by the same rule.
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [], groups: [sales] });
    const born = (await api("POST", "/api/bots", { name: "Born", unitId: sales }, 201)).bot.id as string;
    expect((await api("GET", `/api/bots/${born}/resources`)).mcp).toMatchObject([{ released: true }]);
    // Moving a whole group under a released one is asked about by name too.
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [], groups: [sales] });
    await move(desk);
    await api("PATCH", `/api/org/units/${desk}`, { parentId: stock });
    expect(await api("GET", `/api/org/units/${desk}/gains?parent=${sales}`)).toEqual({ gains: ["notes"], hidden: false });
    expect((await member.api("GET", `/api/org/units/${desk}/gains?parent=${sales}`)).status).toBe(403);
    // An export carries no release, so what comes back from it has only what is for every bot.
    const importedCopies = async () => {
      const before = new Set((await api("GET", "/api/bots")).bots.map((one: any) => one.id));
      const backup = await api("POST", "/api/teams/export", { format: "backup" });
      await api("POST", "/api/teams/import", backup, 201);
      const copy = (await api("GET", "/api/bots")).bots.find((one: any) => !before.has(one.id) && one.name.startsWith("Scout"));
      return (await api("GET", `/api/bots/${copy.id}/resources`)).mcp;
    };
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [bot.id] });
    expect(await released()).toMatchObject([{ released: true }]);
    expect(await importedCopies()).toMatchObject([{ released: false }]);
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "all" });
    expect(await importedCopies()).toMatchObject([{ released: true }]);
    // An archived group releases nothing, and keeps no release behind.
    const gone = await group("Gone");
    await api("PUT", "/api/resource-grants/mcp/notes", { scope: "bots", bots: [], groups: [gone] });
    await api("DELETE", `/api/org/units/${gone}`);
    expect((await api("GET", "/api/resource-grants")).grants).toEqual({});
  } finally {
    await fixture.close();
  }
}, 180_000);
