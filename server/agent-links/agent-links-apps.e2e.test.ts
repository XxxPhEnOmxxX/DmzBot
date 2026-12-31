// A link that releases an app for reading (2026-12-13-14, L6a), on a real server with a loopback Composio project and a
// fake engine that holds its turns open. Bruno releases his calendar to Ana: the turn that answers her mounts only his own
// apps bridge, reads the calendar on his account, writes and reaches nothing else, and is cut the moment he undoes.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startFakeComposioProject, type FakeComposioProject } from "../testing/fake-composio-project.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Bridge = { command: string; args: string[]; env: Record<string, string> };
type Bot = { id: string; threadId: string; defaultBot?: { person?: string }; tasks?: Array<{ busy?: boolean }> };
type Dump = { prompt: unknown; mcpConfig?: { mcpServers: Record<string, Bridge> } };

/** One tool call through a mounted connected-apps bridge, started as the engine would start it. */
async function call(bridge: Bridge, name: string, args: Record<string, unknown>) {
  const child = spawn(bridge.command, ["--experimental-strip-types", "--no-warnings", ...bridge.args], { env: { ...process.env, ...bridge.env }, stdio: "pipe" });
  const frames: Array<{ id?: number }> = [];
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
const run = (bridge: Bridge, ...slugs: string[]) => call(bridge, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: slugs.map((tool_slug) => ({ tool_slug, arguments: {} })) });

describe("a link that releases the calendar for reading", () => {
  let server: IdentityServer;
  let fake: FakeComposioProject;
  let ana: string, bruno: string, anas: Bot, brunos: Bot, brunosUser: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-apps-"));
  const gate = join(dir, "finish");
  const dump = join(dir, "spawn.json");
  const dumps = () => readdirSync(dir).filter((name) => name.startsWith("spawn.json."))
    .sort((a, b) => statSync(join(dir, a)).mtimeMs - statSync(join(dir, b)).mtimeMs).map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as Dump);
  const turnWith = async (text: string, also: (one: Dump) => boolean = () => true) => {
    let found: Dump | undefined;
    await vi.waitFor(() => {
      found = dumps().findLast((one) => JSON.stringify(one.prompt).includes(text) && also(one));
      expect(found, `no engine was given "${text}"`).toBeDefined();
    }, { timeout: 40_000, interval: 100 });
    return found!;
  };
  const botsOf = async (cookie: string) => (await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[];
  const dmzBot = async (cookie: string) => (await botsOf(cookie)).find((bot) => bot.defaultBot)!;
  const fresh = async (cookie: string, bot: Bot) => {
    const made = await server.answer("POST", `/api/bots/${bot.id}/tasks`, cookie, {}, { title: "Links" });
    return { ...bot, threadId: (made.body.task as { threadId: string }).threadId };
  };
  /** A person asks in their own DmzBot chat; the engine holds the turn. */
  async function asks(cookie: string, bot: Bot, text: string) {
    writeFileSync(gate, "");
    await vi.waitFor(async () => {
      expect([...await botsOf(ana), ...await botsOf(bruno)].flatMap((one) => (one.tasks ?? []).filter((task) => task.busy))).toEqual([]);
    }, { timeout: 40_000, interval: 200 });
    rmSync(gate, { force: true });
    for (const name of readdirSync(dir)) if (name.startsWith("spawn.json.")) rmSync(join(dir, name), { force: true });
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { threadId: bot.threadId, text, sendId: `send-${text.replaceAll(/\W/g, "-")}-0001` })).status).toBeLessThan(300);
    const env = (await turnWith(text)).mcpConfig!.mcpServers.agents!.env;
    const post = async (path: string, body: unknown) => {
      const res = await fetch(`${env.DMZ_HARNESS_URL}${path}`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, text: JSON.stringify(await res.json().catch(() => ({}))) };
    };
    let handed = false;
    return {
      link: (args: Record<string, unknown>) => post("/api/internal/agent-links", args),
      hand: (message: string) => { handed = true; return post("/api/internal/coordinate-bots", { botIds: [brunos.id], message, consult: true }); },
      // What was handed comes back as one more turn of whoever asked. The next message waits for it, or it would be
      // queued behind that turn and reach no engine of its own.
      finish: async () => {
        writeFileSync(gate, "");
        if (handed) await turnWith("own account, not verification");
      },
    };
  }

  beforeAll(async () => {
    fake = await startFakeComposioProject("ak_fake_project");
    fake.respond = (user, slug) => ({ successful: true, data: { as: user, slug, events: "CALENDAR_MARKER" } });
    server = await startIdentityServer({
      DMZ_TEST_BOT_BOX_KEY: "TestOnly_link-apps_0123456789abcdefABCDEF", DMZ_TEST_PERSONAL_BOX: "1",
      DMZ_COMPOSIO_API: fake.api, DMZ_COMPOSIO_TOOLKITS_API: fake.api,
      FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284",
    });
    const owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    expect((await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper })).status).toBeLessThan(300);
    expect((await server.answer("PATCH", "/api/config", owner, {}, { composio: { apiKey: "ak_fake_project" } })).status).toBe(200);
    ana = server.cookieFor(["bots.create", "connections.own", "routines.create", "bots.trust"]);
    bruno = server.cookieFor(["bots.create", "connections.own"]);
    // U5 (2026-12-27-88): between two people's own agents nothing is released, so who asks here is a shared bot of Ana's.
    anas = (await server.answer("POST", "/api/bots", ana, {}, withOnly({ name: "Ana's scheduler" }, "teamwork"))).body.bot as Bot;
    brunos = await dmzBot(bruno);
    expect((await server.answer("POST", "/api/team/my-connections/apps/googlecalendar/connect", bruno, {}, {})).status).toBe(200);
    brunosUser = fake.links.at(-1)!.user;
    fake.connect(brunosUser, "googlecalendar");
    fake.connect(brunosUser, "gmail");
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); await fake?.close(); rmSync(dir, { recursive: true, force: true }); });

  it("reads the released calendar on the granting person's account, and nothing else, until it is undone", async () => {
    const anaNew = await fresh(ana, anas);
    const brunoNew = await fresh(bruno, brunos);
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const inviting = await asks(ana, anaNew, "Link with Bruno");
    const invited = await inviting.link({ action: "invite", with: brunoEmail });
    expect(invited.status, invited.text).toBe(200);
    await inviting.finish();

    const accepting = await asks(bruno, brunoNew, "Accept Ana, the calendar only");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    const accepted = await accepting.link({ action: "accept", link: id, use: ["googlecalendar"] });
    expect(accepted.status, accepted.text).toBe(200);
    expect(JSON.stringify((await server.answer("GET", `/api/threads/${brunoNew.threadId}/messages`, bruno)).body)).toContain("can now also READ");
    await accepting.finish();

    const asking = await asks(ana, anaNew, "Ask Bruno's agent when they are free");
    expect((await asking.hand("LINK-REQUEST: when are you free?")).status).toBeLessThan(300);
    const attendant = await turnWith("LINK-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"));
    const mounted = attendant.mcpConfig!.mcpServers;
    expect(Object.keys(mounted).filter((name) => name !== "ogb")).toEqual(["own_apps", "agents"]);
    // Of our tools only attach_file, to send back a file the turn wrote in its own folder.
    expect(mounted.agents!.env!.DMZ_ONLY_TOOLS).toBe("attach_file");

    expect(await run(mounted.own_apps!, "GOOGLECALENDAR_EVENTS_LIST")).toContain("CALENDAR_MARKER");
    expect(fake.toolCalls.map((done) => [done.user, ...done.slugs])).toEqual([[brunosUser, "GOOGLECALENDAR_EVENTS_LIST"]]);
    for (const slugs of [["GOOGLECALENDAR_CREATE_EVENT"], ["GMAIL_FETCH_EMAILS"], ["GOOGLECALENDAR_EVENTS_LIST", "GOOGLECALENDAR_DELETE_EVENT"]]) {
      expect(await run(mounted.own_apps!, ...slugs)).toContain("only read what the link releases");
    }
    expect(await call(mounted.own_apps!, "COMPOSIO_MANAGE_CONNECTIONS", { toolkits: ["gmail"] })).not.toContain("CALENDAR_MARKER");
    expect(fake.toolCalls).toHaveLength(1);
    // Each refused use counts on the link and on the request's history, by its number alone.
    const [row] = ((await server.answer("GET", "/api/agent-links", bruno)).body.links as { id: string; refusals?: { count: number } }[]).filter((one) => one.id === id);
    expect(row!.refusals).toMatchObject({ count: 3 });
    const history = (await server.answer("GET", `/api/agent-links/${id}/requests`, bruno)).body;
    expect(history.requests).toEqual([{ at: expect.any(Number), from: expect.any(String), state: "running", refused: 3 }]);
    expect(JSON.stringify(history)).not.toMatch(/when are you free|GOOGLECALENDAR|GMAIL/);

    // Undone in the middle of the turn: the very next call reaches nothing.
    server.database((db) => db.prepare("UPDATE agent_links SET state = 'ended', ended_at = 1, ended_by = granted_by WHERE id = ?").run(id));
    expect(await run(mounted.own_apps!, "GOOGLECALENDAR_EVENTS_LIST")).not.toContain("CALENDAR_MARKER");
    expect(fake.toolCalls).toHaveLength(1);
    await asking.finish();
  }, 180_000);

  // Writing (L6b, Q896): a draft or a sent message to the addresses the owner listed, with no card.
  it("writes a draft and sends only as released, to the listed address, with no card, until it is undone", async () => {
    const anaNew = await fresh(ana, anas);
    const brunoNew = await fresh(bruno, brunos);
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const inviting = await asks(ana, anaNew, "Link with Bruno again");
    expect((await inviting.link({ action: "invite", with: brunoEmail })).status).toBe(200);
    await inviting.finish();

    const accepting = await asks(bruno, brunoNew, "Accept Ana, mail drafts to Carla");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    const accepted = await accepting.link({ action: "accept", link: id, use: ["gmail", "write", "carla@example.com"] });
    expect(accepted.text).toContain("writes: write");
    const notices = () => server.answer("GET", `/api/threads/${brunoNew.threadId}/messages`, bruno).then((res) => JSON.stringify(res.body));
    expect(await notices()).toContain("create drafts in your Gmail");
    await accepting.finish();

    const asking = await asks(ana, anaNew, "Ask Bruno's agent to write to Carla");
    expect((await asking.hand("WRITE-REQUEST: tell Carla I am late")).status).toBeLessThan(300);
    const bridge = (await turnWith("WRITE-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"))).mcpConfig!.mcpServers.own_apps!;
    const mail = (slug: string, to: string) => call(bridge, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: slug, arguments: { user_id: "me", recipient_email: to, subject: "Late", body: "I am late." } }] });
    const ran = () => fake.toolCalls.flatMap((done) => done.slugs);
    const before = ran().length;

    expect(await mail("GMAIL_CREATE_EMAIL_DRAFT", "carla@example.com")).toContain("CALENDAR_MARKER");
    expect(await mail("GMAIL_CREATE_EMAIL_DRAFT", "evil@example.com")).toContain("addresses its owner listed");
    expect(await mail("GMAIL_SEND_EMAIL", "carla@example.com")).toContain("what the link releases");
    expect(ran().slice(before)).toEqual(["GMAIL_CREATE_EMAIL_DRAFT"]);

    // Widened in the owner's own conversation: the same turn may now send, judged at the call.
    await asking.finish();
    const widening = await asks(bruno, brunoNew, "Let Ana send too");
    expect((await widening.link({ action: "limit", link: id, use: ["gmail", "write", "send-pay"] })).text).toContain("writes: write, send-pay");
    await widening.finish();
    const again = await asks(ana, anaNew, "Ask Bruno's agent to send it");
    expect((await again.hand("SEND-REQUEST: send it to Carla")).status).toBeLessThan(300);
    const sending = (await turnWith("SEND-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"))).mcpConfig!.mcpServers.own_apps!;
    const send = (to: string) => call(sending, "gmail_send_email", { to, subject: "Late", body: "I am late." });
    expect(await send("Carla <carla@example.com>")).toContain("CALENDAR_MARKER");
    expect(await send("evil@example.com")).toContain("addresses its owner listed");
    expect(ran().slice(before)).toEqual(["GMAIL_CREATE_EMAIL_DRAFT", "GMAIL_SEND_EMAIL"]);
    // The owner sees each write in the link's conversation; the installation's record has neither address nor subject.
    const theirs = (await botsOf(bruno)).find((bot) => bot.defaultBot)!.tasks as unknown as Array<{ threadId: string }>;
    const told = (await Promise.all(theirs.map((task) => server.answer("GET", `/api/threads/${task.threadId}/messages`, bruno).then((res) => JSON.stringify(res.body))))).join("");
    expect(told).toContain("send an email to carla@example.com. Subject: Late");
    expect(told).toContain("create a draft to carla@example.com");
    const audit = server.database((db) => db.prepare("SELECT details FROM audit WHERE event = 'agents.link-wrote'").all());
    expect(audit.map((row) => JSON.parse(String(row.details)))).toMatchObject([{ action: "write", recipients: 1 }, { action: "send-pay", recipients: 1 }]);
    expect(JSON.stringify(audit)).not.toMatch(/carla|Late/);

    server.database((db) => db.prepare("UPDATE agent_links SET state = 'ended', ended_at = 1, ended_by = granted_by WHERE id = ?").run(id));
    expect(await send("carla@example.com")).not.toContain("CALENDAR_MARKER");
    expect(ran().slice(before)).toHaveLength(2);
    await again.finish();
  }, 300_000);

  // Story (c) with writing: what an automation asks by a link is also held to that automation's mandate.
  it("lets an automation's request write by the link only the classes its own mandate names", async () => {
    const anaNew = await fresh(ana, anas);
    const brunoNew = await fresh(bruno, brunos);
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const inviting = await asks(ana, anaNew, "Link with Bruno for the runs");
    expect((await inviting.link({ action: "invite", with: brunoEmail })).status).toBe(200);
    await inviting.finish();
    const accepting = await asks(bruno, brunoNew, "Accept Ana, drafts and sending to Carla");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    expect((await accepting.link({ action: "accept", link: id, use: ["gmail", "write", "send-pay", "carla@example.com"] })).status).toBe(200);
    await accepting.finish();

    const made = await server.answer("POST", "/api/routines", ana, {}, { name: "Late notes", prompt: "AUTOMATION-RUN: tell Bruno", botId: anas.id, enabled: true, schedule: { type: "once", at: Date.now() + 86_400_000 } });
    const routine = (made.body.routine as { id: string }).id;
    for (const [classes, ran_] of [[[], []], [["write"], ["GMAIL_CREATE_EMAIL_DRAFT"]]] as const) {
      expect((await server.answer("PUT", `/api/automations/${routine}/mandate`, ana, {}, { classes, native: "refused", outside: "refuse", mayAsk: [{ kind: "bot", id: brunos.id }] })).status).toBe(200);
      writeFileSync(gate, "");
      await vi.waitFor(async () => {
        expect([...await botsOf(ana), ...await botsOf(bruno)].flatMap((one) => (one.tasks ?? []).filter((task) => task.busy))).toEqual([]);
      }, { timeout: 40_000, interval: 200 });
      rmSync(gate, { force: true });
      for (const name of readdirSync(dir)) if (name.startsWith("spawn.json.")) rmSync(join(dir, name), { force: true });
      expect((await server.answer("POST", `/api/routines/${routine}/run`, ana)).status).toBeLessThan(300);
      const env = (await turnWith("AUTOMATION-RUN")).mcpConfig!.mcpServers.agents!.env;
      const marker = `RUN-REQUEST-${classes.length}`;
      const handed = await fetch(`${env.DMZ_HARNESS_URL}/api/internal/coordinate-bots`, { method: "POST", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ botIds: [brunos.id], message: `${marker}: tell Carla I am late`, consult: true }) });
      expect(handed.status, await handed.clone().text()).toBeLessThan(300);
      const bridge = (await turnWith(marker, (one) => !JSON.stringify(one.prompt).includes("AUTOMATION-RUN"))).mcpConfig!.mcpServers.own_apps!;
      const before = fake.toolCalls.flatMap((done) => done.slugs).length;
      for (const slug of ["GMAIL_CREATE_EMAIL_DRAFT", "GMAIL_SEND_EMAIL"]) {
        await call(bridge, "COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: slug, arguments: { user_id: "me", recipient_email: "carla@example.com", subject: "Late", body: "I am late." } }] });
      }
      expect(fake.toolCalls.flatMap((done) => done.slugs).slice(before), String(classes)).toEqual(ran_);
      writeFileSync(gate, "");
    }
    server.database((db) => db.prepare("UPDATE agent_links SET state = 'ended', ended_at = 1, ended_by = granted_by WHERE id = ?").run(id));
  }, 300_000);

  // An event on the calendar (L6b): write creates it; a guest gets an email, so it takes send-pay and a listed address.
  it("creates an event only with write, invites only as sending is released, and never changes or deletes one", async () => {
    const anaNew = await fresh(ana, anas);
    const brunoNew = await fresh(bruno, brunos);
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const inviting = await asks(ana, anaNew, "Link with Bruno for events");
    expect((await inviting.link({ action: "invite", with: brunoEmail })).status).toBe(200);
    await inviting.finish();
    const accepting = await asks(bruno, brunoNew, "Accept Ana, she may book me");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    expect((await accepting.link({ action: "accept", link: id, use: ["googlecalendar", "write"] })).text).toContain("writes: write");
    const notices = async () => JSON.stringify((await server.answer("GET", `/api/threads/${brunoNew.threadId}/messages`, bruno)).body);
    expect(await notices()).toContain("create events on your main calendar, with no guests");
    await accepting.finish();

    const ran = () => fake.toolCalls.flatMap((done) => done.slugs);
    const before = ran().length;
    const asking = await asks(ana, anaNew, "Ask Bruno's agent to book it");
    expect((await asking.hand("BOOK-REQUEST: book Thursday at 10")).status).toBeLessThan(300);
    const bridge = (await turnWith("BOOK-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"))).mcpConfig!.mcpServers.own_apps!;
    const book = (guests?: string) => call(bridge, "googlecalendar_create_event", { title: "Review", start: "2026-12-31T10:00:00", ...(guests ? { guests } : {}) });
    expect(await book()).toContain("CALENDAR_MARKER");
    expect(await book("carla@example.com")).toContain("does not release");
    expect(await run(bridge, "GOOGLECALENDAR_DELETE_EVENT")).toContain("what the link releases");
    expect(ran().slice(before)).toEqual(["GOOGLECALENDAR_CREATE_EVENT"]);
    await asking.finish();

    const widening = await asks(bruno, brunoNew, "Let Ana's bookings invite Carla");
    expect((await widening.link({ action: "limit", link: id, use: ["googlecalendar", "write", "send-pay", "carla@example.com"] })).text).toContain("writes: write, send-pay");
    await widening.finish();
    const again = await asks(ana, anaNew, "Ask Bruno's agent to invite");
    expect((await again.hand("INVITE-REQUEST: book it with Carla")).status).toBeLessThan(300);
    const second = (await turnWith("INVITE-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"))).mcpConfig!.mcpServers.own_apps!;
    const invite = (guests: string) => call(second, "googlecalendar_create_event", { title: "Review", start: "2026-12-31T10:00:00", guests });
    expect(await invite("carla@example.com")).toContain("CALENDAR_MARKER");
    expect(await invite("evil@example.com")).toContain("addresses its owner listed");
    expect(ran().slice(before)).toEqual(["GOOGLECALENDAR_CREATE_EVENT", "GOOGLECALENDAR_CREATE_EVENT"]);

    const theirs = (await botsOf(bruno)).find((bot) => bot.defaultBot)!.tasks as unknown as Array<{ threadId: string }>;
    const told = (await Promise.all(theirs.map((task) => server.answer("GET", `/api/threads/${task.threadId}/messages`, bruno).then((res) => JSON.stringify(res.body))))).join("");
    expect(told).toContain("create an event on your calendar: Review (2026-12-31T10:00:00). Guests who got an invitation: 0");
    expect(told).toContain("Guests who got an invitation: 1");

    server.database((db) => db.prepare("UPDATE agent_links SET state = 'ended', ended_at = 1, ended_by = granted_by WHERE id = ?").run(id));
    expect(await invite("carla@example.com")).not.toContain("CALENDAR_MARKER");
    expect(ran().slice(before)).toHaveLength(2);
    await again.finish();
  }, 300_000);

  // Deleting (class `delete`): only when named, only what goes to a trash, one thing per call.
  it("removes one event or trashes one message only with delete, tells the owner which, and nothing for good", async () => {
    const anaNew = await fresh(ana, anas);
    const brunoNew = await fresh(bruno, brunos);
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const inviting = await asks(ana, anaNew, "Link with Bruno for cleaning");
    expect((await inviting.link({ action: "invite", with: brunoEmail })).status).toBe(200);
    await inviting.finish();
    const accepting = await asks(bruno, brunoNew, "Accept Ana, she may clean up");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    expect((await accepting.link({ action: "accept", link: id, use: ["googlecalendar", "gmail", "delete"] })).text).toContain("writes: delete");
    const notices = JSON.stringify((await server.answer("GET", `/api/threads/${brunoNew.threadId}/messages`, bruno)).body);
    expect(notices).toContain("delete events from your main calendar");
    expect(notices).toContain("move your emails to the trash");
    await accepting.finish();

    const ran = () => fake.toolCalls.flatMap((done) => done.slugs);
    const before = ran().length;
    const asking = await asks(ana, anaNew, "Ask Bruno's agent to clean");
    expect((await asking.hand("CLEAN-REQUEST: drop the old review and that mail")).status).toBeLessThan(300);
    const bridge = (await turnWith("CLEAN-REQUEST", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"))).mcpConfig!.mcpServers.own_apps!;
    expect(await call(bridge, "googlecalendar_delete_event", { event_id: "ev-old" })).toContain("CALENDAR_MARKER");
    expect(await call(bridge, "gmail_trash_email", { message_id: "m-old" })).toContain("CALENDAR_MARKER");
    for (const slug of ["GMAIL_DELETE_MESSAGE", "GOOGLECALENDAR_CLEAR_CALENDAR", "GMAIL_CREATE_EMAIL_DRAFT"]) expect(await run(bridge, slug)).toContain("what the link releases");
    expect(ran().slice(before)).toEqual(["GOOGLECALENDAR_DELETE_EVENT", "GMAIL_MOVE_TO_TRASH"]);

    const theirs = (await botsOf(bruno)).find((bot) => bot.defaultBot)!.tasks as unknown as Array<{ threadId: string }>;
    const told = (await Promise.all(theirs.map((task) => server.answer("GET", `/api/threads/${task.threadId}/messages`, bruno).then((res) => JSON.stringify(res.body))))).join("");
    expect(told).toContain("delete an event from your calendar (id ev-old)");
    expect(told).toContain("move an email to your trash (id m-old)");

    server.database((db) => db.prepare("UPDATE agent_links SET state = 'ended', ended_at = 1, ended_by = granted_by WHERE id = ?").run(id));
    expect(await call(bridge, "gmail_trash_email", { message_id: "m-new" })).not.toContain("CALENDAR_MARKER");
    expect(ran().slice(before)).toHaveLength(2);
    await asking.finish();
  }, 300_000);
});
