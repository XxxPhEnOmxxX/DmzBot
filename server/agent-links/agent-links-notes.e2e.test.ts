// A note between two people's own agents (spec 2026-12-27-88, Q17c), on a real server with a fake engine: delivered by the
// server into the asked person's inbox with no turn, answered to who sent it with "delivered" alone, and gone, to the
// bytes, with the conversation that holds it.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

type Bot = { id: string; threadId: string; defaultBot?: { person?: string }; tasks?: Array<{ busy?: boolean }> };
type Dump = { prompt: unknown; mcpConfig?: { mcpServers: Record<string, { env: Record<string, string> }> } };
const NOTE = "PLANTED-NOTE bring the signed papers";
/** Who sends, by a name that nothing else writes. */
const SENDER = "PLANTED-SENDER";

describe("a note between two people's own agents", () => {
  let server: IdentityServer;
  let ana: string, bruno: string, anas: Bot, brunos: Bot;
  const dir = mkdtempSync(join(tmpdir(), "dmz-link-note-"));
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
      thread: env.DMZ_THREAD_ID,
      demands: (args: Record<string, unknown>) => post("/api/internal/demands", args),
      link: (args: Record<string, unknown>) => post("/api/internal/agent-links", args),
      hand: (message: string, more: Record<string, unknown> = {}) => handing(post("/api/internal/coordinate-bots", { botIds: [brunos.id], message, reply: "none", ...more })),
      // The next message waits for that turn, or it would be queued behind it and reach no engine of its own.
      finish: async () => {
        writeFileSync(gate, "");
        handed = false;
      },
    };
  }

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284" }, { features: { singleLine: true } });
    const owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    expect((await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper })).status).toBeLessThan(300);
    ana = server.cookieFor(["bots.create"]);
    bruno = server.cookieFor(["bots.create"]);
    server.database((db) => db.prepare("UPDATE people SET name = ? WHERE email = ?").run(SENDER, "person1@example.test"));
    anas = await dmzBot(ana);
    brunos = await dmzBot(bruno);
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

  const inbox = async (cookie: string) => (await server.answer("GET", "/api/inbox", cookie)).body as { threadId: string; botId: string; rows: Array<{ text: string; kind: string }> };
  /** Every file of the data folder that holds these bytes. */
  const holding = (folder: string, needle: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return holding(path, needle);
    return entry.isFile() && readFileSync(path).includes(needle) ? [path] : [];
  });

  it("is delivered with no turn, and leaves no byte once the conversation that holds it is deleted", async () => {
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people ORDER BY created_at DESC, rowid DESC LIMIT 1").get()!.email));
    const inviting = await asks(ana, await fresh(ana, anas), "Link with Bruno to tell them things");
    expect((await inviting.link({ action: "invite", with: brunoEmail, can: ["notify"] })).status).toBe(200);
    await inviting.finish();
    const accepting = await asks(bruno, await fresh(bruno, brunos), "Accept it");
    const id = /([\w-]{36}): /.exec((await accepting.link({ action: "list" })).text)![1]!;
    expect((await accepting.link({ action: "accept", link: id })).status).toBe(200);
    await accepting.finish();

    const telling = await asks(ana, await fresh(ana, anas), "Tell Bruno something");
    const sent = await telling.hand(NOTE);
    expect(sent.status, sent.text).toBe(200);
    expect(sent.text).toContain('"detail":"delivered"');
    await telling.finish();

    const got = await inbox(bruno);
    expect(got.rows.filter((row) => row.text.includes(NOTE))).toMatchObject([{ kind: "ask", text: `${SENDER}: ${NOTE}` }]);
    expect(dumps().filter((one) => JSON.stringify(one.prompt).includes(NOTE)), "no engine was given the note").toEqual([]);
    expect(JSON.stringify((await server.answer("GET", "/api/studio", bruno)).body)).not.toContain(NOTE);
    expect(server.database((db) => JSON.stringify(db.prepare("SELECT * FROM org_changes").all()))).not.toContain("PLANTED-NOTE");

    await fresh(bruno, { ...brunos, id: got.botId });
    /** The forms that say who sent the note; the name alone is also that person's own, in their own records. */
    const sender = [`Note from ${SENDER}`, `"from":{"name":"${SENDER}"}`, `"kind":"link","name":"${SENDER}"`];
    const naming = () => sender.flatMap((form) => holding(dirname(server.dumpPath), form).map((file) => `${form} in ${file}`));
    expect(holding(dirname(server.dumpPath), "PLANTED-NOTE").length).toBeGreaterThan(0);
    expect(naming().length).toBeGreaterThan(0);
    const gone = await server.answer("DELETE", `/api/bots/${got.botId}/tasks/${got.threadId}`, bruno);
    expect(gone.status, JSON.stringify(gone.body)).toBeLessThan(300);
    // The search index is rewritten shortly after a deletion (2026-12-28-05).
    await expect.poll(() => holding(dirname(server.dumpPath), "PLANTED-NOTE"), { timeout: 40_000, interval: 500 }).toEqual([]);
    expect((await inbox(bruno)).rows).toEqual([]);
    await expect.poll(naming, { timeout: 40_000, interval: 500 }).toEqual([]);
  }, 240_000);

  type Line = { text?: string; card?: { requestId: string; answered?: string; dismissed?: boolean } };
  const lines = async (threadId: string) => (await server.answer("GET", `/api/threads/${threadId}/messages?limit=100`, bruno)).body.messages as Line[];
  type Made = Array<{ id: string; title?: string }>;
  /** Open and closed: the bot it wakes may have closed one already. */
  const demands = async () => (await Promise.all(["", "?closed=1"].map(async (which) => (await server.answer("GET", `/api/demands/mine${which}`, bruno)).body.demands as Made))).flat().filter((one, at, all) => all.findIndex((other) => other.id === one.id) === at);
  /** Ana tells Bruno `text`: the card of the line it lands as. */
  async function told(text: string) {
    const telling = await asks(ana, await fresh(ana, anas), `Tell Bruno: ${text.split(" ")[0]}`);
    const sent = await telling.hand(text);
    expect(sent.status, sent.text).toBe(200);
    await telling.finish();
    const { threadId, botId } = await inbox(bruno);
    const card = (await lines(threadId)).find((line) => line.text?.includes(text))!.card!;
    return { threadId, botId, requestId: card.requestId };
  }
  const ROUTES = {
    conversation: (at: { threadId: string; botId: string }) => ({ path: `/api/threads/${at.threadId}/respond`, more: {} }),
    bot: (at: { threadId: string; botId: string }) => ({ path: `/api/bots/${at.botId}/respond`, more: { threadId: at.threadId } }),
  };

  it.each([
    ["conversation", "Open as a task"], ["conversation", "Not now"], ["bot", "Open as a task"], ["bot", "Not now"],
  ] as const)("takes the answer to its card by the %s route: %s", async (route, option) => {
    const text = `PLANTED-CARD-${route}-${option.split(" ")[0]} call the notary`;
    const at = await told(text);
    const said = dumps().length;
    const { path, more } = ROUTES[route](at);
    const answered = await server.answer("POST", path, bruno, {}, { ...more, requestId: at.requestId, behavior: "answer", message: option });
    expect(answered.status, JSON.stringify(answered.body)).toBe(200);
    const after = await lines(at.threadId);
    expect(after.find((line) => line.card?.requestId === at.requestId)!.card).toMatchObject(option === "Not now" ? { answered: "deny", dismissed: true } : { answered: "answer" });
    expect(after.filter((line) => line.text === option), "the option is no message of theirs").toEqual([]);
    const made = (await demands()).filter((one) => one.title?.includes(text));
    expect(made, "the task takes the note's words, only on a yes").toHaveLength(option === "Not now" ? 0 : 1);
    if (option === "Not now") expect(dumps(), "no turn ran").toHaveLength(said);
  }, 240_000);

  it("keeps the mark of outside words on the task opened from a note, also once its conversation is gone", async () => {
    const text = "PLANTED-MARKED renew the contract";
    const at = await told(text);
    expect((await server.answer("POST", `/api/threads/${at.threadId}/respond`, bruno, {}, { requestId: at.requestId, behavior: "answer", message: "Open as a task" })).status).toBe(200);
    const id = (await demands()).find((one) => one.title?.includes("PLANTED-MARKED"))!.id;
    const marked = () => JSON.parse(readFileSync(join(dirname(server.dumpPath), "turn-taint.json"), "utf8")) as unknown;
    async function elsewhere(say: string) {
      const turn = await asks(bruno, await fresh(bruno, brunos), say);
      expect(JSON.stringify(marked())).not.toContain(turn.thread);
      expect((await turn.demands({ action: "read", id })).text).toContain("PLANTED-MARKED");
      await vi.waitFor(() => expect(JSON.stringify(marked())).toContain(turn.thread));
      await turn.finish();
    }
    await elsewhere("What is open");
    const gone = await server.answer("DELETE", `/api/bots/${at.botId}/tasks/${at.threadId}`, bruno);
    expect(gone.status, JSON.stringify(gone.body)).toBeLessThan(300);
    await elsewhere("And now what is open");
  }, 240_000);

  it("neither tells nor asks without the connection for work between bots", async () => {
    const change = async (op: "connect_bot" | "disconnect_bot") => {
      const operations = [{ op, bot: anas.id, items: ["teamwork"] }];
      const { mark } = (await server.answer("POST", "/api/studio/preview", ana, {}, { operations })).body as { mark?: string };
      expect((await server.answer("POST", "/api/studio/apply", ana, {}, { operations, ...(mark ? { mark } : {}) })).status).toBe(200);
    };
    await change("disconnect_bot");
    const trying = await asks(ana, await fresh(ana, anas), "Tell Bruno without the connection");
    for (const more of [{}, { reply: "resume", consult: true }]) {
      const sent = await trying.hand("PLANTED-UNCONNECTED note", more);
      expect(sent.status, sent.text).toBe(403);
    }
    await trying.finish();
    expect(JSON.stringify(await inbox(bruno))).not.toContain("PLANTED-UNCONNECTED");
    await change("connect_bot");
  }, 240_000);

  it("is not delivered once the link is paused", async () => {
    const pausing = await asks(bruno, await fresh(bruno, brunos), "Pause the link");
    const id = /([\w-]{36}): /.exec((await pausing.link({ action: "list" })).text)![1]!;
    expect((await pausing.link({ action: "pause", link: id })).status).toBe(200);
    await pausing.finish();
    const telling = await asks(ana, await fresh(ana, anas), "Tell Bruno again");
    const sent = await telling.hand("PLANTED-SECOND note");
    expect(sent.status).toBeGreaterThanOrEqual(400);
    await telling.finish();
    expect(JSON.stringify(await inbox(bruno))).not.toContain("PLANTED-SECOND");
  }, 240_000);
});
