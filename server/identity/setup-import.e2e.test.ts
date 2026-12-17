// Bringing skills and tools from Claude Code and Codex in server mode (2026-12-17-17): each person into their own bots,
// MCP servers only with connectors.manage and never with a value. Two people and an admin of connections, on the real server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { buildZip } from "../testing/zip-fixture.ts";

type Bot = { id: string };
type Preview = {
  skills: Array<{ name: string }>; secret: string[]; bots: Bot[];
  tools: Array<{ name: string; status: string; values: string[]; blocked?: string }>;
};

const KEY = `sk-ant-api03-${"b".repeat(40)}`;
const skill = (name: string, body: string) => `---\nname: ${name}\ndescription: ${name} skill\n---\n${body}\n`;
const zip = (body = "Tidy the chairs.") => buildZip([
  { name: ".claude/skills/tidy/SKILL.md", data: skill("tidy", body) },
  { name: ".claude/skills/tidy/notes.md", data: "Plain notes." },
  { name: ".claude/skills/leaky/SKILL.md", data: skill("leaky", `Use ${KEY}.`) },
  { name: ".claude.json", data: JSON.stringify({ mcpServers: {
    mail: { command: "npx", args: ["mail-server"], env: { MAIL_TOKEN: KEY } },
    web: { type: "http", url: "https://web.example.test/mcp", headers: { Authorization: `Bearer ${KEY}` } },
  } }) },
]).toString("base64");

let server: IdentityServer;
let ana: string, bia: string, admin: string;
let anas: Bot, second: Bot, bias: Bot;

beforeAll(async () => {
  server = await startIdentityServer();
  ana = server.cookieFor(["bots.create"]);
  bia = server.cookieFor(["bots.create"]);
  admin = server.cookieFor(["bots.create", "bots.manage", "connectors.manage"]);
  const make = async (cookie: string, name: string) => {
    const made = await server.answer("POST", "/api/bots", cookie, {}, { name });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    return made.body.bot as Bot;
  };
  anas = await make(ana, "Ada");
  second = await make(ana, "Ari");
  bias = await make(bia, "Bo");
}, 120_000);
afterAll(async () => { await server?.stop(); });

const preview = (cookie: string, archive = zip()) => server.answer("POST", "/api/setup-import/preview", cookie, {}, { zip: archive });
const apply = (cookie: string, chosen: { skills?: string[]; botIds?: string[]; tools?: string[] }, archive = zip()) =>
  server.answer("POST", "/api/setup-import/apply", cookie, {}, { zip: archive, skills: [], botIds: [], tools: [], ...chosen });
const skillsOf = async (cookie: string, bot: Bot) =>
  ((await server.answer("GET", `/api/bots/${bot.id}/skills`, cookie)).body.skills as Array<{ name: string; enabled: boolean }> ?? [])
    .filter((one) => one.name === "tidy" || one.name === "leaky").map((one) => [one.name, one.enabled]);
const servers = async () => (await server.answer("GET", "/api/mcp/servers", admin)).body;

describe("an uploaded AI app folder", () => {
  it("shows a person what it holds and only their own bots, with no value of anything", async () => {
    const seen = await preview(ana);
    expect(seen.status, JSON.stringify(seen.body)).toBe(200);
    const body = seen.body as unknown as Preview;
    expect(body.skills.map((one) => one.name)).toEqual(["tidy"]);
    expect(body.secret).toEqual(["leaky"]);
    expect(body.bots.map((bot) => bot.id)).toEqual(expect.arrayContaining([anas.id, second.id]));
    expect(body.bots.map((bot) => bot.id)).not.toContain(bias.id);
    expect(body.tools.map((tool) => [tool.name, tool.values, tool.blocked])).toEqual([["mail", ["MAIL_TOKEN"], "connectors"], ["web", ["Authorization"], "connectors"]]);
    expect(JSON.stringify(seen.body)).not.toContain(KEY);
  });

  it("is refused to a stranger and, when it is not a plain archive, to anyone", async () => {
    expect((await preview("")).status).toBe(401);
    const escaping = buildZip([{ name: "../x", data: "x" }]).toString("base64");
    const refused = await preview(ana, escaping);
    expect([refused.status, refused.body.errorKey]).toEqual([400, "serverError.setupImport.unsafe"]);
    expect((await preview(ana, "bm90IGEgemlw")).body.errorKey).toBe("serverError.setupImport.unreadable");
  });

  it("puts skills on the person's own bots, and refuses the whole request that names another's", async () => {
    const foreign = await apply(ana, { skills: ["tidy"], botIds: [anas.id, bias.id] });
    expect(foreign.status).toBe(403);
    expect(await skillsOf(ana, anas)).toEqual([]);
    // Someone who manages every bot still imports only into their own.
    expect((await apply(admin, { skills: ["tidy"], botIds: [bias.id] })).status).toBe(403);
    expect(await skillsOf(bia, bias)).toEqual([]);

    const done = await apply(ana, { skills: ["tidy"], botIds: [anas.id, second.id] });
    expect(done.body, JSON.stringify(done.body)).toMatchObject({ skills: { added: ["tidy"], skipped: [], review: [] } });
    for (const bot of [anas, second]) expect(await skillsOf(ana, bot)).toEqual([["tidy", true]]);
    expect(await skillsOf(bia, bias)).toEqual([]);
    // Bia does not so much as see Ana's bot.
    expect((await server.answer("GET", `/api/bots/${anas.id}/skills`, bia)).status).toBe(404);

    expect((await apply(ana, { skills: ["tidy"], botIds: [anas.id] })).body).toMatchObject({ skills: { added: [], present: ["tidy"] } });
    expect((await apply(ana, { skills: ["tidy"], botIds: [anas.id] }, zip("Stack them."))).body)
      .toMatchObject({ skills: { added: [], skipped: [{ name: "tidy", reason: "conflict" }] } });
  });

  it("never brings in a skill that holds a credential, even when asked by name", async () => {
    const done = await apply(ana, { skills: ["leaky"], botIds: [anas.id] });
    expect(done.body).toMatchObject({ skills: { added: [] } });
    expect((await skillsOf(ana, anas)).map(([name]) => name)).not.toContain("leaky");
  });

  it("adds MCP servers only with connectors.manage, off and with no value; a command also asks for bots.trust", async () => {
    const member = await apply(ana, { tools: ["web"] });
    expect([member.status, member.body.permission]).toEqual([403, "connectors.manage"]);
    const untrusted = await apply(admin, { tools: ["mail"] });
    expect([untrusted.status, untrusted.body.permission]).toEqual([403, "bots.trust"]);
    expect(JSON.stringify(await servers())).not.toContain("web.example.test");

    const done = await apply(admin, { tools: ["web"] });
    expect(done.body, JSON.stringify(done.body)).toMatchObject({ tools: { added: ["web"], skipped: [] } });
    const listed = JSON.stringify(await servers());
    expect(listed).toContain("web.example.test");
    expect(listed).not.toContain(KEY);
    expect(server.output()).not.toContain(KEY);
  });
});
