// Personal connections in use on the real server (2026-12-17-21): a bot box that passed (faked, the test build's hook), a
// loopback Composio project, Ana with her own Gmail and Bia with none. The bridge asked here is the one Ana's engine got.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { appLimits } from "../../src/lib/bot-app-access.ts";
import { startFakeComposioProject, type FakeComposioProject } from "../testing/fake-composio-project.ts";
import { grantAppIn } from "../testing/grant-app.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bridge = { command: string; args: string[]; env: Record<string, string> };
type Bot = { id: string; threadId: string; defaultBot?: { person?: string } };
type Row = { id: string; role: string; text?: string; card?: { requestId?: string; title?: string; outboundRequest?: object }; turnSucceeded?: boolean; connector?: { slug: string }; emailDraft?: { to: string[]; cc: string[]; bcc: string[]; subject: string; body: string; draftId: string; status?: string } };

/** One tool call through a mounted connected-apps bridge, started as the engine would start it. */
async function call(bridge: Bridge, name: string, args: Record<string, unknown>) {
  const child = spawn(bridge.command, ["--experimental-strip-types", "--no-warnings", ...bridge.args], { env: { ...process.env, ...bridge.env }, stdio: "pipe" });
  const frames: Array<{ id?: number; result?: { isError?: boolean; content?: unknown }; error?: unknown }> = [];
  createInterface({ input: child.stdout }).on("line", (line) => frames.push(JSON.parse(line)));
  const rpc = async (id: number, method: string, params: unknown) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    await expect.poll(() => frames.some((frame) => frame.id === id), { timeout: 20_000 }).toBe(true);
    return frames.find((frame) => frame.id === id)!;
  };
  try {
    await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    return JSON.stringify(await rpc(2, "tools/call", { name, arguments: args }));
  } finally { child.kill(); }
}

describe("a person's own Gmail on a server", () => {
  let server: IdentityServer;
  let fake: FakeComposioProject;
  let ana: string, bia: string, anasBot: Bot, anasUser: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-own-gmail-"));
  const gate = join(dir, "finish");
  const drafts = new Map<string, Record<string, unknown>>();
  const sent: string[] = [];

  const rows = async () => (await server.answer("GET", `/api/threads/${anasBot.threadId}/messages?limit=100`, ana)).body.messages as Row[];
  const dmzBot = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).find((bot) => bot.defaultBot)!;
  /** Sends `text` and returns the engine's mounted servers, with the turn still running until `finish`. */
  const turn = async (cookie: string, bot: Bot, text: string) => {
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { threadId: bot.threadId, text, sendId: `send-${text.replaceAll(" ", "-")}-0001` })).status).toBeLessThan(300);
    let mounted: Record<string, Bridge> | undefined;
    await expect.poll(() => {
      if (!existsSync(server.dumpPath)) return false;
      try { mounted = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig?: { mcpServers?: Record<string, Bridge> } }).mcpConfig?.mcpServers; } catch { return false; }
      return Boolean(mounted);
    }, { timeout: 30_000 }).toBe(true);
    // This turn's own answer, not one an earlier turn left: the next turn takes the gate away, and would hold this one for good.
    const finish = async () => {
      writeFileSync(gate, "");
      await expect.poll(async () => {
        const all = (await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, cookie)).body.messages as Row[];
        const asked = all.findLastIndex((row) => row.role === "user" && row.text === text);
        return asked >= 0 && all.slice(asked + 1).some((row) => row.role === "bot" && row.turnSucceeded === true);
      }, { timeout: 30_000, message: `the answer to "${text}"` }).toBe(true);
    };
    return { mounted: mounted!, finish };
  };

  beforeAll(async () => {
    fake = await startFakeComposioProject("ak_fake_project");
    let serial = 0;
    fake.respond = (user, slug, args) => {
      if (slug === "GMAIL_CREATE_EMAIL_DRAFT") {
        const id = `draft-${++serial}`;
        drafts.set(id, { to: args.recipient_email, subject: args.subject, messageText: args.body, payload: { headers: [{ name: "To", value: args.recipient_email }, { name: "Subject", value: args.subject }] } });
        return { successful: true, data: { id, message: { id: `msg-${id}`, threadId: "gmail-thread" } } };
      }
      if (slug === "GMAIL_GET_DRAFT") return { successful: true, data: { id: args.draft_id, message: drafts.get(String(args.draft_id)) } };
      if (slug === "GMAIL_SEND_DRAFT") { sent.push(user); return { successful: true, data: { id: "sent-1", threadId: "gmail-thread" } }; }
      return { successful: true, data: { as: user, mail: "ANSWER_MARKER" } };
    };
    server = await startIdentityServer({
      DMZ_TEST_BOT_BOX_KEY: "TestOnly_own-gmail_0123456789abcdefABCDEF", DMZ_TEST_PERSONAL_BOX: "1",
      DMZ_COMPOSIO_API: fake.api, DMZ_COMPOSIO_TOOLKITS_API: fake.api,
      FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
    });
    expect((await server.answer("PATCH", "/api/config", server.ownerCookie(), {}, { composio: { apiKey: "ak_fake_project" } })).status).toBe(200);
    ana = server.cookieFor(["bots.manage", "connections.own", "routines.create"]);
    bia = server.cookieFor(["bots.manage", "connections.own"]);
    anasBot = await dmzBot(ana);
    expect((await server.answer("POST", "/api/team/my-connections/apps/gmail/connect", ana, {}, {})).status).toBe(200);
    anasUser = fake.links.at(-1)!.user;
    fake.connect(anasUser, "gmail");
    // The company has a Gmail too, which nothing of Ana's or Bia's may reach, and a Slack everyone shares.
    for (const user of new Set(fake.sessions.values())) if (user !== anasUser) for (const app of ["gmail", "slack"]) fake.connect(user, app);
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); await fake?.close(); rmSync(dir, { recursive: true, force: true }); });

  it("runs the app's tools and the draft card on her account, for her alone", async () => {
    const { mounted, finish } = await turn(ana, anasBot, "Draft the launch mail");
    expect(mounted.own_apps, "her own apps are mounted").toBeDefined();
    await call(mounted.own_apps!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} }] });
    // Her mail was read, so saving the draft is a change that waits for her yes (ADR 0022): a card, then the call goes on.
    const drafting = call(mounted.own_apps!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_CREATE_EMAIL_DRAFT", arguments: { recipient_email: "cy@example.test", subject: "Launch", body: "Ready." } }] });
    const held = async () => (await rows()).find((row) => row.card?.outboundRequest)?.card;
    await expect.poll(held, { timeout: 30_000 }).toMatchObject({ title: "Make this change?", outboundRequest: { change: true } });
    expect(drafts.size, "nothing is saved while the card waits").toBe(0);
    expect((await server.answer("POST", `/api/bots/${anasBot.id}/respond`, ana, {}, { threadId: anasBot.threadId, requestId: (await held())!.requestId, behavior: "allow" })).status).toBe(200);
    await drafting;
    // Her Gmail is never reached through the company's bridge.
    const before = fake.toolCalls.length;
    expect(await call(mounted.composio!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} }] })).toContain("Nothing was run");
    expect(fake.toolCalls).toHaveLength(before);
    await finish();

    const card = (await rows()).findLast((row) => row.emailDraft)!;
    const { to, cc, bcc, subject, body, draftId } = card.emailDraft!;
    const press = { threadId: anasBot.threadId, messageId: card.id, action: "send", draftId, base: { to, cc, bcc, subject, body } };
    const calls = fake.toolCalls.length;
    expect(await server.answer("POST", "/api/email-draft", bia, {}, press)).toMatchObject({ status: 404, body: { error: "no such conversation" } });
    expect(fake.toolCalls, "Bia's press reached no account").toHaveLength(calls);
    expect((await server.answer("POST", "/api/email-draft", ana, {}, press)).status).toBe(200);
    expect(sent).toEqual([anasUser]);
    expect(new Set(fake.toolCalls.map((done) => done.user))).toEqual(new Set([anasUser]));
  }, 120_000);

  it("is still hers after another app of the bot is limited from the screen", async () => {
    const { apps, personApps = [] } = (await server.answer("GET", `/api/bots/${anasBot.id}/resources`, ana)).body as { apps: { slug: string }[]; personApps?: string[] };
    const connectorScopes = appLimits({}, [...apps.map(({ slug }) => slug), ...personApps], "slack", { level: "read" });
    expect((await server.answer("PATCH", `/api/bots/${anasBot.id}`, ana, {}, { connectorScopes })).status).toBe(200);
    const { mounted, finish } = await turn(ana, anasBot, "Read my mail again");
    expect(await call(mounted.own_apps!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} }] })).toContain("ANSWER_MARKER");
    await finish();
  }, 120_000);

  it("holds her account to the bot's scopes, and asks for an app she hasn't connected without a card on the company's account", async () => {
    expect((await server.answer("PATCH", `/api/bots/${anasBot.id}`, ana, {}, { connectorScopes: { apps: { gmail: "read", googlecalendar: "read", slack: "read" } } })).status).toBe(200);
    const { mounted, finish } = await turn(ana, anasBot, "Send it and check my calendar");
    const before = fake.toolCalls.length;
    expect(await call(mounted.own_apps!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: {} }] })).toContain("read-only");
    expect(fake.toolCalls).toHaveLength(before);
    expect(await call(mounted.composio!, "COMPOSIO_MANAGE_CONNECTIONS", { toolkits: ["googlecalendar"] })).toContain("My connections");
    expect((await rows()).filter((row) => row.connector)).toEqual([]);
    // A company app does get a card, which only the conversation's person sees, and only an administrator connects.
    // Connected already, so it is offered only to a bot it was released to.
    server.database((db) => grantAppIn(db, anasBot.id, "slack"));
    await call(mounted.composio!, "COMPOSIO_MANAGE_CONNECTIONS", { toolkits: ["slack"] });
    const card = (await rows()).find((row) => row.connector?.slug === "slack")!;
    const press = `/api/bots/${anasBot.id}/connector-cards/${card.id}/authorize`;
    expect((await server.answer("POST", press, bia, {}, { threadId: anasBot.threadId })).status).toBe(404);
    expect((await server.answer("POST", press, ana, {}, { threadId: anasBot.threadId })).status).toBe(403);
    await finish();
  }, 120_000);

  it("mounts nothing of Ana's for Bia", async () => {
    const bot = await dmzBot(bia);
    const { mounted, finish } = await turn(bia, bot, "Read my mail");
    expect(mounted.own_apps).toBeUndefined();
    const before = fake.toolCalls.length;
    expect(await call(mounted.composio!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: {} }] })).toContain("Nothing was run");
    expect(fake.toolCalls).toHaveLength(before);
    await finish();
  }, 120_000);

  /** Makes a routine and runs it now; `done` waits for its run to end and says what it left. */
  const routine = async (cookie: string, bot: Bot, name: string, extra: Record<string, unknown> = {}) => {
    const made = await server.answer("POST", "/api/routines", cookie, {}, { name, prompt: "Anything new in my mail?", botId: bot.id, enabled: true,
      access: "read-and-draft", schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, ...extra });
    expect(made.status).toBe(201);
    const id = (made.body.routine as { id: string }).id;
    expect((await server.answer("POST", `/api/routines/${id}/run`, cookie)).status).toBe(201);
    return { done: async () => {
      let run: { status: string; output?: string } | undefined;
      await expect.poll(async () => {
        run = ((await server.answer("GET", "/api/routines", cookie)).body.runs as Array<{ routineId: string; status: string; output?: string }>).find((one) => one.routineId === id);
        return ["completed", "failed"].includes(run?.status ?? "");
      }, { timeout: 40_000 }).toBe(true);
      return run!;
    } };
  };
  const checks = { checks: ["mail", "calendar"] };

  it("lets her own routine use her account, and no other automation anyone's", async () => {
    const reached = () => fake.toolCalls.filter((done) => done.user === anasUser).length;
    // Its own checks read her Gmail, and only hers.
    const start = fake.toolCalls.length;
    await (await routine(ana, anasBot, "Ana's watch", checks)).done();
    expect(fake.toolCalls.length, "its checks did read").toBeGreaterThan(start);
    expect(new Set(fake.toolCalls.slice(start).map((done) => done.user))).toEqual(new Set([anasUser]));

    // Its turn, with no checks, mounts her own apps.
    rmSync(gate, { force: true });
    rmSync(server.dumpPath, { force: true });
    const asked = await routine(ana, anasBot, "Ana's question");
    let mounted: Record<string, Bridge> | undefined;
    await expect.poll(() => {
      try { mounted = (JSON.parse(readFileSync(server.dumpPath, "utf8")) as { mcpConfig?: { mcpServers?: Record<string, Bridge> } }).mcpConfig?.mcpServers; } catch { return false; }
      return Boolean(mounted);
    }, { timeout: 40_000 }).toBe(true);
    expect(mounted!.own_apps).toBeDefined();
    writeFileSync(gate, "");
    await asked.done();

    // A routine of someone who connected nothing, with the company's Gmail active: it reads no one's.
    const hers = reached();
    const owner = server.ownerCookie();
    const shared = (await server.answer("POST", "/api/bots", owner, {}, { name: "Office" })).body.bot as Bot;
    const before = fake.toolCalls.length;
    const office = await (await routine(owner, shared, "Office watch", checks)).done();
    expect(office.output).toContain("your own account");
    expect(fake.toolCalls).toHaveLength(before);
    expect(reached()).toBe(hers);
  }, 180_000);

  it("leaves neither what she asked her mail nor its answer in Audit, activity or connection health", async () => {
    const { mounted, finish } = await turn(ana, anasBot, "Search my mail");
    expect(await call(mounted.own_apps!, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "QUERY_MARKER" } }] })).toContain("ANSWER_MARKER");
    await finish();
    const owner = server.ownerCookie();
    for (const [cookie, path] of [[owner, "/api/identity/audit"], [owner, "/api/decisions"], [owner, `/api/bots/${anasBot.id}/activity`], [owner, "/api/connectors/connected"],
      [bia, "/api/decisions"], [bia, `/api/bots/${anasBot.id}/activity`]] as const) {
      const read = await server.answer("GET", path, cookie);
      // Whoever may not read a screen is refused it; the owner's Audit and activity must answer for the check to mean something.
      expect([200, 403, 404], path).toContain(read.status);
      if (cookie === owner && (path === "/api/identity/audit" || path === "/api/decisions")) expect(read.status, path).toBe(200);
      const answer = JSON.stringify(read.body);
      for (const secret of ["QUERY_MARKER", "ANSWER_MARKER", "cy@example.test"]) expect(answer, `${path} shows ${secret}`).not.toContain(secret);
    }
  }, 120_000);

  it("takes her account away when she is deactivated, with the server running, and leaves the company's", async () => {
    const owner = server.ownerCookie();
    const people = (await server.answer("GET", "/api/identity/people", owner)).body.people as Array<{ id: string; email: string }>;
    const hers = () => fake.accounts.filter((account) => account.user_id === anasUser);
    const others = fake.accounts.length - hers().length;
    expect(hers()).toHaveLength(1);
    expect((await server.answer("PATCH", `/api/identity/people/${people.find((one) => one.email === "person1@example.test")!.id}`, owner, {}, { state: "disabled" })).status).toBe(200);
    await expect.poll(() => hers().length, { timeout: 20_000 }).toBe(0);
    expect(fake.accounts).toHaveLength(others);
  }, 60_000);
});
