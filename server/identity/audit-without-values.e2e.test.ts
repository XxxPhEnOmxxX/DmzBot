// Who audits sees that a bot changed, when, by whom and in what; its values only when they edit it (2026-12-28-04).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
const folder = mkdtempSync(join(tmpdir(), "marca-pasta-"));
let server: IdentityServer, owner: string, auditor: string, bot: string, heir: string;
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await server.answer(method, path, who, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
const SECRETS = [folder, "MARCA-COMANDO", "marca-escopo", "GMAIL_MARCA", "marca.example"];

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  auditor = server.cookieFor(["audit.view"]);
  bot = (await ok(owner, "POST", "/api/bots", { name: "Cotador", useDefaults: false, visibility: "everyone" })).bot.id;
  await ok(owner, "PUT", `/api/bots/${bot}/access`, { everyone: "chat", people: {} });
  await ok(owner, "PATCH", `/api/bots/${bot}`, { cwd: folder, alwaysAllow: ["Bash:MARCA-COMANDO"], toolScope: { deny: ["mcp:marca-escopo:send"] }, connectorTools: { gmail: { tools: ["GMAIL_MARCA"] } }, networkAllow: ["marca.example"] });
  // Who reaches it, who answers for it and where it is.
  const person = (await ok(server.cookieFor([]), "GET", "/api/identity/me")).person.id;
  heir = personKeyOf(person);
  await ok(owner, "PUT", `/api/bots/${bot}/access`, { everyone: "chat", people: { [heir]: "edit" } });
  const { unit } = await ok(owner, "POST", "/api/org/units", { name: "Compras" });
  await ok(owner, "PUT", `/api/org/units/${unit.id}/people/${person}`, { role: "responsible" });
  await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId: unit.id });
  await ok(owner, "PATCH", "/api/config", { features: { browser: false } });
}, 120_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

it("in the activity and its file", async () => {
  const rows = (await ok(auditor, "GET", "/api/admin-activity?what=all&limit=200")).entries as Any[];
  const update = rows.find((row) => row.action === "bot.update")!;
  expect(update).toMatchObject({ who: expect.stringMatching(/./), at: expect.any(String), target: { name: "Cotador" }, valuesHidden: expect.arrayContaining(["cwd", "alwaysAllow", "toolScope", "connectorTools"]) });
  expect(update).not.toHaveProperty("after");
  expect(update.changed).toEqual(expect.arrayContaining(["cwd", "alwaysAllow", "toolScope", "connectorTools"]));
  const birth = rows.find((row) => row.action === "bot.create")!;
  expect(birth.changed.length).toBeGreaterThan(0);
  // Who may reach the bot is what an audit is for.
  const shared = rows.find((row) => row.action === "access.update" && JSON.stringify(row.after).includes(heir))!;
  expect(shared.after.access).toMatchObject({ everyone: "chat" });
  expect(rows.find((row) => row.action === "unit.update")!.after).toMatchObject({ unitId: expect.any(String) });
  for (const row of [shared, rows.find((one) => one.action === "unit.update")!]) expect(row).not.toHaveProperty("valuesHidden");
  // What is not a bot's keeps its values.
  expect(rows.find((row) => row.changed?.includes("features.browser"))).toHaveProperty("after");

  const file = await server.answer("GET", "/api/admin-activity.csv", auditor);
  for (const said of [JSON.stringify(rows), JSON.stringify(file.body)]) for (const value of SECRETS) expect(said).not.toContain(value);
  const whole = JSON.stringify(await ok(owner, "GET", "/api/admin-activity?what=all&limit=200"));
  expect(whole).toContain("MARCA-COMANDO");
  expect(whole).not.toContain("valuesHidden");
});

it("in the audit of the places a bot reaches", async () => {
  const about = async (who: string) => ((await ok(who, "GET", "/api/identity/audit?limit=100")) as Any);
  const said = JSON.stringify(await about(auditor));
  expect(said).toContain("agents.network-changed");
  expect(said).not.toContain("marca.example");
  expect(JSON.stringify(await about(owner))).toContain("marca.example");
  expect(JSON.stringify(await about(server.cookieFor(["audit.view", "agents.network"])))).toContain("marca.example");
});

it("once the bot is gone, but for who manages every bot", async () => {
  await ok(owner, "DELETE", `/api/bots/${bot}`);
  const said = JSON.stringify(await ok(auditor, "GET", "/api/admin-activity?what=all&limit=200"));
  expect(said).toContain("bot.delete");
  expect(said).toContain(heir);
  for (const value of SECRETS) expect(said).not.toContain(value);
  expect(JSON.stringify(await ok(owner, "GET", "/api/admin-activity?what=all&limit=200"))).toContain("MARCA-COMANDO");
});
