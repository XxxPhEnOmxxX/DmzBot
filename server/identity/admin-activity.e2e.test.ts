// The admin activity log on a server: read by who holds audit.view and nobody else, and what it records names who did it
// and never carries a secret.
import { request } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const SECRET = "sk-ant-api03-activity-fixture-secret-0123456789abcdef";
const MCP_SECRET = "mcp-activity-fixture-secret-value";
const ARG_SECRET = "acme_live_9f8e7d6c5b4a3f2e1d0c";
let server: IdentityServer;
let owner: string, member: string, manager: string, auditor: string;

const read = (who: string, path: string) => server.answer("GET", path, who);
const entries = async () => (await read(auditor, "/api/admin-activity?what=all")).body.entries as { type: string; who?: string; action?: string; after?: unknown }[];
const PATHS = ["/api/admin-activity", "/api/admin-activity.csv", "/api/decisions", "/api/decisions.csv"];
/** The CSV is not JSON, so it is read as text, sent as `answer` sends it. */
const baseUrl = () => /dmzbot server on (http:\/\/127\.0\.0\.1:\d+)/u.exec(server.output())![1]!;
const csv = (query = "?what=all") => new Promise<string>((resolve, reject) => {
  const req = request(new URL(`/api/admin-activity.csv${query}`, baseUrl()), { headers: {
    host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", cookie: auditor,
  } }, (res) => {
    let text = "";
    res.on("data", (chunk) => (text += chunk));
    res.on("end", () => (res.statusCode === 200 ? resolve(text) : reject(new Error(`${res.statusCode} ${text}`))));
  });
  req.on("error", reject);
  req.end();
});

/** A request whose body is held back until `release()`: the server has started on it (and taken its "before") while other
 * requests run. */
function slowRequest(method: string, path: string, cookie: string, body: unknown) {
  const text = Buffer.from(JSON.stringify(body));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const response = new Promise<number>((resolve, reject) => {
    const req = request(new URL(path, baseUrl()), { method, headers: {
      host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", origin: "https://dmz.example.test", "sec-fetch-site": "same-origin",
      cookie, "content-type": "application/json", "content-length": String(text.length),
    } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); });
    req.on("error", reject);
    req.write(text.subarray(0, 2));
    void gate.then(() => req.end(text.subarray(2)));
  });
  return { release, response };
}
type Row = { type: string; who?: string; what?: string; action?: string; target?: { kind?: string; id?: string; name?: string }; changed?: string[]; before?: Record<string, unknown>; after?: Record<string, unknown> };
/** What `reader` is shown: a row about a bot is read only by who may see that bot, so the owner reads the bots still there. */
const rowsOf = async (query: string, reader = auditor) => ((await read(reader, `/api/admin-activity${query}`)).body.entries ?? []) as Row[];

beforeAll(async () => {
  server = await startIdentityServer();
  owner = server.ownerCookie();
  member = server.cookieFor([]);
  manager = server.cookieFor(["bots.manage", "server.manage"]);
  auditor = server.cookieFor(["audit.view"]);
}, 120_000);
afterAll(async () => { await server?.stop(); });

describe("the admin activity log", () => {
  it("is read with audit.view alone, in every form", async () => {
    for (const path of PATHS) {
      for (const who of [member, manager]) expect([path, (await read(who, path)).status]).toEqual([path, 403]);
      for (const who of [auditor, owner]) expect([path, (await read(who, path)).status]).toEqual([path, 200]);
    }
  });

  it("records settings and MCP servers with who changed them, never a secret", async () => {
    expect((await server.answer("PUT", "/api/config", owner, {}, { anthropic: { key: SECRET } })).status).toBe(200);
    const mcp = await server.answer("POST", "/api/mcp/servers", owner, {}, { name: "fixture", command: process.execPath, args: ["--version", "--api-key", ARG_SECRET], env: { FIXTURE_TOKEN: MCP_SECRET } });
    expect(mcp.status, JSON.stringify(mcp.body)).toBe(201);
    await expect.poll(async () => (await entries()).map((entry) => entry.action), { timeout: 10_000 }).toEqual(expect.arrayContaining(["engine.update", "mcp.update"]));
    const rows = (await entries()).filter((entry) => entry.action === "engine.update" || entry.action === "mcp.update");
    // Who is the label of the session that made the change.
    for (const row of rows) expect(row.who).toBe("Owner");
    const exported = await csv();
    expect(exported).toContain("mcp.update");
    const written = JSON.stringify(rows);
    expect(written).toContain("--api-key");
    expect(written).toContain("FIXTURE_TOKEN");
    for (const secret of [SECRET, MCP_SECRET, ARG_SECRET]) {
      expect(written).not.toContain(secret);
      expect(exported).not.toContain(secret);
    }
  }, 60_000);
});

describe("the admin activity log, beyond settings and MCP", () => {
  const bot = async (name: string) => {
    const made = await server.answer("POST", "/api/bots", owner, {}, { name });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    return made.body.bot as { id: string };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  it("records budgets and other settings, a bot, its audience, a webhook and a department, each with who made it", async () => {
    expect((await server.answer("PUT", "/api/config", owner, {}, { budgets: { monthlyUsd: 75 } })).status).toBe(200);
    expect((await server.answer("PUT", "/api/config", owner, {}, { decisions: { retentionDays: 400 } })).status).toBe(200);
    const made = await bot("Audit Owl");
    const ana = server.cookieFor([]);
    const { email } = (await server.answer("GET", "/api/identity/me", ana)).body.person as { email: string };
    const anaKey = ((await server.answer("GET", "/api/team/people", owner)).body.people as { key: string; email: string }[]).find((one) => one.email === email)!.key;
    expect((await server.answer("PUT", `/api/bots/${made.id}/access`, owner, {}, { everyone: "none", people: { [anaKey]: "chat" } })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/bots/${made.id}`, owner, {}, { parkDirectMessages: true })).status).toBe(200);
    const hook = await server.answer("POST", "/api/webhooks", owner, {}, { name: "Audit feed", botId: made.id, prompt: "Read it.", enabled: false });
    expect(hook.status, JSON.stringify(hook.body)).toBe(201);
    expect((await server.answer("DELETE", `/api/webhooks/${(hook.body.webhook as { id: string }).id}`, owner)).status).toBe(200);
    expect((await server.answer("DELETE", `/api/bots/${made.id}`, owner)).status).toBe(200);
    await settle();

    const rows = (await rowsOf("?what=all")).filter((row) => row.type === "admin");
    const actions = rows.map((row) => row.action);
    for (const action of ["bot.create", "access.update", "bot.update", "webhook.create", "webhook.delete", "bot.delete"]) expect(actions, action).toContain(action);
    expect(actions.filter((action) => action === "bot.update")).toHaveLength(1);
    expect(rows.find((row) => row.action === "access.update")).toMatchObject({ who: "Owner", target: { kind: "bot", id: made.id, name: "Audit Owl" } });
    expect(rows.find((row) => row.action === "bot.delete")).toMatchObject({ who: "Owner", target: { id: made.id } });
    expect((await rowsOf("?what=budget"))[0]).toMatchObject({ who: "Owner", changed: ["budgets.monthlyUsd"], after: { "budgets.monthlyUsd": 75 } });
    expect((await rowsOf("?what=config"))[0]).toMatchObject({ who: "Owner", changed: ["decisions.retentionDays"], after: { "decisions.retentionDays": 400 } });
  }, 60_000);

  it("filters by who, what and when, lists the newest first and exports the same rows without a secret", async () => {
    const all = await rowsOf("?what=all");
    expect(all.length).toBeGreaterThan(3);
    const times = ((await read(auditor, "/api/admin-activity?what=all")).body.entries as { at: string }[]).map((entry) => entry.at);
    expect([...times].sort().reverse()).toEqual(times);
    expect((await rowsOf("?what=bot")).every((row) => row.action?.startsWith("bot."))).toBe(true);
    expect((await rowsOf("?who=owner")).length).toBeGreaterThan(0);
    expect(await rowsOf("?who=nobody-by-that-name")).toEqual([]);
    expect(await rowsOf("?from=2020-01-01&to=2020-01-31")).toEqual([]);
    for (const bad of ["what=everything", "from=2026-02-31"]) expect([bad, (await read(auditor, `/api/admin-activity?${bad}`)).status]).toEqual([bad, 400]);
    const exported = await csv("?what=all");
    expect(exported.split("\n")[0]).toBe("time,type,who,what,action,target,changed,before,after,bot,tool,summary,thread");
    expect(exported).toContain("access.update");
    expect(exported).not.toContain("activity-fixture-secret");
    expect(exported).not.toContain(ARG_SECRET);
    expect((await csv("?what=bot")).split("\n").slice(1).filter(Boolean).every((line) => line.includes("bot."))).toBe(true);
  }, 60_000);

  it("puts each concurrent change down to the one who made it", async () => {
    const made = await bot("Race Finch");
    // The manager's request is slow: its body arrives only after the owner has made, and finished, a change of their own.
    const slowBot = slowRequest("PATCH", `/api/bots/${made.id}`, manager, { parkDirectMessages: true });
    await settle();
    expect((await server.answer("PATCH", `/api/bots/${made.id}`, owner, {}, { composio: false })).status).toBe(200);
    slowBot.release();
    expect(await slowBot.response).toBe(200);
    const slowConfig = slowRequest("PUT", "/api/config", owner, { budgets: { monthlyUsd: 120 } });
    await settle();
    expect((await server.answer("PUT", "/api/config", manager, {}, { decisions: { retentionDays: 365 } })).status).toBe(200);
    slowConfig.release();
    expect(await slowConfig.response).toBe(200);
    await settle();

    const rows = (await rowsOf("?what=all", owner)).filter((row) => row.type === "admin");
    const botRows = rows.filter((row) => row.action === "bot.update" && row.target?.id === made.id);
    expect(botRows.map((row) => [row.who === "Owner", row.changed])).toEqual(expect.arrayContaining([[true, ["composio"]], [false, ["parkDirectMessages"]]]));
    expect(botRows).toHaveLength(2);
    const configRows = rows.filter((row) => /budgets\.monthlyUsd|decisions\.retentionDays/.test(String(row.changed)) && JSON.stringify(row.after).match(/120|365/));
    expect(configRows.map((row) => [row.who === "Owner", row.changed])).toEqual(expect.arrayContaining([[true, ["budgets.monthlyUsd"]], [false, ["decisions.retentionDays"]]]));
  }, 60_000);

  it("records a person changed and their sessions ended in the identity audit, with who did it and no token", async () => {
    // On a server people are not in the settings file: who changes them is the identity audit's to say (ADR 0005).
    const other = server.cookieFor([]);
    const { email } = (await server.answer("GET", "/api/identity/me", other)).body.person as { email: string };
    const everyone = (await server.answer("GET", "/api/identity/people", owner)).body.people as { id: string; email: string }[];
    const person = everyone.find((one) => one.email === email)!, boss = everyone.find((one) => one.email === "owner@example.test")!;
    const ended = await server.answer("POST", `/api/identity/people/${person.id}/sign-out`, owner);
    expect(ended.status, JSON.stringify(ended.body)).toBe(200);
    expect((await server.answer("PATCH", `/api/identity/people/${person.id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    const audit = await server.answer("GET", "/api/identity/audit?limit=100", owner);
    expect(audit.status, JSON.stringify(audit.body)).toBe(200);
    const events = audit.body.events as { event: string; target: string | null; actor: string; details: unknown }[];
    expect(events.find((line) => line.event === "sessions.ended" && line.target === person.id)?.actor).toBe(boss.id);
    expect(events.find((line) => line.event === "person.changed" && line.target === person.id)).toMatchObject({ actor: boss.id, details: { state: "disabled" } });
    expect(JSON.stringify(events)).not.toContain(other.split("=")[1]!);
    expect(JSON.stringify(events)).not.toContain(email);
  }, 30_000);

  it("shows a reader no row about a bot they may not see", async () => {
    const hidden = await bot("Sealed Heron");
    expect((await server.answer("PATCH", `/api/bots/${hidden.id}`, owner, {}, { parkDirectMessages: true })).status).toBe(200);
    await settle();
    expect((await rowsOf("?what=all", owner)).filter((row) => row.target?.id === hidden.id).map((row) => row.action)).toEqual(expect.arrayContaining(["bot.create", "bot.update"]));
    expect((await rowsOf("?what=all")).filter((row) => row.target?.id === hidden.id)).toEqual([]);
  }, 30_000);

  it("records from the first change, whoever signs in: a server is always shared", async () => {
    // index.ts adminActivityRecording(): a server's workspace is shared by being a server, so no condition has to be met.
    expect((await read(auditor, "/api/admin-activity")).body.recording).toBe(true);
    expect((await rowsOf("?what=all")).length).toBeGreaterThan(0);
  });

  it("keeps no secret in what it wrote to disk, and the files to its owner", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const found: string[] = [];
    await server.restart((dataDir) => {
      const dir = join(dataDir, "admin-activity");
      for (const name of readdirSync(dir)) {
        const text = readFileSync(join(dir, name), "utf8");
        for (const secret of [SECRET, MCP_SECRET, ARG_SECRET]) if (text.includes(secret)) found.push(`${name} holds a secret`);
        if (process.platform !== "win32" && (statSync(join(dir, name)).mode & 0o777) !== 0o600) found.push(`${name} is not 0600`);
      }
      found.push(...(readdirSync(dir).length ? [] : ["nothing was written"]));
    });
    expect(found).toEqual([]);
  }, 120_000);
});

describe("the admin activity log, the Vault and a bot's own setup", () => {
  const VALUE = "sk_vault-fixture-value-one-31415926";
  const NEW_VALUE = "sk_vault-fixture-value-two-27182818";
  const PASSWORD = "login-fixture-password-16180339";
  const NOTE = "memory-fixture-text-14142135";
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  it("records a secret, a login and another person's bot setup, never a value", async () => {
    const admin = server.cookieFor(["server.manage", "connectors.manage", "bots.manage", "bots.create"]);
    const made = await server.answer("POST", "/api/bots", owner, {}, { name: "Setup Wren" });
    const botId = (made.body.bot as { id: string }).id;
    const ok = async (method: string, path: string, body?: unknown, status = 200) => {
      const answered = await server.answer(method, path, admin, {}, body);
      expect([method, path, answered.status], JSON.stringify(answered.body)).toEqual([method, path, status]);
      return answered.body;
    };
    const secretId = ((await ok("POST", "/api/vault/secrets", { name: "Stripe key", value: VALUE }, 201)).secret as { id: string }).id;
    await ok("PATCH", `/api/vault/secrets/${secretId}`, { value: NEW_VALUE });
    await ok("DELETE", `/api/vault/secrets/${secretId}`);
    const loginId = ((await ok("POST", "/api/logins", { site: "example.com", username: "alice", password: PASSWORD }, 201)).login as { id: string }).id;
    await ok("PATCH", `/api/logins/${loginId}`, { password: `${PASSWORD}-new` });
    await ok("DELETE", `/api/logins/${loginId}`);
    await ok("PUT", `/api/bots/${botId}/memory/file`, { path: "memory/notes.md", text: NOTE });
    await ok("DELETE", `/api/bots/${botId}/memory/file?path=memory/notes.md`);
    const skill = `---\nname: audit-skill\ndescription: fixture\n---\n${NOTE}\n`;
    await ok("POST", `/api/bots/${botId}/skill-template`, { name: "audit-skill", description: "fixture", text: skill, source: "fixture", enabled: false }, 201);
    await ok("PATCH", `/api/bots/${botId}/skills/audit-skill`, { enabled: true });
    await ok("DELETE", `/api/bots/${botId}/skills/audit-skill`);
    await settle();

    const rows = (await rowsOf("?what=all", owner)).filter((row) => row.type === "admin");
    const of = (id: string) => rows.filter((row) => row.target?.id === id).map((row) => row.action).reverse();
    expect(of(secretId)).toEqual(["secret.create", "secret.update", "secret.delete"]);
    expect(of(loginId)).toEqual(["login.create", "login.update", "login.delete"]);
    expect(of(botId).filter((action) => action !== "bot.create")).toEqual(["memory.update", "memory.delete", "skill.create", "skill.update", "skill.delete"]);
    expect(rows.find((row) => row.action === "secret.delete")).toMatchObject({ target: { kind: "secret", name: "Stripe key" } });
    expect(rows.find((row) => row.action === "login.delete")).toMatchObject({ target: { kind: "login", name: "example.com" } });
    expect(rows.find((row) => row.action === "secret.update")).toMatchObject({ changed: ["value"] });
    expect(rows.find((row) => row.action === "memory.update")).toMatchObject({ target: { kind: "bot", id: botId, name: "Setup Wren" }, changed: ["memory/notes.md"] });
    const written = `${JSON.stringify(rows)}\n${await csv()}`;
    // Not the value, nor any recognisable piece of it.
    for (const piece of ["vault-fixture-value", "31415926", "27182818", "login-fixture-password", "16180339", "memory-fixture-text", "14142135"]) {
      expect(written, piece).not.toContain(piece);
    }
  }, 60_000);
});
