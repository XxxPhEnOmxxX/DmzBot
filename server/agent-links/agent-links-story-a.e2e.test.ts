// Story (a) of the links spec (2026-12-13-14), end to end on a real server with a fake engine and a loopback Composio
// project: two people's agents are linked by talking, the asked one reads only what its person released, the answer
// comes back where it was asked, and each side follows it without reading the other's conversation.
// The meeting itself (an event in the calendar) takes a release that writes, which the story does not give.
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

describe("story (a): my agent asks a colleague's agent", () => {
  let server: IdentityServer;
  let fake: FakeComposioProject;
  let ana: string, bruno: string, anas: Bot, brunos: Bot, brunosUser: string;
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-story-a-"));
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
    /** A hand the server took comes back as one more turn of whoever asked. */
    const handing = async (answer: Promise<{ status: number; text: string }>) => { const got = await answer; handed ||= got.status < 300; return got; };
    return {
      link: (args: Record<string, unknown>) => post("/api/internal/agent-links", args),
      hand: (message: string) => handing(post("/api/internal/coordinate-bots", { botIds: [brunos.id], message, consult: true })),
      // The next message waits for that turn, or it would be queued behind it and reach no engine of its own.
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
    ana = server.cookieFor(["bots.create", "connections.own"]);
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

  it("links two people's agents by talking, reads only the released calendar, and answers where it was asked", async () => {
    const anaNew = await fresh(ana, anas);
    const brunoNew = await fresh(bruno, brunos);
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const read = async (cookie: string, threadId: string) => JSON.stringify((await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body);
    type Listed = { id: string; reads: string[]; expiresAt: number | null; lastUsedAt?: number; history?: true; conversation?: { threadId: string } };
    const links = async (cookie: string) => (await server.answer("GET", "/api/agent-links", cookie)).body.links as Listed[];

    // "Link with Bruno's agent to set up meetings": his side is told in his own conversation.
    const inviting = await asks(ana, anaNew, "Link with Bruno to set up meetings");
    expect((await inviting.link({ action: "invite", with: brunoEmail })).status).toBe(200);
    await inviting.finish();

    // "I accept, only the calendar, for a month": who authorised and when is him, on that day.
    const accepting = await asks(bruno, brunoNew, "Accept, only the calendar, for a month");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    const before = Date.now();
    const accepted = await accepting.link({ action: "accept", link: id, use: ["googlecalendar"], days: 30 });
    expect(accepted.status, accepted.text).toBe(200);
    await accepting.finish();
    const [mine] = await links(bruno);
    expect(mine).toMatchObject({ id, reads: ["googlecalendar"] });
    expect(mine!.expiresAt).toBeGreaterThanOrEqual(before + 30 * 86_400_000);
    expect(mine!.expiresAt).toBeLessThanOrEqual(Date.now() + 30 * 86_400_000);

    // "See a time with Bruno on Thursday": his agent reads his calendar, and only that.
    const asking = await asks(ana, anaNew, "See a time with Bruno on Thursday");
    expect((await asking.hand("STORY-REQUEST: which time on Thursday?")).status).toBeLessThan(300);
    const attendant = await turnWith("STORY-REQUEST", (one) => !JSON.stringify(one.prompt).includes("See a time"));
    const apps = attendant.mcpConfig!.mcpServers.own_apps!;
    expect(await run(apps, "GOOGLECALENDAR_EVENTS_LIST")).toContain("CALENDAR_MARKER");
    expect(await run(apps, "GMAIL_FETCH_EMAILS")).toContain("only read what the link releases");
    expect(fake.toolCalls.map((done) => [done.user, ...done.slugs])).toEqual([[brunosUser, "GOOGLECALENDAR_EVENTS_LIST"]]);
    await asking.finish();

    // The answer comes back to the conversation Ana asked in.
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("STORY-REQUEST"));
    await expect.poll(async () => (await server.answer("GET", `/api/agent-links/${id}/requests`, ana)).body.requests, { timeout: 40_000, interval: 200 })
      .toMatchObject([{ state: "answered" }]);

    // Each sees the link, its last use and the request; only Bruno opens the conversation that answered it.
    await expect.poll(async () => (await links(ana))[0]!.lastUsedAt, { timeout: 20_000 }).toEqual(expect.any(Number));
    for (const cookie of [ana, bruno]) {
      expect((await links(cookie))[0]).toMatchObject({ id, history: true, lastUsedAt: expect.any(Number) });
      const followed = await server.answer("GET", `/api/agent-links/${id}/requests`, cookie);
      expect(followed.body.requests).toMatchObject([{ state: "answered", refused: 1 }]);
      expect(JSON.stringify(followed.body)).not.toContain("STORY-REQUEST");
    }
    expect((await links(ana))[0]).not.toHaveProperty("conversation");
    const theirs = (await links(bruno))[0]!.conversation!.threadId;
    expect(await read(bruno, theirs)).toContain("STORY-REQUEST");
    expect((await server.answer("GET", `/api/threads/${theirs}/messages`, ana)).status).toBeGreaterThanOrEqual(400);
    expect(await read(bruno, brunoNew.threadId)).not.toContain("See a time with Bruno");
  }, 240_000);
});
