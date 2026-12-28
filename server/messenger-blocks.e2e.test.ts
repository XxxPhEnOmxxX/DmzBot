// Who asks for no more messages, who an admin blocks and who is forgotten, on a real server with a fake engine and the
// simulated service. The channel is made, connected and looked after by the web alone.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { LineDetail, LineView } from "../shared/work-lines.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 90_000, interval: 150 };
const quiet = () => new Promise((resolve) => setTimeout(resolve, 2_000));
type Contact = { id: string; lastAt: number; name: string | null; blocked: string[]; linked: boolean };

/** The files that hold any of these words, but for what the fakes of this test keep. */
const holding = (dataDir: string, words: string[]) => readdirSync(dataDir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name))
  .filter((path) => { const text = readFileSync(path, "latin1"); return words.some((word) => text.includes(word)); }).map((path) => path.slice(dataDir.length + 1));

describe("whoever is not to be written to", () => {
  let folder: string, server: IdentityServer, owner: string, member: string, bot: string, channel = "", revision = 0;
  const at = (name: string) => join(folder, name);
  const writes = (from: string, text: string) => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: from, kind: "direct" }, from: { id: from, name: `Name of ${from}` }, text };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news })}\n`);
  };
  const out = (to: string): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [])
    .map((line) => JSON.parse(line) as { conversation: string; text: string }).filter((one) => one.conversation === to).map(({ text }) => text);
  const ok = async (method: string, path: string, body?: unknown, cookie = owner) => {
    const answer = (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  /** Says yes to what the preview asks. */
  const studio = async (operation: object) => {
    const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] });
    return await ok("POST", "/api/studio/apply", { operations: [operation], mark });
  };
  const contact = async (who: string) => ((await ok("GET", `/api/messengers/${channel}/contacts`)).contacts as Contact[]).find(({ name }) => name === `Name of ${who}`);
  const act = async (who: string, what: "block" | "unblock") => await ok("POST", `/api/messengers/${channel}/contacts/${(await contact(who))!.id}/${what}`, {});
  const lines = async () => ((await ok("GET", `/api/bots/${bot}/lines`)).lines as LineView[]).filter(({ origin }) => origin === "contact");
  const detail = async (line: string) => await ok("GET", `/api/bots/${bot}/lines/${line}`) as LineDetail;
  const everything = async (line: string) => JSON.stringify(await Promise.all((await detail(line)).sessions.map(({ thread }) => ok("GET", `/api/bots/${bot}/lines/${line}?session=${thread}`))));
  const lineWith = async (words: string) => { for (const { id } of await lines()) if ((await everything(id)).includes(words)) return id; return null; };
  const events = () => server.database((db) => db.prepare("SELECT event, details FROM audit WHERE event LIKE 'agents.messenger-contact-%' ORDER BY seq").all().map((row) => ({ ...row })));

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-blocks-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "plum price": "Plums are ten.", "once more": "Still ten.", "hold-": "Held.", "from ana": "Hello, Ana." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    owner = server.ownerCookie();
    member = server.cookieFor(["bots.create"]);
    bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot.id;
    const { email } = (await ok("GET", "/api/identity/me")).person, people = (await ok("GET", "/api/team/people")).people as { key: string; email: string }[];
    await ok("PUT", `/api/bots/${bot}/operators`, { operators: [`person:${people.find((one) => one.email === email)!.key}`] });
  }, 240_000);
  afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

  it("write by a channel made in the Studio and connected on its own page", async () => {
    await studio({ op: "add_channel", kind: "simulated", name: "Office", place: { at: "company" }, bot: { bot } });
    const made = (await ok("GET", "/api/messengers")).channels as Array<{ id: string; revision: number; links: { id: string }[] }>;
    expect(made).toHaveLength(1);
    ({ id: channel, revision } = made[0]!);
    await studio({ op: "change_link", channel, revision, link: made[0]!.links[0]!.id, permissions: ["reply-direct"], strangers: true, mandate: { classes: [], native: "refused", outside: "wait" } });
    revision = (await ok("GET", `/api/messengers/${channel}`)).revision;
    await ok("POST", `/api/messengers/${channel}/connect`, { revision, fields: {} });
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state).toBe("on"); }, WAIT);
    expect((await ok("GET", "/api/studio")).nodes.filter(({ kind }: { kind: string }) => kind === "channel")).toEqual([expect.objectContaining({ name: "Office", state: "on" })]);
    writes("lia", "plum price? LIA-SECRET");
    await vi.waitFor(() => { expect(out("lia"), server.output().slice(-2_000)).toEqual(["Plums are ten."]); }, WAIT);
    expect(await contact("lia")).toMatchObject({ blocked: [], linked: false });
    expect((await server.answer("POST", `/api/messengers/${channel}/contacts/${(await contact("lia"))!.id}/block`, member, {}, {})).status).toBeGreaterThanOrEqual(403);
  }, 240_000);

  it("are told beforehand, through the bot, that files do not go there", () => {
    expect(readFileSync(server.dumpPath, "utf8")).toContain("which cannot show tables or cards or attachments");
  });

  it("asks for no more: the work under way ends, one confirmation leaves, and they are answered when they write again", async () => {
    const had = out("lia").length, line = (await lineWith("LIA-SECRET"))!;
    rmSync(server.dumpPath, { force: true });
    writes("lia", "hold-on, please");
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8")).toContain("hold-on"); }, WAIT);
    writes("lia", "Parar.");
    await vi.waitFor(() => { expect(out("lia").length, server.output().slice(-2_000)).toBeGreaterThan(had); }, WAIT);
    await quiet();
    expect(out("lia").slice(had)).toEqual([expect.stringContaining("no bot writes to you first")]);
    expect((await contact("lia"))!.blocked).toEqual(["asked"]);
    expect((await detail(line)).sessions.map(({ endedAt }) => endedAt === null)).toEqual([false]);
    writes("lia", "once more, the price");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toBe("Still ten."); }, WAIT);
    expect((await detail(line)).sessions, "another session of the same line").toHaveLength(2);
    writes("lia", "voltar");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toMatch(/get messages here again/); }, WAIT);
    expect((await contact("lia"))!.blocked).toEqual([]);
  }, 240_000);

  it("is cut both ways by an admin, also over a restart, until let again", async () => {
    await act("lia", "block");
    const had = out("lia").length, line = (await lineWith("LIA-SECRET"))!, sessions = (await detail(line)).sessions.length;
    expect((await detail(line)).sessions.every(({ endedAt }) => endedAt !== null)).toBe(true);
    writes("lia", "plum price while blocked");
    await quiet();
    await server.restart();
    const sent = Date.now();
    writes("lia", "plum price while blocked still");
    await vi.waitFor(async () => { expect((await contact("lia"))!.lastAt).toBeGreaterThanOrEqual(sent); }, WAIT);
    await quiet();
    expect([out("lia").length, (await detail(line)).sessions.length]).toEqual([had, sessions]);
    await act("lia", "unblock");
    writes("lia", "plum price at last");
    await vi.waitFor(() => { expect(out("lia").at(-1)).toBe("Plums are ten."); }, WAIT);
    expect(await everything(line)).not.toContain("while blocked");
  }, 240_000);

  it("is forgotten whole but for the block, which still holds when they write again, as someone new once it is lifted", async () => {
    writes("rui", "plum price for RUI-SECRET");
    await vi.waitFor(() => { expect(out("rui")).toEqual(["Plums are ten."]); }, WAIT);
    const line = (await lineWith("LIA-SECRET"))!, threads = (await detail(line)).sessions.map(({ thread }) => thread), { id } = (await contact("lia"))!, dataDir = join(server.dumpPath, "..");
    const bot = readdirSync(join(dataDir, "task-workspaces")).find((one) => existsSync(join(dataDir, "task-workspaces", one, threads.at(-1)!)))!;
    writeFileSync(join(dataDir, "task-workspaces", bot, threads.at(-1)!, "quote.txt"), "made for lia");
    await act("lia", "block");
    const had = out("lia").length;
    await ok("DELETE", `/api/messengers/${channel}/contacts/${id}`);
    expect(await contact("lia")).toBeUndefined();
    expect((await server.answer("DELETE", `/api/messengers/${channel}/contacts/${id}`, owner)).status).toBe(404);
    for (const thread of threads) expect((await server.answer("GET", `/api/threads/${thread}/messages`, owner)).status).toBe(404);
    await vi.waitFor(async () => { expect(await lineWith("LIA-SECRET")).toBeNull(); }, WAIT);
    expect(await lineWith("RUI-SECRET")).not.toBeNull();
    await vi.waitFor(() => {
      // The list of a conversation's links to skills outlives any deleted one.
      const names = readdirSync(dataDir, { recursive: true }).map(String).filter((name) => !/^skill-state[\\/]/.test(name));
      expect(names.filter((name) => name.endsWith("quote.txt"))).toEqual([]);
      for (const key of [line, ...threads]) expect(names.filter((name) => name.includes(key)), key).toEqual([]);
    }, WAIT);
    // Those two do not overwrite what is deleted, and runtime.db keeps the record of each turn's work for a time.
    await vi.waitFor(() => { expect(holding(dataDir, ["LIA-SECRET", "Name of lia", "made for lia"]).filter((name) => !/^(?:messages|runtime)\.db/.test(name))).toEqual([]); }, WAIT);
    const db = new DatabaseSync(join(dataDir, "messengers.db"), { readOnly: true });
    try { expect(db.prepare("SELECT count(*) AS n FROM conversations").get()!.n).toBe(1); } finally { db.close(); }
    writes("lia", "plum price still blocked");
    await vi.waitFor(async () => { expect((await contact("lia"))?.blocked).toEqual(["admin"]); }, WAIT);
    await quiet();
    expect(out("lia")).toHaveLength(had);
    await act("lia", "unblock");
    writes("lia", "plum price as someone new");
    await vi.waitFor(() => { expect(out("lia").slice(had).at(-1)).toBe("Plums are ten."); }, WAIT);
    expect((await contact("lia"))!.id).not.toBe(id);
    expect((await detail((await lineWith("as someone new"))!)).sessions).toHaveLength(1);
  }, 240_000);

  it("is written down for the admins with the channel, and never by name", () => {
    expect(events().map(({ event }) => event)).toEqual(["blocked", "unblocked", "blocked", "forgotten", "unblocked"].map((what) => `agents.messenger-contact-${what}`));
    for (const { details } of events()) expect(JSON.parse(String(details))).toEqual({ channel: "Office", channelId: channel });
    expect(server.output()).not.toMatch(/LIA-SECRET|Name of lia/);
  });

  it("someone linked stops the bot's work with the word, and asks for no more with it once nothing runs", async () => {
    await server.restart((dataDir) => server.database((db) => {
      const seal = readSeal(dataDir)!, row = randomUUID(), id = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id);
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)").run(row, "simulated", seal.refOf("simulated", "ana"), id, sealSender(seal, "person", row, { id: "ana" }), id, Date.now());
    }));
    writes("ana", "from ana");
    await vi.waitFor(() => { expect(out("ana"), server.output().slice(-2_000)).toEqual(["Hello, Ana."]); }, WAIT);
    rmSync(server.dumpPath, { force: true });
    writes("ana", "hold-this for ana");
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8")).toContain("hold-this"); }, WAIT);
    writes("ana", "parar");
    await vi.waitFor(() => { expect(out("ana").at(-1)).toMatch(/I stopped\..*send STOP/); }, WAIT);
    await quiet();
    expect([out("ana").length, (await contact("ana"))!.blocked]).toEqual([2, []]);
    writes("ana", "parar");
    await vi.waitFor(() => { expect(out("ana").at(-1)).toMatch(/no bot writes to you first/); }, WAIT);
    expect((await contact("ana"))!.blocked).toEqual(["asked"]);
  }, 240_000);
});
