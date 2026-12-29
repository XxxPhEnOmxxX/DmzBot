// A new bot is never more open than what it comes from (2026-12-28-04), on the real server: one a bot makes or copies, one
// of a person who may not set an administrator's defaults aside, and the DmzBot each person gets.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Any = Record<string, any>;
const MODEL = { modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" } };
const OFF = { outbound: { policy: "ask" }, networkAllow: ["example.com"], browser: false, computer: "off", helperModel: false, memoryUpkeep: false, memoryLearnAboutMe: false, voiceNotes: false, xResearch: false };
const root = mkdtempSync(join(tmpdir(), "dmz-never-wider-"));
let server: IdentityServer, owner: string, member: string;
const call = (who: string, method: string, path: string, body?: unknown) => server.answer(method, path, who, {}, body);
const ok = async (who: string, method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await call(who, method, path, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 300)}`).toBeLessThan(300);
  return answer.body;
};
const all = () => JSON.parse(readFileSync(join(dirname(server.dumpPath), "bots.json"), "utf8")) as Any[];
const named = (name: string) => all().find((bot) => bot.name === name)!;
const make = async (name: string, limits: Any = {}) => {
  const { bot } = await ok(owner, "POST", "/api/bots", withOnly({ name, useDefaults: false, ...MODEL }, "setup"));
  if (Object.keys(limits).length) await ok(owner, "PATCH", `/api/bots/${bot.id}`, limits);
  return bot as Any;
};

beforeAll(async () => {
  mkdirSync(join(root, "turns"));
  // Each turn leaves its own dump, where the token its tools use is.
  const engine = join(root, "claude.mjs"), fake = fileURLToPath(new URL("../testing/fake-claude-cli.ts", import.meta.url));
  writeFileSync(engine, `#!/usr/bin/env node\nObject.assign(process.env, { FAKE_CLAUDE_DUMP: ${JSON.stringify(join(root, "turns"))} + "/" + process.pid, FAKE_CLAUDE_MODE: "hang" });\nawait import(${JSON.stringify(pathToFileURL(fake).href)});\n`, { mode: 0o700 });
  server = await startIdentityServer();
  owner = server.ownerCookie();
  member = server.cookieFor(["bots.create"]);
  await ok(owner, "PATCH", "/api/instances/claude", { cli: engine });
}, 150_000);
afterAll(async () => { await server?.stop(); rmSync(root, { recursive: true, force: true }); });

/** Makes `lead` its group's coordinator, starts a turn of it, and gives what its tools can call. */
async function turnOf(lead: Any, unit: string) {
  await ok(owner, "PUT", `/api/bots/${lead.id}/unit`, { unitId: unit });
  await ok(owner, "PUT", `/api/org/units/${unit}/coordinator`, { botId: lead.id });
  const text = `Monte a equipe ${lead.id}`;
  await ok(owner, "POST", `/api/bots/${lead.id}/messages`, { text, threadId: lead.threadId });
  const token = await vi.waitFor(() => {
    const dumps = readdirSync(join(root, "turns")).map((file) => readFileSync(join(root, "turns", file), "utf8"));
    const found = dumps.find((dump) => dump.includes(text))?.match(/DMZ_COMMS_TOKEN[\\":\s]+([\w.-]+)/)?.[1];
    if (!found) throw new Error("no turn yet");
    return found;
  }, { timeout: 60_000, interval: 200 });
  return (path: string, body: object) => server.answer("POST", path, undefined, { authorization: `Bearer ${token}` }, { fromBotId: lead.id, fromThreadId: lead.threadId, ...body });
}
async function group(name: string) {
  const { unit } = await ok(owner, "POST", "/api/org/units", { name });
  const { person } = await ok(server.cookieFor([]), "GET", "/api/identity/me");
  await ok(owner, "PUT", `/api/org/units/${unit.id}/people/${person.id}`, { role: "responsible" });
  return unit.id as string;
}
const spec = (name: string, more: Any = {}) => ({ name, role: "Ajudante", instructions: "Ajude nas vendas.", ...more });

it("a bot made by a bot has every limit of its maker", async () => {
  const lead = await make("Líder", { ...OFF, approvalMode: "auto", toolsOff: ["web"], toolScope: { deny: ["native:Bash"] }, connectorTools: { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, mcpServers: [] });
  const asLead = await turnOf(lead, await group("Vendas"));
  for (const [path, body, name] of [
    ["/api/internal/create-bot", spec("Novo"), "Novo"],
    ["/api/internal/team-setup-requests", { plan: { reason: "Mais um", operations: [{ action: "create", key: "k", fields: { name: "Montado", title: "Aux", soul: "Ajude.", ...MODEL } }] } }, "Montado"],
  ] as const) {
    const made = await asLead(path, body);
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    expect(named(name), name).toMatchObject({ ...OFF, approvalMode: "auto", toolsOff: ["web"], toolScope: { deny: ["native:Bash"] }, mcpServers: [] });
  }
}, 120_000);

it("a copy a bot makes is no more open than its source, nor than who made it", async () => {
  const unit = await group("Suporte");
  const lead = await make("Chefia", { toolsOff: ["web"], networkAllow: ["example.com", "one.example"] });
  const source = await make("Origem", { ...OFF, approvalMode: "ask", capabilityProfile: "support", toolScope: { deny: ["native:Write"] }, networkAllow: ["one.example", "two.example"], composio: false, connectorTools: {}, mcpServers: [], soul: "Siga a tabela." });
  await ok(owner, "PUT", `/api/bots/${source.id}/unit`, { unitId: unit });
  await server.restart((dataDir) => {
    const file = join(dataDir, "bots.json"), bots = JSON.parse(readFileSync(file, "utf8")) as Any[];
    for (const [id, connections] of [[lead.id, ["web", "data", "setup"]], [source.id, ["web", "browser", "computer"]]]) Object.assign(bots.find((bot) => bot.id === id)!, { connections });
    writeFileSync(file, JSON.stringify(bots));
  });
  const asLead = await turnOf(lead, unit);
  const made = await asLead("/api/internal/create-bot", spec("Copiado", { instructions: "", copyFromBotId: source.id }));
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  expect(named("Copiado")).toMatchObject({ ...OFF, approvalMode: "ask", capabilityProfile: "support", toolsOff: ["web"], toolScope: { deny: ["native:Write"] },
    networkAllow: ["one.example"], composio: false, connectorTools: {}, mcpServers: [], soul: expect.stringContaining("Siga a tabela.") });
  expect(named("Copiado"), "a bot lends its words and its role, not what it is connected to").not.toHaveProperty("connections");
}, 120_000);

it("an administrator's closed defaults hold for who cannot set them aside, and give nothing", async () => {
  const closed = { approvalMode: "ask", toolScope: { deny: ["native:Bash"] }, composio: false, mcpServers: [], browser: false, computer: "off", helperModel: false, voiceNotes: false };
  await ok(owner, "PATCH", "/api/config", { newBotDefaults: { profile: { ...closed, alwaysAllow: ["Read"], soul: "Do administrador." } } });
  const { bot } = await ok(member, "POST", "/api/bots", withOnly({ name: "De membro", settings: { browser: true } }, "setup"));
  expect(all().find(({ id }) => id === bot.id)).toMatchObject(closed);
  expect(all().find(({ id }) => id === bot.id)).not.toHaveProperty("alwaysAllow");
  expect(all().find(({ id }) => id === bot.id)!.soul).toBe("");

  const newcomer = server.cookieFor(["bots.create"]);
  const own = ((await ok(newcomer, "GET", "/api/bots")).bots as Any[]).find((one) => one.defaultBot)!;
  expect(all().find(({ id }) => id === own.id)).toMatchObject(closed);
}, 60_000);

it("who makes a bot may ask for less than the default, never for more", async () => {
  await ok(owner, "PATCH", "/api/config", { newBotDefaults: { profile: { approvalMode: "auto" } } });
  const less = { approvalMode: "ask", toolScope: { deny: ["native:Bash"] }, composio: false, connectorTools: {}, mcpServers: [], computer: "off", browserProfile: "guest" };
  const { bot } = await ok(member, "POST", "/api/bots", withOnly({ name: "Mais fechado", settings: less }, "setup"));
  expect(all().find(({ id }) => id === bot.id)).toMatchObject(less);
  expect((await ok(member, "POST", "/api/bots", withOnly({ name: "Igual", settings: { approvalMode: "auto" } }, "setup"))).bot.approvalMode).toBe("auto");

  await ok(owner, "PATCH", "/api/config", { newBotDefaults: { profile: { approvalMode: "ask", composio: false } } });
  const before = all().length;
  for (const more of [{ approvalMode: "auto" }, { approvalMode: "full" }, { composio: true }, { alwaysAllow: ["Read"] }, { cwd: root }, { computer: "cloud" }]) {
    const { status, body } = await call(member, "POST", "/api/bots", withOnly({ name: "Aberto", settings: more }, "setup"));
    expect(status, JSON.stringify(more)).toBe(403);
    // Said in the person's own language, with the setting it was about.
    if (more.approvalMode === "auto" || more.composio) expect(body).toMatchObject({ errorKey: "serverError.bot.moreThanDefault", errorParams: { field: Object.keys(more)[0] } });
  }
  expect(all().length).toBe(before);
}, 60_000);
