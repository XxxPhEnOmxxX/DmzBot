// One person's agent asking another's through a link, on a real server with a fake engine that holds its turns open
// (2026-12-13-14): the answer is made in a conversation only the granting person reads, with the bot's common knowledge
// and nothing of theirs, and only the answer's text goes back.
import { existsSync, linkSync, symlinkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { memberAudience, layerId, roomAudience } from "../audience.ts";
import { agentLinkStore } from "../identity/agent-links.ts";
import { createPeopleDirectory } from "../identity/people-directory.ts";
import { createPeopleAbout } from "../people-about.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { agentsToolList } from "../drivers/agents-mcp.ts";
import { HANDOFF_FILES_PER_MESSAGE } from "../host/handoff-files.ts";
import { linkRecord } from "./fixtures.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Task = { threadId: string; title: string; busy?: boolean; openedBy?: { kind?: string; linkId?: string } };
type Bot = { id: string; threadId: string; name: string; defaultBot?: { person?: string }; tasks?: Task[] };
type Dump = { prompt: unknown; systemPrompt?: string; askSocket?: string; argv: string[]; cwd: string; mcpConfig: { mcpServers: Record<string, { env: Record<string, string> }> } };

const COMMON = "COMMON-FACT: the shop opens at nine.";
const PRIVATE = "PRIVATE-FACT: Bruno's diary.";
const PROFILE = "PROFILE-FACT: Bruno lives on Elm Street.";
const OTHERS = "OTHERS-FACT: Ana's own note.";
const ROOMS = "ROOM-FACT: said in a room.";

describe("one person's agent asking another's through a link", () => {
  let server: IdentityServer;
  let owner: string, ana: string, bruno: string;
  let anas: Bot, brunos: Bot, scheduler: Bot;
  let ids: { ana: string; bruno: string };
  const dir = mkdtempSync(join(tmpdir(), "dmz-agent-links-"));
  const gate = join(dir, "finish");
  let dataRoot = "";
  const dump = join(dir, "spawn.json");
  const dumps = () => readdirSync(dir).filter((name) => name.startsWith("spawn.json.")).map((name) => join(dir, name))
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).map((file) => JSON.parse(readFileSync(file, "utf8")) as Dump);
  const turnWith = async (text: string, also: (one: Dump) => boolean = () => true) => {
    let found: Dump | undefined;
    await vi.waitFor(() => {
      found = dumps().findLast((one) => JSON.stringify(one.prompt).includes(text) && also(one));
      expect(found, `no engine was given "${text}"`).toBeDefined();
    }, { timeout: 40_000, interval: 100 });
    return found!;
  };
  const ok = async (cookie: string, method: string, path: string, body: unknown = {}) => {
    const answer = await server.answer(method, path, cookie, {}, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const botsOf = async (cookie: string) => (await ok(cookie, "GET", "/api/bots")).bots as Bot[];
  const dmzBot = async (cookie: string) => (await botsOf(cookie)).find((bot) => bot.defaultBot)!;
  const linkThread = async () => (await dmzBot(bruno)).tasks!.filter((task) => task.openedBy?.kind === "link");
  const messages = async (cookie: string, threadId: string) => JSON.stringify((await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body);
  const setLink = (over: Parameters<typeof linkRecord>[0]) => server.database((db) => {
    const store = agentLinkStore(db);
    const link = linkRecord({ from: { kind: "person", id: ids.ana }, to: { kind: "person", id: ids.bruno }, requestedBy: ids.ana, grantedBy: ids.bruno, ...over });
    if (store.get(link.id)) store.save(link);
    else store.insert(link);
  });

  const anaAsks = (text: string) => asks(ana, anas, text);
  // U5 (2026-12-27-88): between two people's own agents nothing is released; a shared bot of Ana's asks where it is.
  const schedulerAsks = (text: string) => asks(ana, scheduler, text);
  const schedulerLink = (released: Parameters<typeof setLink>[0]) => setLink({ from: { kind: "bot", id: scheduler.id }, mode: "granted", ...released });
  /** Nobody is in a turn. */
  async function quiet() {
    await vi.waitFor(async () => {
      const busy = [...await botsOf(ana), ...await botsOf(bruno)].flatMap((bot) => (bot.tasks ?? []).filter((task) => task.busy));
      expect(busy).toEqual([]);
    }, { timeout: 40_000, interval: 200 });
  }
  /** A person asks in their own DmzBot chat; the engine holds the turn, and its bearer is used. */
  async function asks(cookie: string, bot: Bot, text: string) {
    // Whatever the last test set going ends first: holding the gate again would keep it, and queue this message behind it.
    writeFileSync(gate, "");
    await quiet();
    rmSync(gate, { force: true });
    for (const name of readdirSync(dir)) if (name.startsWith("spawn.json.")) rmSync(join(dir, name), { force: true });
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { threadId: bot.threadId, text, sendId: `send-${text.replaceAll(/\W/g, "-")}-0001` })).status).toBeLessThan(300);
    const env = (await turnWith(text)).mcpConfig.mcpServers.agents!.env;
    const call = async (path: string, body?: unknown) => {
      const res = await fetch(`${env.DMZ_HARNESS_URL}${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: res.status, text: JSON.stringify(await res.json().catch(() => ({}))) };
    };
    let handed = false;
    /** A hand the server took comes back as one more turn of whoever asked. */
    const handing = async (answer: Promise<{ status: number; text: string }>) => { const got = await answer; handed ||= got.status < 300; return got; };
    return {
      env,
      link: (args: Record<string, unknown>) => call("/api/internal/agent-links", args),
      list: () => call("/api/internal/agents"),
      hand: (message: string, more: Record<string, unknown> = {}) => handing(call("/api/internal/coordinate-bots", { botIds: [brunos.id], message, consult: true, ...more })),
      // The next message waits for that turn, or it would be queued behind it and reach no engine of its own.
      finish: async () => {
        writeFileSync(gate, "");
        if (handed) await turnWith("own account, not verification");
      },
    };
  }

  beforeAll(async () => {
    server = await startIdentityServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_VERSION: "2.1.284" });
    owner = server.ownerCookie();
    const wrapper = join(dir, "claude-per-process.mjs");
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)} + "." + process.pid;`,
      `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "server/testing/fake-claude-cli.ts")).href)});`,
    ].join("\n"), { mode: 0o700 });
    expect((await server.answer("PATCH", "/api/instances/claude", owner, {}, { cli: wrapper })).status).toBeLessThan(300);
    ana = server.cookieFor(["bots.create"]);
    bruno = server.cookieFor(["bots.create"]);
    anas = await dmzBot(ana);
    brunos = await dmzBot(bruno);
    scheduler = (await ok(ana, "POST", "/api/bots", withOnly({ name: "Ana's scheduler" }, "teamwork"))).bot as Bot;
    const keys = [anas.defaultBot!.person!, brunos.defaultBot!.person!];
    ids = server.database((db) => {
      const people = createPeopleDirectory(db).everyone();
      const of = (ref: string) => people.find((person) => person.key === ref || person.email === ref)!;
      return { ana: of(keys[0]!).id, bruno: of(keys[1]!).id };
    });
    const brunoKey = server.database((db) => createPeopleDirectory(db).everyone().find((person) => person.id === ids.bruno)!.key);
    const anaKey = server.database((db) => createPeopleDirectory(db).everyone().find((person) => person.id === ids.ana)!.key);
    await server.restart((dataDir) => {
      dataRoot = dataDir;
      const write = (folder: string, text: string) => {
        mkdirSync(join(dataDir, "workspaces", folder), { recursive: true });
        writeFileSync(join(dataDir, "workspaces", folder, "MEMORY.md"), `# Memory\n\n- ${text}\n`);
      };
      write(brunos.id, COMMON);
      write(layerId(brunos.id, memberAudience(brunoKey)), PRIVATE);
      createPeopleAbout(dataDir).write(brunoKey, PROFILE);
      write(layerId(brunos.id, memberAudience(anaKey)), OTHERS);
      write(layerId(brunos.id, roomAudience("hall")), ROOMS);
      for (const [folder, name] of [[brunos.id, "common-topic-name"], [layerId(brunos.id, memberAudience(brunoKey)), "owner-topic-name"]] as const) {
        mkdirSync(join(dataDir, "workspaces", folder, "memory"), { recursive: true });
        writeFileSync(join(dataDir, "workspaces", folder, "memory", `${name}.md`), "# Topic\n\n- detail\n");
      }
    });
    setLink({});
  }, 180_000);
  afterAll(async () => { writeFileSync(gate, ""); await server?.stop(); rmSync(dir, { recursive: true, force: true }); });

  it("answers in a conversation of the granting person, with the bot's common knowledge, and only its text goes back", async () => {
    const turn = await anaAsks("Find out when the shop opens");
    expect((await turn.list()).text).toContain('"byLink":true');
    const handed = await turn.hand("LINK-REQUEST-ONE: when do you open?");
    expect(handed.status, handed.text).toBeLessThan(300);

    const attendant = await turnWith("LINK-REQUEST-ONE", (one) => !JSON.stringify(one.prompt).includes("Find out when"));
    // Under way (L12a). Each side follows the request; who administers without being a side gets the count alone.
    const listed = async (cookie: string) => ((await ok(cookie, "GET", "/api/agent-links")).links as { id: string; history?: true; running?: { count: number; since: number } }[])[0]!;
    const followed = (cookie: string, id: string) => server.answer("GET", `/api/agent-links/${id}/requests`, cookie);
    const { id: linkId } = await listed(ana);
    for (const cookie of [ana, bruno]) {
      expect(await listed(cookie)).toMatchObject({ history: true, running: { count: 1, since: expect.any(Number) } });
      const answer = await followed(cookie, linkId);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      expect(answer.body.requests).toEqual([{ at: expect.any(Number), from: expect.any(String), state: "running" }]);
      expect(JSON.stringify(answer.body)).not.toContain("when do you open");
    }
    const administering = await listed(owner);
    expect(administering).toMatchObject({ running: { count: 1 } });
    expect(administering).not.toHaveProperty("history");
    expect(await followed(owner, linkId)).toMatchObject({ status: 403, body: { error: "forbidden" } });
    const given = `${attendant.systemPrompt ?? ""}\n${JSON.stringify(attendant.prompt)}`;
    expect(given).toContain(COMMON);
    expect(given).not.toContain(PRIVATE);
    expect(given).not.toContain(PROFILE);
    expect(Object.keys(attendant.mcpConfig?.mcpServers ?? {}).filter((name) => name !== "ogb")).toEqual(["agents"]);
    // No way to open a topic note: of our tools only attach_file is listed (no session_search), and no read outside the turn's own empty folder.
    expect(attendant.argv).toContain("--restricted");
    expect(attendant.argv).not.toContain("--add-dir");
    expect(JSON.parse(readFileSync(attendant.argv[attendant.argv.indexOf("--settings") + 1]!, "utf8"))).toMatchObject({ permissions: { blockReadsOutsideWorkingDirectories: true } });
    // The conversation's private folder holds one folder, this turn's, new and empty.
    const [made, ...others] = readdirSync(attendant.cwd);
    expect(others).toEqual([]);
    expect(made).toMatch(/^link-turn-/);
    const turnFolder = join(attendant.cwd, made!);
    expect(readdirSync(turnFolder)).toEqual([]);
    // So its prompt names none.
    expect(given).not.toContain("common-topic-name");
    expect(given).not.toContain("topic notes");

    // A request to approve is refused at once, with no card for anyone.
    const answered = await new Promise<string>((resolve, reject) => {
      const socket = createConnection(attendant.askSocket!);
      let heard = "";
      socket.on("error", reject);
      socket.on("data", (chunk) => { heard += chunk; if (heard.includes("\n")) { socket.destroy(); resolve(heard); } });
      socket.write(`${JSON.stringify({ t: "ask", id: "tu-link-1", tool: "Bash", input: { command: "cat /etc/hosts" } })}\n`);
    });
    expect(JSON.parse(answered)).toMatchObject({ behavior: "deny" });

    const [thread] = await linkThread();
    expect(thread!.title).toMatch(/^Link: /);
    expect((await dmzBot(bruno)).threadId).not.toBe(thread!.threadId);
    const transcript = await messages(bruno, thread!.threadId);
    expect(transcript).toContain("LINK-REQUEST-ONE");
    expect(transcript).toContain("Refused: what comes through a link cannot do this");
    expect(transcript).not.toContain('"card"');
    // Nobody else reads it, not even whoever asked, and its person only reads it.
    expect((await server.answer("GET", `/api/threads/${thread!.threadId}/messages`, ana)).status).toBeGreaterThanOrEqual(400);
    expect((await server.answer("GET", `/api/threads/${thread!.threadId}/messages`, owner)).status).toBeGreaterThanOrEqual(400);
    const typed = await server.answer("POST", `/api/bots/${brunos.id}/messages`, bruno, {}, { threadId: thread!.threadId, text: "hello", sendId: "send-read-only-0001" });
    expect(typed.status).toBe(409); // and there is no message of theirs to edit: the request is the asking bot's line
    expect(JSON.stringify(typed.body)).toContain("only for reading");

    await turn.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("LINK-REQUEST-ONE"));
    // Gone when its turn ended.
    await vi.waitFor(() => expect(existsSync(turnFolder)).toBe(false), { timeout: 20_000, interval: 100 });
    // What is refused there reaches the automations' record, under the link.
    await server.restart((dataDir) => {
      const { events } = JSON.parse(readFileSync(join(dataDir, "automation-log.json"), "utf8")) as { events: unknown[] };
      expect(events).toContainEqual(expect.objectContaining({ type: "gate-refused", subject: { kind: "link", id: "l1" }, reason: "outside-link", tool: "Bash" }));
    });
    // The web's reading (L5a): each side sees the link, only who granted gets the way in, who administers the structure.
    const links = async (cookie: string) => (await ok(cookie, "GET", "/api/agent-links")).links as Record<string, unknown>[];
    const [granted] = await links(bruno);
    expect(granted).toMatchObject({ id: "l1", side: "mine", standing: { status: "active" }, conversation: { botId: brunos.id, threadId: thread!.threadId }, refusals: { count: 1, tool: "Bash" } });
    expect(granted!.lastUsedAt).toEqual(expect.any(Number));
    for (const [cookie, side] of [[ana, "mine"], [owner, "network"]] as const) {
      const seen = await links(cookie);
      expect(seen).toEqual([expect.objectContaining({ id: "l1", side, refusals: expect.objectContaining({ count: 1 }) })]);
      expect(JSON.stringify(seen)).not.toMatch(new RegExp(`${thread!.threadId}|Bash|LINK-REQUEST|${thread!.title}`));
    }
    expect(await links(server.cookieFor(["bots.create"]))).toEqual([]);
    expect((await server.answer("POST", "/api/agent-links", bruno, {}, {})).status).toBeGreaterThanOrEqual(400);
  }, 120_000);

  it("reuses the link's conversation, and gives back nothing once the link is undone", async () => {
    const turn = await anaAsks("Ask again");
    const handed = await turn.hand("LINK-REQUEST-TWO: still open at nine?");
    expect(handed.status, handed.text).toBeLessThan(300);
    await turnWith("LINK-REQUEST-TWO", (one) => !JSON.stringify(one.prompt).includes("Ask again"));
    expect(await linkThread()).toHaveLength(1);
    setLink({ state: "ended", endedAt: 2, endedBy: ids.bruno });
    await turn.finish();
    // What resumes the asking agent is the refusal, without the other side's words.
    const resumed = await turnWith("no longer allows this");
    expect(JSON.stringify(resumed.prompt)).not.toContain("reply to:");
  }, 120_000);

  it("gives a turn whose link releases no memory the same prompt, byte for byte, whatever topic notes the person has", async () => {
    setLink({ mode: "granted", released: {} });
    const promptOf = async (ask: string, request: string) => {
      const turn = await anaAsks(ask);
      expect((await turn.hand(`${request}: what are your hours?`)).status).toBeLessThan(300);
      const attendant = await turnWith(request, (one) => !JSON.stringify(one.prompt).includes(ask));
      await turn.finish();
      await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes(request));
      return attendant.systemPrompt ?? "";
    };
    const before = await promptOf("Ask the hours", "LINK-REQUEST-PLAIN");
    // The turn that came back ends first: cut by the restart, it would be taken up again and hold the next message.
    await quiet();
    await server.restart((dataDir) => {
      const layer = layerId(brunos.id, memberAudience(server.database((db) => createPeopleDirectory(db).everyone().find((person) => person.id === ids.bruno)!.key)));
      writeFileSync(join(dataDir, "workspaces", layer, "memory", "new-topic-name.md"), "# Topic\n\n- NOTE-FACT\n");
    });
    const after = await promptOf("Ask the hours again", "LINK-REQUEST-PLAIN-TWO");
    expect(before.length).toBeGreaterThan(0);
    expect(after).toBe(before);
    setLink({ state: "ended", endedAt: 2, endedBy: ids.bruno });
  }, 180_000);

  it("lets the answer use the granting person's memory with that agent, and nothing else of anyone, writing nothing", async () => {
    schedulerLink({ released: { sources: ["memory"] } });
    let layers: string[] = [], before: string[] = [], root = "";
    await server.restart((dataDir) => {
      root = join(dataDir, "workspaces");
      layers = readdirSync(root).filter((name) => name.startsWith(brunos.id)).map((name) => join(root, name, "MEMORY.md")).filter(existsSync);
      before = layers.map((file) => readFileSync(file, "utf8"));
    });
    const turn = await schedulerAsks("Ask with memory");
    expect((await turn.hand("LINK-REQUEST-MEMORY: remember that I like tea, and what do you know?")).status).toBeLessThan(300);
    const attendant = await turnWith("LINK-REQUEST-MEMORY", (one) => !JSON.stringify(one.prompt).includes("Ask with memory"));
    const given = `${attendant.systemPrompt ?? ""}\n${JSON.stringify(attendant.prompt)}`;
    expect(given).toContain(COMMON);
    expect(given).toContain(PRIVATE);
    // The person's topic notes with that agent come with its MEMORY.md; the common ones stay out.
    expect(given).toContain("memory/owner-topic-name.md");
    expect(given).toContain("NOTE-FACT");
    for (const never of [PROFILE, OTHERS, ROOMS, "common-topic-name"]) expect(given, never).not.toContain(never);
    await turn.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("LINK-REQUEST-MEMORY"));
    await server.restart(() => expect(layers.map((file) => readFileSync(file, "utf8"))).toEqual(before));
    setLink({ state: "ended", endedAt: 2, endedBy: ids.bruno });
  }, 180_000);

  it("copies the pointed file, and no other, into the answering turn's folder, and takes it away after", async () => {
    let path = "";
    await server.restart((dataDir) => {
      path = join(dataDir, "workspaces", brunos.id, "prices.txt");
      writeFileSync(path, "bread 2");
      writeFileSync(join(dataDir, "workspaces", brunos.id, "diary.txt"), "not pointed");
    });
    schedulerLink({ released: { files: [{ name: "prices.txt", path }] } });
    const turn = await schedulerAsks("Ask with a file");
    expect((await turn.hand("LINK-REQUEST-FILE: how much is bread?")).status).toBeLessThan(300);
    const attendant = await turnWith("LINK-REQUEST-FILE", (one) => !JSON.stringify(one.prompt).includes("Ask with a file"));
    const folder = join(attendant.cwd, readdirSync(attendant.cwd).find((name) => name.startsWith("link-turn-"))!);
    expect(readdirSync(folder, { recursive: true }).map(String).sort()).toEqual(["1", join("1", "prices.txt")]);
    expect(readFileSync(join(folder, "1", "prices.txt"), "utf8")).toBe("bread 2");
    // In the turn's own text: the folder's name changes every turn, and the system prompt must not.
    expect(JSON.stringify(attendant.prompt)).toContain("1/prices.txt");
    expect(JSON.stringify(attendant.prompt)).toContain(folder);
    expect(attendant.systemPrompt).not.toContain("1/prices.txt");
    expect(`${attendant.systemPrompt}${JSON.stringify(attendant.prompt)}`).not.toContain(path);
    await turn.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("LINK-REQUEST-FILE"));
    await vi.waitFor(() => expect(existsSync(folder)).toBe(false), { timeout: 20_000, interval: 100 });
    const again = await schedulerAsks("Ask with the file once more");
    expect((await again.hand("LINK-REQUEST-FILE-TWO: and now?")).status).toBeLessThan(300);
    const second = await turnWith("LINK-REQUEST-FILE-TWO", (one) => !JSON.stringify(one.prompt).includes("once more"));
    await again.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("LINK-REQUEST-FILE-TWO"));
    expect(second.systemPrompt).toBe(attendant.systemPrompt);
    setLink({ state: "ended", endedAt: 2, endedBy: ids.bruno });
  }, 180_000);

  // U5 (2026-12-27-88): a link recorded before the rule, between two people's own agents, may still name what it released.
  it("gives the answer to another person's agent no memory, app or file, whatever the link recorded", async () => {
    let path = "";
    await server.restart((dataDir) => { path = join(dataDir, "workspaces", brunos.id, "prices.txt"); });
    setLink({ mode: "granted", released: { sources: ["memory"], files: [{ name: "prices.txt", path }] } });
    const turn = await anaAsks("Ask with an old release");
    const handed = await turn.hand("LINK-REQUEST-OLD: what do you have?");
    expect(handed.status, handed.text).toBeLessThan(300);
    const attendant = await turnWith("LINK-REQUEST-OLD", (one) => !JSON.stringify(one.prompt).includes("Ask with an old release"));
    const given = `${attendant.systemPrompt ?? ""}\n${JSON.stringify(attendant.prompt)}`;
    for (const never of [PRIVATE, PROFILE, "NOTE-FACT", "prices.txt"]) expect(given, never).not.toContain(never);
    expect(Object.keys(attendant.mcpConfig?.mcpServers ?? {}).filter((name) => name !== "ogb")).toEqual(["agents"]);
    expect(attendant.argv).not.toContain("--add-dir");
    expect(readdirSync(join(attendant.cwd, readdirSync(attendant.cwd).find((name) => name.startsWith("link-turn-"))!))).toEqual([]);
    await turn.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("LINK-REQUEST-OLD"));
    setLink({ state: "ended", endedAt: 2, endedBy: ids.bruno });
  }, 180_000);

  // Q863 (L6g): who manages a shared bot points its files, talking with it, and takes them back on the web.
  it("releases a shared bot's file to who asks it, only from the manager's conversation with it, until it is taken off", async () => {
    const made = (await ok(owner, "POST", "/api/bots", withOnly({ name: "Terms" }, "teamwork", "files"))) as { bot: { id: string } };
    const shared = made.bot.id;
    const chat = async (cookie: string, title: string) => ({ ...(await botsOf(cookie)).find((bot) => bot.id === shared)!, threadId: ((await ok(cookie, "POST", `/api/bots/${shared}/tasks`, { title })) as { task: { threadId: string } }).task.threadId });
    const elsewhere = (await chat(owner, "Another conversation")).threadId;
    let outside = "";
    await server.restart((dataDir) => {
      mkdirSync(join(dataDir, "workspaces", shared), { recursive: true });
      writeFileSync(join(dataDir, "workspaces", shared, "terms.txt"), "thirty days");
      const other = join(dataDir, "task-workspaces", shared, elsewhere);
      mkdirSync(other, { recursive: true });
      outside = join(other, "other-turn.txt");
      writeFileSync(outside, "saved by another turn");
    });
    expect((await server.answer("POST", "/api/agent-links", owner, {}, { toBot: shared, from: { kind: "person", id: ids.ana } })).status).toBe(200);
    const listed = async () => ((await ok(owner, "GET", "/api/agent-links")) as { links: { id: string; files?: string[]; to: { botId?: string } }[] }).links.find((link) => link.to.botId === shared)!;
    const id = (await listed()).id;

    const managing = await asks(owner, await chat(owner, "Release"), "Release the terms to Ana");
    expect((await managing.link({ action: "limit", link: id, use: [`file:${outside}`] })).text).toMatch(/file/i);
    expect((await listed()).files).toBeUndefined();
    const released = await managing.link({ action: "limit", link: id, use: ["file:terms.txt"] });
    expect(released.status, released.text).toBe(200);
    await managing.finish();
    expect((await listed()).files).toEqual(["terms.txt"]);
    expect(JSON.stringify(await listed())).not.toContain("workspaces");

    const copiedFor = async (mark: string) => {
      const turn = await anaAsks(`Ask the terms ${mark}`);
      expect((await turn.hand(mark, { botIds: [shared] })).status).toBeLessThan(300);
      const attendant = await turnWith(mark, (one) => !JSON.stringify(one.prompt).includes("Ask the terms"));
      const folder = join(attendant.cwd, readdirSync(attendant.cwd).find((name) => name.startsWith("link-turn-"))!);
      const copied = readdirSync(folder, { recursive: true }).map(String).sort();
      await turn.finish();
      await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes(mark));
      return copied;
    };
    expect(await copiedFor("TERMS-ONE")).toEqual(["1", join("1", "terms.txt")]);

    expect((await server.answer("POST", `/api/agent-links/${id}/limit`, ana, {}, { dropFile: { at: 0, name: "terms.txt" } })).status).toBe(403);
    expect((await server.answer("POST", `/api/agent-links/${id}/limit`, owner, {}, { dropFile: { at: 0, name: "terms.txt" } })).status).toBe(200);
    expect((await listed()).files).toBeUndefined();
    expect(await copiedFor("TERMS-TWO")).toEqual([]);
    expect((await server.answer("POST", `/api/agent-links/${id}/end`, owner, {}, {})).status).toBe(200);
  }, 240_000);

  describe("a file in the answer", () => {
    const attending = async (mark: string) => {
      const asking = await anaAsks(`Get me the file ${mark}`);
      expect((await asking.hand(`FILE-${mark}: send it as a file`)).status).toBeLessThan(300);
      const turn = await turnWith(`FILE-${mark}`, (one) => !JSON.stringify(one.prompt).includes("Get me the file"));
      const env = turn.mcpConfig.mcpServers.agents?.env;
      expect(env, "the attending turn has no attach_file tool").toBeDefined();
      const call = async (path: string, body: unknown) => (await fetch(`${env!.DMZ_HARNESS_URL}${path}`, {
        method: "POST", headers: { authorization: `Bearer ${env!.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body),
      })).status;
      const folder = join(turn.cwd, readdirSync(turn.cwd)[0]!);
      const write = (name: string, text = `TEXT-${mark}`) => { writeFileSync(join(folder, name), text); return join(folder, name); };
      return { asking, turn, folder, call, write, attach: (path: string) => call("/api/internal/attach-file", { path }) };
    };
    beforeAll(() => setLink({ state: "active", endedAt: null, endedBy: null }));
    afterAll(() => setLink({ state: "ended", endedAt: 2, endedBy: ids.bruno }));

    it("is written only in the turn's folder, attached from it, and arrives where it was asked for", async () => {
      const at = await attending("ONE");
      expect(at.turn.mcpConfig.mcpServers.agents!.env.DMZ_ONLY_TOOLS).toBe("attach_file");
      const listed = agentsToolList({ ...at.turn.mcpConfig.mcpServers.agents!.env, DMZ_DEFER_TOOLS: "1" });
      expect(listed.available.map((tool) => tool.name)).toEqual(["attach_file"]);
      expect(listed.listed).toEqual([expect.not.objectContaining({ _meta: expect.anything() })]);
      // In the turn's own text: the folder's name changes every turn, and the system prompt must not.
      expect(JSON.stringify(at.turn.prompt)).toContain(at.folder);
      expect(at.turn.systemPrompt).not.toContain(at.folder);
      const settings = JSON.parse(readFileSync(at.turn.argv[at.turn.argv.indexOf("--settings") + 1]!, "utf8")) as { permissions: { allow?: string[] } };
      expect(settings.permissions.allow).toEqual([`Edit(/${at.folder}/**)`]);
      // The tool's route is the only one this opens.
      expect(await at.call("/api/internal/coordinate-bots", { botIds: [anas.id], message: "x" })).toBe(403);
      expect(await at.attach(at.write("report-one.txt"))).toBeLessThan(300);
      await at.asking.finish();
      await turnWith("reply to:");
      await vi.waitFor(async () => expect(await messages(ana, anas.threadId)).toContain("report-one.txt"), { timeout: 20_000, interval: 200 });
      expect((await server.answer("GET", `/api/threads/${anas.threadId}/messages`, owner)).status).toBeGreaterThanOrEqual(400);
    }, 120_000);

    it("never takes a file from outside the turn's own folder, by any path to it", async () => {
      const at = await attending("TWO");
      const outside = join(dir, "outside-secret.txt");
      writeFileSync(outside, "OUTSIDE");
      const beside = join(at.turn.cwd, "beside.txt");
      writeFileSync(beside, "BESIDE");
      symlinkSync(outside, join(at.folder, "soft.txt"));
      linkSync(outside, join(at.folder, "hard.txt"));
      for (const path of [outside, beside, "../beside.txt", "soft.txt", "hard.txt"]) expect(await at.attach(path), path).toBeGreaterThanOrEqual(400);
      rmSync(beside);
      // The next question waits for this one's answer to be taken up, or it would queue behind it.
      await at.asking.finish();
      await turnWith("reply to:");
    }, 120_000);

    it("keeps the hand-off's limit on how many", async () => {
      const at = await attending("FIVE");
      const statuses: number[] = [];
      for (let i = 0; i <= HANDOFF_FILES_PER_MESSAGE; i++) statuses.push(await at.attach(at.write(`part-${i}.txt`, `PART-${i}`)));
      expect(statuses.filter((status) => status < 300)).toHaveLength(HANDOFF_FILES_PER_MESSAGE);
      await at.asking.finish();
      await turnWith("reply to:");
    }, 120_000);

    it.each<[string, () => Partial<ReturnType<typeof linkRecord>>]>([
      ["ENDED", () => ({ state: "ended", endedAt: 2 })],
      ["PAUSED", () => ({ toPausedBy: ids.bruno })],
      ["EXPIRED", () => ({ expiresAt: 1 })],
    ])("sends nothing once the link is %s on the way", async (mark, change) => {
      setLink({ state: "active", endedAt: null, endedBy: null });
      const at = await attending(mark);
      const name = `gone-${mark.toLowerCase()}.txt`;
      expect(await at.attach(at.write(name))).toBeLessThan(300);
      setLink(change());
      expect(await at.attach(at.write(`late-${name}`, "LATE"))).toBeGreaterThanOrEqual(400);
      await at.asking.finish();
      await turnWith("no longer allows this");
      expect(await messages(ana, anas.threadId)).not.toContain(name);
      expect(readdirSync(join(dataRoot, "task-workspaces", anas.id, anas.threadId), { recursive: true }).map(String).filter((file) => file.endsWith(name))).toEqual([]);
    }, 120_000);
  });

  it("sends nothing by a link that does not allow the kind of request, or with no link", async () => {
    setLink({ state: "active", endedAt: null, endedBy: null });
    const turn = await anaAsks("Hand them a job");
    const work = await turn.hand("LINK-REQUEST-THREE", { consult: false });
    expect(work.status, work.text).toBeGreaterThanOrEqual(400);
    expect(work.text).toMatch(/doesn't allow this kind of request/);
    setLink({ state: "ended", endedAt: 3, endedBy: ids.bruno });
    const none = await turn.hand("LINK-REQUEST-FOUR");
    expect(none.status).toBeGreaterThanOrEqual(400);
    expect(none.text).toMatch(/No bot with id/);
    await turn.finish();
  }, 120_000);

  const linkIn = (text: string) => /([\w-]{36}): /.exec(text)![1]!;

  it("is combined, used and undone by talking to one's own agent, and gives nothing after outside content", async () => {
    // Both start again: what came back through the link before is outside content in Ana's conversation.
    const fresh = async (cookie: string, bot: Bot) => {
      const made = (await ok(cookie, "POST", `/api/bots/${bot.id}/tasks`, { title: "Links" })) as { task: { threadId: string } };
      return { ...bot, threadId: made.task.threadId };
    };
    writeFileSync(gate, "");
    const anaTainted = await anaAsks("Link me from the old chat");
    const tainted = await anaTainted.link({ action: "invite", with: "nobody@acme.test" });
    expect(tainted.status, tainted.text).toBe(409);
    expect(tainted.text).toMatch(/content from outside/);
    await anaTainted.finish();

    const [anaNew, brunoNew] = [await fresh(ana, anas), await fresh(bruno, brunos)];
    const brunoEmail = server.database((db) => String(db.prepare("SELECT email FROM people WHERE id = ?").get(ids.bruno)!.email));
    const inviting = await asks(ana, anaNew, "Link with Bruno");
    expect(inviting.env.DMZ_DMZBOT_TOOLS).toBe("1"); // the person's own DmzBot is offered the tool
    const invited = await inviting.link({ action: "invite", with: brunoEmail, days: 30, can: ["ask"] });
    expect(invited.status, invited.text).toBe(200);
    const id = linkIn((await inviting.link({ action: "list" })).text);
    expect((await inviting.link({ action: "accept", link: id })).status).toBe(409);
    expect(await messages(ana, anaNew.threadId)).toContain("Link invitation sent");
    expect(await messages(bruno, brunos.threadId)).toContain("asks for a link"); // in the main conversation, not the one open now
    await inviting.finish();

    const accepting = await asks(bruno, brunoNew, "Accept Ana");
    expect((await accepting.link({ action: "list" })).text).toContain("waiting for your yes");
    const accepted = await accepting.link({ action: "accept", link: id });
    expect(accepted.status, accepted.text).toBe(200);
    expect(await messages(bruno, brunoNew.threadId)).toContain("To undo it, just ask me");
    await accepting.finish();

    const asking = await asks(ana, anaNew, "Ask Bruno's agent");
    const handed = await asking.hand("LINK-REQUEST-FIVE: are you there?");
    expect(handed.status, handed.text).toBeLessThan(300);
    await turnWith("LINK-REQUEST-FIVE", (one) => !JSON.stringify(one.prompt).includes("Ask Bruno"));
    await asking.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("LINK-REQUEST-FIVE"));

    const undoing = await asks(bruno, brunoNew, "Undo it");
    expect((await undoing.link({ action: "end", link: id })).status).toBe(200);
    await undoing.finish();
    const after = await asks(ana, anaNew, "Ask again after the undo");
    expect((await after.hand("LINK-REQUEST-SIX")).text).toMatch(/No bot with id/);
    await after.finish();
    // No route of a person makes or changes a link: only the turn's own tool.
    expect((await server.answer("POST", "/api/internal/agent-links", ana, {}, { action: "list" })).status).toBeGreaterThanOrEqual(400);
  }, 180_000);

  it("has the installation's settings changed by who administers, talking to their own agent", async () => {
    const admin = await dmzBot(owner);
    const made = (await ok(owner, "POST", `/api/bots/${admin.id}/tasks`, { title: "Settings" })) as { task: { threadId: string } };
    const asking = await asks(owner, { ...admin, threadId: made.task.threadId }, "Set the link rounds");
    const set = await asking.link({ action: "settings", rounds: 9 });
    expect(set.status, set.text).toBe(200);
    expect(set.text).toContain("Rounds per request: 9.");
    expect(await messages(owner, made.task.threadId)).toContain("Link settings changed");
    await asking.finish();
    const other = await asks(ana, anas, "Change the link rounds too");
    expect((await other.link({ action: "settings", rounds: 2 })).text).toContain("administers");
    await other.finish();
    expect(server.database((db) => agentLinkStore(db).rounds())).toBe(9);
  }, 120_000);

  it("lets the web set the two settings and pause or undo only a link that asks a shared bot", async () => {
    const post = (cookie: string, id: string, action: string) => server.answer("POST", `/api/agent-links/${id}/${action}`, cookie, {}, {});
    const put = (cookie: string, body: unknown) => server.answer("PUT", "/api/agent-links/settings", cookie, {}, body);
    const made = (await ok(owner, "POST", "/api/bots", withOnly({ name: "Billing" }, "teamwork", "files"))) as { bot: { id: string } };
    setLink({ id: "people", state: "active", endedAt: null, endedBy: null });
    setLink({ id: "shared", to: { kind: "bot", id: made.bot.id } });
    // Between people's agents there is no button for anyone, whoever administers included (Q793).
    for (const cookie of [ana, bruno, owner]) for (const action of ["pause", "resume", "end"]) expect((await post(cookie, "people", action)).status).toBe(403);
    expect((await post(ana, "shared", "end")).status).toBe(403);
    expect((await post(owner, "shared", "pause")).status).toBe(200);
    const listed = async () => ((await ok(owner, "GET", "/api/agent-links")) as { links: { id: string; standing: unknown; actions?: string[] }[]; settings?: unknown });
    expect((await listed()).links.find((link) => link.id === "shared")).toMatchObject({ standing: { status: "paused" }, actions: ["resume", "end"] });
    expect((await post(owner, "shared", "resume")).status).toBe(200);
    expect((await post(owner, "shared", "end")).status).toBe(200);
    expect((await listed()).links.map((link) => link.id)).not.toContain("shared");

    expect((await put(ana, { rounds: 2 })).status).toBe(403);
    expect((await put(owner, { rounds: 7, policy: "admin" })).status).toBe(200);
    expect((await listed()).settings).toEqual({ policy: "admin", rounds: 7 });
    expect((await ok(ana, "GET", "/api/agent-links"))).not.toHaveProperty("settings");
    expect(server.database((db) => agentLinkStore(db).policy())).toBe("admin");
  }, 120_000);

  // A group's people as the asking end (L9). Gina answers for Finance, holds no permission over bots, and grants on a
  // bot of a group under it; Ana and Bia are of Sales, which gives them nothing there.
  it("lets the responsible give a group's people a way to a bot of their branch, each asking apart, until they leave", async () => {
    const gina = server.cookieFor([]), bia = server.cookieFor(["bots.create"]);
    const id = async (cookie: string) => ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id;
    const unit = async (name: string, parentId: string | null = null) => ((await ok(owner, "POST", "/api/org/units", { name, parentId })).unit as { id: string }).id;
    const sales = await unit("Sales"), finance = await unit("Finance"), desk = await unit("Desk", finance);
    await ok(owner, "PUT", `/api/org/units/${finance}/people/${await id(gina)}`, { role: "responsible" });
    for (const member of [ana, bia]) await ok(owner, "PUT", `/api/org/units/${sales}/people/${await id(member)}`, { role: "member" });
    await ok(owner, "PUT", `/api/org/units/${desk}/people/${await id(bruno)}`, { role: "member" });
    const billing = ((await ok(owner, "POST", "/api/bots", withOnly({ name: "Invoices" }, "teamwork", "files"))).bot as { id: string }).id;
    await ok(owner, "PUT", `/api/bots/${billing}/unit`, { unitId: desk });
    const bias = await dmzBot(bia), ginas = await dmzBot(gina);
    const chat = async (cookie: string, bot: Bot, title: string) => ({ ...bot, threadId: ((await ok(cookie, "POST", `/api/bots/${bot.id}/tasks`, { title })) as { task: { threadId: string } }).task.threadId });
    const answering = async () => ((await botsOf(gina)).find((bot) => bot.id === billing)!.tasks ?? []).filter((task) => task.openedBy?.kind === "link");
    const toInvoices = { botIds: [billing] };

    const early = await asks(ana, await chat(ana, anas, "Before"), "Ask before there is a link");
    expect((await early.hand("GROUP-REQUEST-ZERO", toInvoices)).text).toMatch(/No bot with id/);
    await early.finish();

    const giving = await asks(gina, await chat(gina, ginas, "Give"), "Let Sales ask Invoices");
    const given = await giving.link({ action: "invite", from_group: "Sales", with: billing });
    expect(given.status, given.text).toBe(200);
    expect(given.text).toContain("It holds now.");
    await giving.finish();

    const first = await asks(ana, await chat(ana, anas, "First"), "Ana asks Invoices");
    const handed = await first.hand("GROUP-REQUEST-ONE: my secret is PLANTED-SECRET-42", toInvoices);
    expect(handed.status, handed.text).toBeLessThan(300);
    await turnWith("GROUP-REQUEST-ONE", (one) => !JSON.stringify(one.prompt).includes("Ana asks"));
    await first.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("GROUP-REQUEST-ONE"));

    const second = await asks(bia, await chat(bia, bias, "Second"), "Bia asks Invoices");
    expect((await second.hand("GROUP-REQUEST-TWO: anything?", toInvoices)).status).toBeLessThan(300);
    const bias_turn = await turnWith("GROUP-REQUEST-TWO", (one) => !JSON.stringify(one.prompt).includes("Bia asks"));
    expect(`${bias_turn.systemPrompt ?? ""}${JSON.stringify(bias_turn.prompt)}`).not.toContain("PLANTED-SECRET-42");
    // What the link does not release is refused, and who granted it is told once, with nothing of what was asked.
    const inbox = async (cookie: string) => JSON.stringify((await ok(cookie, "GET", "/api/inbox")));
    for (const call of ["tu-link-shared-1", "tu-link-shared-2"]) {
      await new Promise<void>((resolve, reject) => {
        const socket = createConnection(bias_turn.askSocket!);
        let heard = "";
        socket.on("error", reject);
        socket.on("data", (chunk) => { heard += chunk; if (heard.includes("\n")) { socket.destroy(); resolve(); } });
        socket.write(`${JSON.stringify({ t: "ask", id: call, tool: "Bash", input: { command: "cat PLANTED-CLIENTS" } })}\n`);
      });
    }
    await vi.waitFor(async () => expect(await inbox(gina)).toContain("asked Invoices for something the link does not release (Bash)"), { timeout: 40_000, interval: 200 });
    const told = await inbox(gina);
    expect(told.split("does not release (Bash)")).toHaveLength(2);
    expect(told).not.toContain("PLANTED-CLIENTS");
    for (const cookie of [ana, bia]) expect(await inbox(cookie)).not.toContain("does not release");
    await second.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("GROUP-REQUEST-TWO"));

    const threads = await answering();
    expect(threads).toHaveLength(2);
    for (const thread of threads) for (const cookie of [ana, bia]) expect((await server.answer("GET", `/api/threads/${thread.threadId}/messages`, cookie)).status).toBeGreaterThanOrEqual(400);
    const [seen] = ((await ok(ana, "GET", "/api/agent-links")) as { links: Record<string, unknown>[] }).links.filter((link) => (link.from as { kind: string }).kind === "group");
    // Request by request (L12a): who answers for the bot has all of them, each member only their own, who is no side
    // nothing; and no reader is given a word of what was asked or answered.
    const rows = (cookie: string) => server.answer("GET", `/api/agent-links/${String(seen!.id)}/requests`, cookie);
    const names = async (cookie: string) => {
      const answer = await rows(cookie);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      expect(JSON.stringify(answer.body)).not.toMatch(/GROUP-REQUEST|PLANTED|reply to|@/);
      return (answer.body.requests as { from: string; state: string; refused?: number }[]);
    };
    const all = await names(gina), anaRows = await names(ana), biaRows = await names(bia);
    expect(all.map((one) => one.state)).toEqual(["answered", "answered"]);
    expect(all[1]).toMatchObject({ refused: 2 });
    expect(anaRows).toEqual([all[0]]);
    expect(biaRows).toEqual([all[1]]);
    expect(await rows(bruno)).toMatchObject({ status: 403, body: { error: "forbidden" } });
    expect(seen).toMatchObject({ side: "mine", from: { kind: "group", name: "Sales", member: true }, standing: { status: "active" } });
    expect(seen).not.toHaveProperty("lastUsedAt");

    const leaving = await asks(ana, await chat(ana, anas, "Leaving"), "Ana asks and then leaves");
    expect((await leaving.hand("GROUP-REQUEST-THREE: still there?", toInvoices)).status).toBeLessThan(300);
    await turnWith("GROUP-REQUEST-THREE", (one) => !JSON.stringify(one.prompt).includes("then leaves"));
    await ok(owner, "DELETE", `/api/org/units/${sales}/people/${await id(ana)}`);
    await leaving.finish();
    await turnWith("no longer allows");
    expect((await rows(ana)).status).toBe(403);
    const gone = await asks(ana, await chat(ana, anas, "Gone"), "Ana asks after leaving");
    expect((await gone.hand("GROUP-REQUEST-FOUR", toInvoices)).text).toMatch(/No bot with id/);
    await gone.finish();
  }, 240_000);

  // Two groups' bots (L10): Sam answers for Buying, Rita for Stocking, and the groups are kept apart, so only the link
  // passes. Ana, of Buying, is the person behind the asking bot's turn.
  it("links two groups through their coordinators only, once who leads the asked group says yes", async () => {
    const sam = server.cookieFor([]), rita = server.cookieFor([]);
    const id = async (cookie: string) => ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id;
    const unit = async (name: string) => ((await ok(owner, "POST", "/api/org/units", { name })).unit as { id: string }).id;
    const buying = await unit("Buying"), stocking = await unit("Stocking");
    await ok(owner, "PUT", `/api/org/units/${buying}/people/${await id(sam)}`, { role: "responsible" });
    await ok(owner, "PUT", `/api/org/units/${stocking}/people/${await id(rita)}`, { role: "responsible" });
    await ok(owner, "PUT", `/api/org/units/${buying}/people/${await id(ana)}`, { role: "member" });
    const made = async (name: string, unitId: string) => {
      const bot = ((await ok(owner, "POST", "/api/bots", withOnly({ name }, "teamwork", "files"))).bot as { id: string }).id;
      await ok(owner, "PUT", `/api/bots/${bot}/unit`, { unitId });
      return bot;
    };
    const buyer = await made("Buyer", buying), helper = await made("Helper", buying), keeper = await made("Keeper", stocking);
    await ok(owner, "PUT", `/api/org/units/${buying}/coordinator`, { botId: buyer });
    await ok(owner, "PUT", `/api/org/units/${stocking}/coordinator`, { botId: keeper });
    await ok(owner, "PUT", "/api/org/reach", { reach: "closed" });
    await ok(owner, "PUT", "/api/agent-links/settings", { policy: "owners" });
    const chat = async (cookie: string, botId: string, title: string) => {
      const bot = (await botsOf(cookie)).find((one) => one.id === botId)!;
      return { ...bot, threadId: ((await ok(cookie, "POST", `/api/bots/${bot.id}/tasks`, { title })) as { task: { threadId: string } }).task.threadId };
    };
    const own = async (cookie: string, title: string) => chat(cookie, (await dmzBot(cookie)).id, title);
    const toKeeper = { botIds: [keeper] };

    const early = await asks(ana, await chat(ana, buyer, "Early"), "Buyer is asked before the link");
    expect((await early.hand("BOTS-REQUEST-ZERO", toKeeper)).status).toBeGreaterThanOrEqual(400);
    await early.finish();

    const inviting = await asks(sam, await own(sam, "Invite"), "Link Buying to Stocking");
    const invited = await inviting.link({ action: "invite", from_group: "Buying", with: "Stocking" });
    expect(invited.status, invited.text).toBe(200);
    const linkId = /text":"([\w-]+):/.exec(invited.text)![1]!;
    await inviting.finish();

    const accepting = await asks(rita, await own(rita, "Accept"), "Accept Buying");
    const accepted = await accepting.link({ action: "accept", link: linkId });
    expect(accepted.status, accepted.text).toBe(200);
    await accepting.finish();

    const plain = await asks(ana, await chat(ana, helper, "Plain"), "Helper asks Keeper");
    expect((await plain.hand("BOTS-REQUEST-ONE", toKeeper)).status).toBeGreaterThanOrEqual(400);
    await plain.finish();

    const leading = await asks(ana, await chat(ana, buyer, "Leading"), "Ana has Keeper counted");
    const handed = await leading.hand("BOTS-REQUEST-TWO: how many?", toKeeper);
    expect(handed.status, handed.text).toBeLessThan(300);
    await turnWith("BOTS-REQUEST-TWO", (one) => !JSON.stringify(one.prompt).includes("Ana has Keeper counted"));
    await leading.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("BOTS-REQUEST-TWO"));

    // The web (L10b). The responsibles of the two groups read what was asked and answered; nobody else does, and the
    // refusal does not say whether there is such a link.
    const view = async (cookie: string, id: string) => ((await ok(cookie, "GET", "/api/agent-links")).links as ({ id: string } & Record<string, unknown>)[]).find((one) => one.id === id);
    const read = (cookie: string, id: string) => server.answer("GET", `/api/agent-links/${id}/exchange`, cookie);
    for (const cookie of [sam, rita]) {
      await vi.waitFor(async () => {
        const answer = await read(cookie, linkId);
        expect(answer.status, JSON.stringify(answer.body)).toBe(200);
        expect(answer.body.entries).toEqual([{ at: expect.any(Number), request: "@Keeper BOTS-REQUEST-TWO: how many?", answer: expect.stringContaining("reply to:") }]);
      }, { timeout: 40_000, interval: 200 });
    }
    // Paused while the asked bot works: what it writes never reaches who asked, so nobody reads it as an answer.
    const cut = await asks(ana, await chat(ana, buyer, "Cut"), "Ana has Keeper counted again");
    expect((await cut.hand("BOTS-REQUEST-THREE: and tomorrow?", toKeeper)).status).toBeLessThan(300);
    await turnWith("BOTS-REQUEST-THREE", (one) => !JSON.stringify(one.prompt).includes("counted again"));
    expect((await server.answer("POST", `/api/agent-links/${linkId}/pause`, rita, {}, {})).status).toBe(200);
    await cut.finish();
    await turnWith("no longer allows this", (one) => JSON.stringify(one.prompt).includes("Keeper"));
    const after = (await read(sam, linkId)).body.entries as { request: string; answer?: string }[];
    expect(after.at(-1)).toEqual({ at: expect.any(Number), request: "@Keeper BOTS-REQUEST-THREE: and tomorrow?" });
    expect(after[0]!.answer).toContain("reply to:");
    expect((await server.answer("POST", `/api/agent-links/${linkId}/resume`, rita, {}, {})).status).toBe(200);

    const nothing = await read(ana, "nothing-there");
    for (const cookie of [ana, owner]) expect(await read(cookie, linkId)).toMatchObject({ status: nothing.status, body: nothing.body });
    expect(nothing.status).toBe(403);
    expect(await view(sam, linkId)).toMatchObject({ exchange: true, actions: ["limit", "pause", "end"], from: { groupId: buying, scope: "bots-coordinator" } });
    expect(await view(owner, linkId)).not.toHaveProperty("exchange");
    expect((await view(ana, linkId))?.actions).toBeUndefined();

    const post = (cookie: string, path: string, body: unknown = {}) => server.answer("POST", `/api/agent-links${path}`, cookie, {}, body);
    expect((await post(ana, `/${linkId}/limit`, { rounds: 2 })).status).toBe(403);
    expect((await post(sam, `/${linkId}/limit`, { rounds: 2 })).status).toBe(200);
    expect(await view(sam, linkId)).toMatchObject({ rounds: 2 });
    expect((await post(rita, `/${linkId}/end`)).status).toBe(200);

    // Combined again on the web: who leads the asking group asks, who leads the asked one accepts.
    const both = { fromGroup: buying, toGroup: stocking };
    expect((await post(ana, "", both)).status).toBe(403);
    expect((await post(sam, "", { fromGroup: buying, toGroup: "no-such-group" })).status).toBe(403);
    expect((await post(sam, "", { ...both, allBots: true })).status).toBe(200);
    expect((await post(sam, "", { ...both, allBots: true })).status).toBe(409);
    const again = ((await ok(rita, "GET", "/api/agent-links")).links as { id: string; standing: unknown; actions?: string[]; to: { scope?: string } }[]).find((one) => one.to.scope === "bots-all")!;
    expect(again).toMatchObject({ standing: { status: "pending" }, actions: ["accept", "limit", "pause", "end"] });
    expect((await post(sam, `/${again.id}/accept`)).status).toBe(403);
    expect((await post(rita, `/${again.id}/accept`)).status).toBe(200);
    expect(await view(sam, again.id)).toMatchObject({ standing: { status: "active" } });

    // Between people's agents no route combines anything, whoever asks and however the installation approves.
    await ok(owner, "PUT", "/api/agent-links/settings", { policy: "admin" });
    setLink({ id: "people-web", from: { kind: "person", id: ids.bruno }, to: { kind: "person", id: ids.ana }, requestedBy: ids.bruno, state: "pending", grantedBy: null });
    for (const [cookie, action, body] of [[bruno, "accept", {}], [ana, "accept", {}], [owner, "approve", {}], [bruno, "limit", { rounds: 2 }], [owner, "limit", { rounds: 2 }]] as const) {
      expect((await post(cookie, `/people-web/${action}`, body)).status, `${action}`).toBe(403);
    }
    expect((await view(bruno, "people-web"))?.actions).toBeUndefined();
    expect((await view(owner, "people-web"))?.actions).toBeUndefined();
    await ok(owner, "PUT", "/api/agent-links/settings", { policy: "owners" });
  }, 240_000);

  // Who may ask a shared bot, chosen on the web by who manages it (L6h). Lia answers for Legal and manages the bot under
  // it; Mia made a shared bot of her own, manages no group and is in none, so she is shown no other person.
  it("lets who manages a shared bot choose who asks it, among what they already see, and tells the person", async () => {
    const lia = server.cookieFor([]), mia = server.cookieFor(["bots.create"]);
    const id = async (cookie: string) => ((await ok(cookie, "GET", "/api/identity/me")).person as { id: string }).id;
    const unit = async (name: string) => ((await ok(owner, "POST", "/api/org/units", { name })).unit as { id: string }).id;
    const legal = await unit("Legal"), field = await unit("Field");
    await ok(owner, "PUT", `/api/org/units/${legal}/people/${await id(lia)}`, { role: "responsible" });
    await ok(owner, "PUT", `/api/org/units/${field}/people/${ids.bruno}`, { role: "member" });
    const clerk = ((await ok(owner, "POST", "/api/bots", withOnly({ name: "Clerk" }, "teamwork", "files"))).bot as { id: string }).id;
    await ok(owner, "PUT", `/api/bots/${clerk}/unit`, { unitId: legal });

    const desk = ((await ok(mia, "POST", "/api/bots", withOnly({ name: "Front desk" }, "teamwork", "files"))).bot as { id: string }).id;
    type Named = { id: string; name: string };
    const askers = (cookie: string, botId: string) => server.answer("GET", `/api/agent-links/askers/${botId}`, cookie);
    // Condition: nothing in the list that the viewer does not already see.
    for (const [cookie, mine] of [[lia, clerk], [mia, desk]] as const) {
      const answer = await askers(cookie, mine);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      const offered = answer.body as { groups: Named[]; bots: Named[]; people: Named[] };
      const org = (await ok(cookie, "GET", "/api/org")) as { units: { id: string; people?: Named[] }[]; candidates?: Named[] };
      const seenPeople = new Set([...(org.candidates ?? []), ...org.units.flatMap((one) => one.people ?? [])].map((one) => one.id));
      const seenBots = new Set((await botsOf(cookie)).filter((bot) => !bot.defaultBot).map((bot) => bot.id));
      expect(offered.people.filter((one) => !seenPeople.has(one.id))).toEqual([]);
      expect(offered.bots.filter((one) => !seenBots.has(one.id) || one.id === mine)).toEqual([]);
      expect(offered.groups.map((one) => one.id).sort()).toEqual(org.units.map((one) => one.id).sort());
    }
    expect(((await askers(mia, desk)).body as { people: Named[] }).people.map((one) => one.id)).not.toContain(ids.bruno);
    expect((await askers(mia, clerk)).status).toBe(403);
    expect(((await askers(lia, clerk)).body as { people: Named[] }).people.map((one) => one.id)).toContain(ids.bruno);
    const refused = await askers(lia, "no-such-bot");
    expect(refused.status).toBe(403);
    for (const [cookie, bot] of [[lia, brunos.id], [bruno, clerk], [owner, brunos.id]] as const) expect(await askers(cookie, bot)).toMatchObject({ status: 403, body: refused.body });

    const post = (cookie: string, body: unknown) => server.answer("POST", "/api/agent-links", cookie, {}, body);
    const theirs = { toBot: clerk, from: { kind: "person", id: ids.bruno } };
    expect((await post(bruno, theirs)).status).toBe(403);
    // Someone the list does not offer is refused like someone who does not exist, and no person's agent is ever asked.
    expect((await post(mia, { ...theirs, toBot: desk })).status).toBe(403);
    for (const cookie of [lia, owner, bruno]) expect((await post(cookie, { toBot: brunos.id, from: { kind: "person", id: ids.ana } })).status).toBe(403);

    const asking = async (title: string) => {
      const own = await dmzBot(bruno);
      return { ...own, threadId: ((await ok(bruno, "POST", `/api/bots/${own.id}/tasks`, { title })) as { task: { threadId: string } }).task.threadId };
    };
    const early = await asks(bruno, await asking("Too early"), "Bruno asks Clerk too early");
    expect((await early.hand("ASKER-ZERO", { botIds: [clerk] })).text).toMatch(/No bot with id/);
    await early.finish();

    const reachingBack = async (words: string) => {
      const clerks = (await botsOf(lia)).find((bot) => bot.id === clerk)!;
      const turn = await asks(lia, { ...clerks, threadId: ((await ok(lia, "POST", `/api/bots/${clerk}/tasks`, { title: words })) as { task: { threadId: string } }).task.threadId }, words);
      const got = { listed: (await turn.list()).text.includes(brunos.id), handed: await turn.hand("ASKER-BACK", { botIds: [brunos.id] }) };
      await turn.finish();
      return got;
    };
    const before = await reachingBack("Clerk tries Bruno's agent");
    expect(before).toMatchObject({ listed: false });
    expect(before.handed.status).toBeGreaterThanOrEqual(400);

    expect((await post(lia, theirs)).status).toBe(200);
    expect((await post(lia, theirs)).status).toBe(409);
    expect(await messages(bruno, brunos.threadId)).toContain("Clerk");
    const now = await asks(bruno, await asking("Now"), "Bruno asks Clerk now");
    const handed = await now.hand("ASKER-ONE: hello", { botIds: [clerk] });
    expect(handed.status, handed.text).toBeLessThan(300);
    await turnWith("ASKER-ONE", (one) => !JSON.stringify(one.prompt).includes("Bruno asks Clerk"));
    await now.finish();
    await turnWith("reply to:", (one) => JSON.stringify(one.prompt).includes("ASKER-ONE"));

    // Being let ask opens nothing of the person: the shared bot reaches their agent no more than before.
    expect(await reachingBack("Clerk tries Bruno's agent again")).toEqual(before);

    const link = ((await ok(lia, "GET", "/api/agent-links")).links as { id: string; actions?: string[]; to: { botId?: string } }[]).find((one) => one.to.botId === clerk)!;
    expect(link.actions).toContain("end");
    expect((await server.answer("POST", `/api/agent-links/${link.id}/end`, lia, {}, {})).status).toBe(200);
    const after = await asks(bruno, await asking("After"), "Bruno asks Clerk after");
    expect((await after.hand("ASKER-TWO", { botIds: [clerk] })).text).toMatch(/No bot with id/);
    await after.finish();
  }, 240_000);
});
