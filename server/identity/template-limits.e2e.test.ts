// A template on the real server, from the bot it is made of to the bot it brings (2026-12-28-04): what narrows a bot goes
// with it, what does not travel arrives closed, and a file that says nothing about limits brings a closed bot too.
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { parse, stringify } from "yaml";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Any = Record<string, any>;
let server: IdentityServer, owner: string;
const folder = mkdtempSync(join(tmpdir(), "dmz-template-limits-"));
const ok = async (method: string, path: string, body?: unknown): Promise<Any> => {
  const answer = await server.answer(method, path, owner, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
const all = () => JSON.parse(readFileSync(join(dirname(server.dumpPath), "bots.json"), "utf8")) as Any[];
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : [path]; });

/** The folder a bot's template is, by path. Only the template's own folder is walked: the rest of the server's is
 * alive, and a running Chrome keeps links there that lead to no file. */
async function templateOf(botId: string): Promise<Record<string, string>> {
  const { id } = await ok("POST", "/api/share/export", { botId });
  const made = files(join(dirname(server.dumpPath), "share", id)).find((path) => path.endsWith("/bot.md"))!;
  return Object.fromEntries(files(dirname(made)).map((path) => [path.slice(dirname(made).length + 1), readFileSync(path, "utf8")]));
}
async function added(sent: Record<string, string>): Promise<{ bot: Any; answer: Any }> {
  const before = new Set(all().map((bot) => bot.id)), answer = await ok("POST", "/api/share/import", { files: sent });
  return { bot: all().find((bot) => !before.has(bot.id))!, answer };
}

/** The same folder with its bot changed. */
function edited(sent: Record<string, string>, change: (agent: Any) => void): Record<string, string> {
  const [, front, body] = sent["bot.md"]!.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)!, definition = parse(front!);
  change(definition.agents[0]);
  return { ...sent, "bot.md": `---\n${stringify(definition)}---\n${body}` };
}

beforeAll(async () => { server = await startIdentityServer(); owner = server.ownerCookie(); }, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

// Nothing is connected to it either, so it has no browser and no computer (server/connections.ts).
const CLOSED = { composio: false, connectorTools: {}, mcpServers: [] };
const LIMITS = { approvalMode: "ask", toolScope: { deny: ["native:Bash"] }, toolsOff: ["web"], outbound: { policy: "ask" }, helperModel: false,
  memoryEnabled: false, memoryUpkeep: false, memoryLearnAboutMe: false, voiceNotes: false, xResearch: false, browserProfile: "guest" };

it("brings the limits of the bot it was made of, and closes what does not travel", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Origem", useDefaults: false });
  await ok("PATCH", `/api/bots/${bot.id}`, { ...LIMITS, networkAllow: ["interno.empresa.com"] });
  const sent = await templateOf(bot.id);
  expect(JSON.stringify(sent), "where the bot may go names the company's own places").not.toContain("interno.empresa.com");
  const made = await added(sent);
  expect(made.bot).toMatchObject({ ...LIMITS, ...CLOSED, networkAllow: ["none.invalid"] });
  expect(made.bot).not.toHaveProperty("connections");
  expect(made.answer.networkClosed).toEqual([made.bot.name]);
});

it("a bot with no limits brings none but what never travels", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Solto", useDefaults: false });
  await ok("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
  const made = await added(await templateOf(bot.id));
  expect(made.bot).toMatchObject(CLOSED);
  for (const field of ["approvalMode", "toolScope", "toolsOff", "networkAllow", "helperModel", "memoryEnabled"]) expect(made.bot, field).not.toHaveProperty(field);
  expect(made.answer).not.toHaveProperty("networkClosed");
});

it("a file that says nothing of limits brings a bot that asks", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Calado", useDefaults: false });
  const made = await added(edited(await templateOf(bot.id), (agent) => { delete agent.limits; agent.approval = "auto"; }));
  expect(made.bot).toMatchObject({ ...CLOSED, approvalMode: "ask", autoApprove: false });
});

it("a limit this server does not know refuses the file, instead of being left out", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Futuro", useDefaults: false });
  const later = edited(await templateOf(bot.id), (agent) => { agent.limits.noNight = true; });
  expect((await server.answer("POST", "/api/share/import", owner, {}, { files: later })).status).toBe(400);
});

it("a rule on a tool whose name had something taken out is replaced by the most closed one", async () => {
  const { bot } = await ok("POST", "/api/bots", { name: "Regra", useDefaults: false });
  await ok("PATCH", `/api/bots/${bot.id}`, { toolScope: { deny: ["mcp:crm:send_ana@empresa.com"] } });
  const sent = await templateOf(bot.id);
  expect(JSON.stringify(sent)).not.toContain("ana@empresa.com");
  expect((await added(sent)).bot.toolScope).toEqual({ allow: [] });
});
