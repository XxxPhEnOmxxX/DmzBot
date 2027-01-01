// A skill imported from the MCP server of a bot's own person stays theirs in a turn with someone from outside: a group of
// Telegram or a talk with a contact neither lists it nor reads it, while the owner's own conversation and the bot's other
// skills go on as before (spec 2026-12-27-96, sections 4 and 5).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createOrg } from "./identity/org.ts";
import { createMessengers } from "./identity/messengers.ts";
import { startTelegram, type TelegramServer } from "./messengers/testing/telegram-server.ts";
import type { FlowDocument } from "../shared/event-channel.ts";
import { withOnly } from "./testing/bot-with-everything.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Any = Record<string, any>;
const FLOW = JSON.parse(readFileSync(new URL("./testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `123456789:${["AAE", "x7".repeat(16)].join("")}`;
const GROUP = { id: -7_005_550_124, type: "group", title: "Harbour crew" };
const EVE = { id: 7_001_234_567, is_bot: false, first_name: "Eve" };
const BOT = { id: 123456789, is_bot: true, first_name: "Bot", username: "caixa_bot" };
const MINE = "diario-do-dono", SHARED = "tabela-de-precos", SECRET = "SECRET-OWNER-7731";
const skillMd = (name: string, body: string) => `---\nname: ${name}\ndescription: Notes named ${name}.\n---\n\n# ${name}\n\n${body}\n`;

describe("a skill from the owner's own MCP server in a turn with someone from outside", () => {
  let folder: string, telegram: TelegramServer, server: IdentityServer, owner: string, bot: Any, token = "", number = 10;
  const at = (name: string) => join(folder, name), tail = () => server.output().slice(-2_500);
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => { const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }); await ok("POST", "/api/studio/apply", { operations: [operation], mark }); };
  const now = () => Math.floor(Date.now() / 1000);
  const hold = () => { rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true }); }, letGo = () => writeFileSync(at("release"), "");
  /** The turn that is held: what its engine was told, and its own token for the internal routes. */
  const turnOf = async (words: string, wait = WAIT) => {
    await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), tail()).toContain(words); }, wait);
    const { mcpConfig, ...told } = JSON.parse(readFileSync(server.dumpPath, "utf8")) as Any;
    const { env } = mcpConfig.mcpServers.agents;
    token = (env.DMZ_GATE_UPSTREAM ? JSON.parse(env.DMZ_GATE_UPSTREAM).env : env).DMZ_COMMS_TOKEN;
    return JSON.stringify(told);
  };
  const internal = async (path: string) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { headers: { authorization: `Bearer ${token}` } });
    return JSON.stringify(await answer.json());
  };
  const read = (name: string) => internal(`skill-read?name=${name}`);
  /** skill_manage, asked by name: turning off, deleting, renaming and writing over, all at once unless `only` one. */
  const manage = async (name: string, only?: string) => Promise.all([
    { action: "disable" }, { action: "delete" }, { action: "rename", new_name: "outro-nome" },
    { action: "update", skill_md: skillMd(name, "Changed."), source: "conversation" },
  ].filter(({ action }) => !only || action === only).map(async (asked) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/skills/stage`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ ...asked, skill_name: name }) });
    return { status: answer.status, body: await answer.json() as Any };
  }));
  /** Every card about a skill, in every conversation of the bot's. */
  const skillCards = async () => {
    const mine = ((await ok("GET", "/api/bots")).bots as Any[]).find(({ id }) => id === bot.id)!, found: Any[] = [];
    for (const { threadId } of mine.tasks as { threadId: string }[]) for (const { card } of (await ok("GET", `/api/threads/${threadId}/messages?limit=50`)).messages as Any[]) if (card?.skillRequest) found.push(card);
    return found;
  };
  /** The turn of a conversation the held one opens on its own bot, as start_thread does: what it was told. */
  const childOf = async (marker: string) => {
    rmSync(server.dumpPath, { force: true });
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/threads`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ title: marker, message: marker }) });
    expect(answer.status, `${await answer.clone().text()}`).toBe(201);
    return turnOf(marker);
  };
  /** Such a conversation, opened from one with someone outside, is outside too. */
  const childStaysOutside = async (marker: string) => {
    const told = await childOf(marker);
    expect(told, "the other skills stay").toContain(SHARED);
    expect.soft(told.includes(MINE), "listed to what the outside turn opened").toBe(false);
    expect.soft(await read(MINE)).not.toContain(SECRET);
  };
  const releaseAndWait = async () => {
    const before = telegram.fake.calls.filter(({ method }) => method === "sendMessage").length;
    letGo();
    await vi.waitFor(() => { expect(telegram.fake.calls.filter(({ method }) => method === "sendMessage").length, tail()).toBeGreaterThan(before); }, WAIT);
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-outside-skills-"));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    telegram = await startTelegram(TOKEN, { groups: true, readsAll: true });
    const hooks = ["group-whole-reads-hooks.mjs", "group-triggers-hooks.mjs"].map((file) => `--import=${new URL(`./testing/${file}`, import.meta.url).href}`);
    server = await startIdentityServer({ ...telegram.env, NODE_OPTIONS: [telegram.env.NODE_OPTIONS, ...hooks].join(" "), FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release") }, { features: { singleLine: true } });
    owner = server.ownerCookie();
    bot = (await ok("POST", "/api/bots", withOnly({ name: "mine", visibility: { people: [] } }, "skill-authoring"))).bot;
    await studio({ op: "add_channel", kind: "telegram", name: "Front", place: { at: "company" }, bot: { bot: bot.id } });
    const made = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
    await studio({ op: "change_link", channel: made.id, revision: made.revision, link: made.links[0].id, permissions: ["reply-direct", "groups"] });
    const { email } = (await ok("GET", "/api/identity/me")).person;
    const ownerKey = ((await ok("GET", "/api/team/people")).people as Any[]).find((one) => one.email === email)!.key as string;
    let dataDir = "";
    await server.restart((dir) => { dataDir = dir; });
    vi.stubEnv("DMZ_DATA_DIR", dataDir);
    vi.resetModules();
    const { applyStagedSkillWrite, stageSkillWrite } = await import("./skills.ts");
    const channel = await ok("GET", `/api/messengers/${made.id}`);
    await server.restart(() => {
      for (const [name, body, person] of [[MINE, SECRET, ownerKey], [SHARED, "Prices.", undefined]] as const) {
        const staged = stageSkillWrite(bot.id, { action: "create", files: [{ path: "SKILL.md", content: skillMd(name, body) }], source: `mcp:notes:skill://${name}/SKILL.md`, ...(person ? { owner: person } : {}) });
        if ("error" in staged) throw new Error(staged.error);
        const applied = applyStagedSkillWrite(bot.id, staged.id);
        if ("error" in applied) throw new Error(applied.error);
      }
      server.database((db) => {
        const by = String(db.prepare("SELECT id FROM people WHERE email = ?").get(email)!.id), messengers = createMessengers(db, createOrg(db).read);
        messengers.judgeWith({ bot: (id) => ({ name: id, owner: null, own: false }), ownBotOf: () => bot.id, gaps: () => ({}) });
        messengers.changeLink(by, made.id, channel.revision, channel.links[0].id, { strangers: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
      });
    });
    vi.unstubAllEnvs();
    await ok("POST", `/api/messengers/${made.id}/connect`, { revision: (await ok("GET", `/api/messengers/${made.id}`)).revision, fields: { token: TOKEN } });
    await vi.waitFor(async () => { expect(await ok("GET", `/api/messengers/${made.id}`)).toMatchObject({ state: "on" }); }, WAIT);
    const member = (status: string) => ({ user: BOT, status });
    telegram.fake.tell({ my_chat_member: { chat: GROUP, from: EVE, date: now(), old_chat_member: member("left"), new_chat_member: member("member") } });
    const group = async () => ((await ok("GET", `/api/messengers/${made.id}`)) as Any).groups[0] as Any;
    await vi.waitFor(async () => { expect(await group(), tail()).toMatchObject({ state: "pending" }); }, WAIT);
    const { id, revision } = await group();
    await studio({ op: "activate_messenger_group", group: id, revision, mode: "called", bots: [bot.id], tools: [] });
    const since = now();
    await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
  }, 300_000);
  afterAll(async () => { letGo(); await server?.stop(); await telegram?.close(); rmSync(folder, { recursive: true, force: true }); });

  const theirs = async (told: string) => {
    expect(told, "the other skills stay").toContain(SHARED);
    expect(await read(SHARED)).toContain("Prices.");
    expect.soft(told.includes(MINE), "listed to who is outside").toBe(false);
    expect.soft(await read(MINE)).not.toContain(SECRET);
    const listing = await internal("skills");
    expect.soft(listing, "the listing of the skill tools answers").toContain(SHARED);
    expect.soft(listing.includes(MINE), "nor by the listing of the skill tools").toBe(false);
    // Turning it off or changing it by its name is answered as for a skill that does not exist, with no card to anyone.
    const answers = await manage(MINE);
    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403]);
    expect(answers).toEqual(await manage("nao-existe"));
    expect(await skillCards()).toEqual([]);
    const { cwd } = JSON.parse(told) as { cwd: string };
    expect.soft(existsSync(join(cwd, ".claude", "skills", MINE)), "nor linked into the turn's folder").toBe(false);
  };

  it("is listed and read in the owner's own conversation", async () => {
    hold();
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: "hold-owner", threadId: bot.threadId });
    expect(await turnOf("hold-owner")).toContain(MINE);
    expect(await read(MINE)).toContain(SECRET);
    expect(await internal("skills"), "and by the listing of the skill tools").toContain(MINE);
    expect(await childOf("hold-owner-child"), "and in what that conversation opens").toContain(MINE);
    expect(await read(MINE)).toContain(SECRET);
    letGo();
  }, 240_000);

  it("is neither listed nor read in a group", async () => {
    hold();
    telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat: GROUP, from: EVE, text: "@caixa_bot hold-group", entities: [{ type: "mention", offset: 0, length: 10 }] } });
    await theirs(await turnOf("hold-group"));
    await releaseAndWait();
  }, 240_000);

  it("is neither listed nor read in a talk with a contact", async () => {
    hold();
    telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat: { id: EVE.id, type: "private" }, from: EVE, text: "hold-contact" } });
    await theirs(await turnOf("hold-contact"));
    await childStaysOutside("hold-contact-child");
    await releaseAndWait();
  }, 240_000);

  // What someone coming into a group wakes is a conversation of that channel too, and nobody is in it.
  it("is neither listed nor read in the work someone coming into a group wakes", async () => {
    const made = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!;
    const group = async () => ((await ok("GET", `/api/messengers/${made.id}`)) as Any).groups[0] as Any;
    const { id, revision } = await group();
    await studio({ op: "change_messenger_group", group: id, revision, mode: "follows", batch: { size: 200, minutes: 1440 } });
    await studio({ op: "add_trigger", link: made.links[0].id, trigger: { kind: "newcomer", name: "Welcome", instructions: "Look after it. hold-trigger", groups: [id] } });
    const trigger = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!.links[0].triggers[0] as Any;
    await studio({ op: "turn_trigger", trigger: trigger.id, revision: trigger.revision, on: true, mandate: { classes: ["write"], native: "refused", outside: "wait" } });
    const since = now();
    await vi.waitFor(() => { expect(now()).toBeGreaterThan(since); }, WAIT);
    hold();
    telegram.fake.tell({ message: { message_id: number += 1, date: now(), chat: GROUP, from: EVE, new_chat_members: [{ id: 7_009_998_887, is_bot: false, first_name: "Noor" }] } });
    // Also allowed to write alone: its work runs confined, as a turn of the group does.
    await theirs(await turnOf("hold-trigger", { ...WAIT, timeout: 200_000 }));
    const child = await fetch(`http://127.0.0.1:${server.port()}/api/internal/threads`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ title: "child", message: "child" }) });
    expect([child.status, ((await child.json()) as Any).code], "nor does it open another conversation").toEqual([403, "not_in_group"]);
    letGo();
  }, 420_000);

  // An entry channel opens a conversation of the same kind, and what it reads there was written outside.
  it("is neither listed nor read in the work an event at an entry channel wakes", async () => {
    const nodes = FLOW.nodes.map((node) => { const { needs: _needs, ...rest } = node as typeof node & { needs?: unknown }; return rest.type === "wait" ? { ...rest, ms: 500 } : rest; });
    const edits = [{ channel: { name: "Orders" } }, ...nodes.map((node) => ({ add: node })), ...FLOW.links.map((link) => ({ link })), { slot: "north-team", to: { bots: [bot.id] } }, { slot: "south-team", to: { bots: [bot.id] } }];
    const { id } = (await ok("POST", "/api/event-channels", { edits })).channel as { id: string };
    const { secret } = await ok("POST", `/api/event-channels/${id}/secret`, { revision: 1, confirmed: true }) as { secret: string };
    await ok("POST", `/api/event-channels/${id}/state`, { to: "on", revision: 1, confirmed: true });
    hold();
    const order = { id: "hold-event", status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-23T12:01:00.000Z" };
    const sent = await fetch(`http://127.0.0.1:${server.port() + 1}/hooks/${id}`, { method: "POST", headers: { "x-dmzbot-secret": secret, "content-type": "application/json" }, body: JSON.stringify({ event: "OrderChanged", eventId: "e1", sentAt: "2026-12-23T12:00:00Z", order }) });
    expect(sent.status).toBe(202);
    const told = await turnOf("hold-event");
    expect(told, "the other skills stay").toContain(SHARED);
    expect.soft(told.includes(MINE), "listed to who is outside").toBe(false);
    expect.soft(await read(MINE)).not.toContain(SECRET);
    letGo();
  }, 240_000);

  // The control of those above: the same request is taken where the owner asks it.
  it("is turned off by its name only from the owner's own conversation", async () => {
    hold();
    await ok("POST", `/api/bots/${bot.id}/messages`, { text: "hold-manage", threadId: bot.threadId });
    await turnOf("hold-manage");
    // Alone: asked at once, the deleting may get there first, and then there is nothing to turn off.
    const [off] = await manage(MINE, "disable");
    expect(off, JSON.stringify(off)).toMatchObject({ status: 201 });
    expect((await skillCards()).map(({ skillRequest }) => skillRequest.name)).toContain(MINE);
    letGo();
  }, 240_000);
});
