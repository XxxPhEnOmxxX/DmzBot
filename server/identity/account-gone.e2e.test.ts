// G13: on a real server with people and a fake Composio project, the owner of a bot limited to an account that is gone hears
// of it once in their inbox; a read that fails says nothing, a restart says nothing again, and picking another ends it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startFakeComposioProject, type FakeComposioProject } from "../testing/fake-composio-project.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Line = { text?: string; tab?: string };

describe("the account a bot is limited to goes", () => {
  let server: IdentityServer, fake: FakeComposioProject, ana: string, bia: string, botId: string, company: string, first: string;

  const ok = async (cookie: string, method: string, path: string, body: unknown = {}, headers: Record<string, string> = {}) => {
    const answer = await server.answer(method, path, cookie, headers, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const readAccounts = () => server.answer("GET", "/api/connectors/connected", server.ownerCookie(), { "cache-control": "no-cache" }, undefined);
  const told = async (cookie: string, bot = "Dex"): Promise<Line[]> => ((await ok(cookie, "GET", "/api/inbox", undefined)) as { rows: Line[] }).rows
    .filter((row) => row.text?.includes(`account ${bot} was limited to`));

  beforeAll(async () => {
    fake = await startFakeComposioProject("ak_fake_project");
    server = await startIdentityServer({ DMZ_COMPOSIO_API: fake.api, DMZ_COMPOSIO_TOOLKITS_API: fake.api });
    await ok(server.ownerCookie(), "PATCH", "/api/config", { composio: { apiKey: "ak_fake_project" }, language: "en" });
    ana = server.cookieFor(["bots.create"]);
    bia = server.cookieFor(["bots.create"]);
    // Each has an inbox once their own DmzBot is there.
    for (const cookie of [ana, bia]) await ok(cookie, "GET", "/api/bots", undefined);
    await readAccounts();
    company = [...fake.sessions.values()][0]!;
    first = fake.connect(company, "slack");
    botId = ((await ok(ana, "POST", "/api/bots", { name: "Dex" })) as { bot: { id: string } }).bot.id;
    await ok(server.ownerCookie(), "PATCH", `/api/bots/${botId}`, { connectorScopes: { apps: { slack: "write" }, accounts: { slack: [first] } } });
    await readAccounts();
  }, 180_000);
  afterAll(async () => { await server?.stop(); await fake?.close(); });

  it("tells the owner once, never whoever only could use it, and ends it when another account is picked", async () => {
    expect(await told(ana)).toEqual([]);
    fake.down = true;
    await readAccounts();
    fake.down = false;
    expect(await told(ana), "a read that failed").toEqual([]);

    fake.accounts.splice(fake.accounts.findIndex((one) => one.id === first), 1);
    const second = fake.connect(company, "slack");
    await readAccounts();
    await readAccounts();
    await expect.poll(async () => (await told(ana)).length, { timeout: 10_000 }).toBe(1);
    const [line] = await told(ana);
    expect(JSON.stringify(line)).not.toContain(first);
    expect(JSON.stringify(line)).not.toContain(second);
    expect(await told(bia)).toEqual([]);

    await server.restart();
    await readAccounts();
    expect(await told(ana), "after a restart").toHaveLength(1);
    expect((await told(ana))[0]!.tab).toBe("info");

    await ok(server.ownerCookie(), "PATCH", `/api/bots/${botId}`, { connectorScopes: { apps: { slack: "write" }, accounts: { slack: [second] } } });
    await expect.poll(async () => (await told(ana))[0]?.tab, { timeout: 10_000 }).toBe("done");
  }, 180_000);

  // The real rule of who may: an owner who is gone is passed over, and who no longer may change the apps loses the line.
  it("passes over a disabled owner, tells who answers for the bot's group, and takes it back when they may no longer", async () => {
    const account = fake.connect(company, "notion");
    await readAccounts();
    const left = server.cookieFor(["bots.create"]);
    await ok(left, "GET", "/api/bots", undefined);
    const shut = ((await ok(left, "POST", "/api/bots", { name: "Shut" })) as { bot: { id: string } }).bot.id;
    await ok(server.ownerCookie(), "PATCH", `/api/bots/${shut}`, { connectorScopes: { apps: { notion: "write" }, accounts: { notion: [account] } } });
    const idOf = async (cookie: string) => ((await ok(cookie, "GET", "/api/identity/me", undefined)) as { person: { id: string } }).person.id;
    const biaId = await idOf(bia), leftId = await idOf(left);
    const unit = ((await ok(server.ownerCookie(), "POST", "/api/org/units", { name: "Desk" })) as { unit: { id: string } }).unit.id;
    await ok(server.ownerCookie(), "PUT", `/api/org/units/${unit}/people/${biaId}`, { role: "responsible" });
    await ok(server.ownerCookie(), "PUT", `/api/bots/${shut}/unit`, { unitId: unit });
    server.database((db) => db.prepare("UPDATE people SET state = 'disabled' WHERE id = ?").run(leftId));

    fake.accounts.splice(fake.accounts.findIndex((one) => one.id === account), 1);
    await readAccounts();
    await expect.poll(async () => (await told(bia, "Shut")).map((line) => line.tab), { timeout: 10_000 }).toEqual(["info"]);
    expect(await told(server.ownerCookie(), "Shut"), "not next in line").toEqual([]);

    // A group with bots keeps a responsible: the administrator takes it over, and the line moves with it.
    await ok(server.ownerCookie(), "PUT", `/api/org/units/${unit}/people/${await idOf(server.ownerCookie())}`, { role: "responsible" });
    await ok(server.ownerCookie(), "PUT", `/api/org/units/${unit}/people/${biaId}`, { role: "member" });
    await readAccounts();
    await expect.poll(async () => (await told(bia, "Shut"))[0]?.tab, { timeout: 10_000 }).toBe("done");
    await readAccounts();
    await expect.poll(async () => (await told(server.ownerCookie(), "Shut")).map((line) => line.tab), { timeout: 10_000 }).toEqual(["info"]);
  }, 180_000);
});
