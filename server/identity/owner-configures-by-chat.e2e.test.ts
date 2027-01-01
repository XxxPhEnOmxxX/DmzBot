// An owner without bots.manage configures their own bot, on the screen and by asking it (2026-12-17-32), on the real
// server in server mode; only the engine's plan is scripted.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Bot = { id: string; name: string; threadId: string; createdBy?: string } & Record<string, unknown>;
type Card = { requestId: string; appSettingRequest?: { settingId: string } };

const OPEN = [{ voiceNotes: false }, { voiceNoteEveryReply: true }, { memoryEnabled: false }, { memoryUpkeep: false }, { memoryLearnAboutMe: false },
  { browser: false }, { recordBrowserSteps: true }, { cacheKeepWarm: true }, { helperModel: false }, { parkDirectMessages: true }];
const CLOSED = [{ xResearch: true }, { approvalMode: "full" }, { computer: "local" }, { cwd: "/tmp" }, { autoStartVps: true }];

describe("an owner configuring their own bot, on a server", () => {
  let server: IdentityServer;
  let plans: string, plan: string;
  let owner: string, ana: string, beto: string, manager: string;
  let hers: Bot, second: Bot, his: Bot;

  const make = async (cookie: string, name: string) => (await server.answer("POST", "/api/bots", cookie, {}, withOnly({ name }, "setup", "skill-authoring"))).body.bot as Bot;
  const bot = async (id: string) => ((await server.answer("GET", "/api/bots", owner)).body.bots as Bot[]).find((one) => one.id === id)!;
  const names = async (cookie: string) => ((await server.answer("GET", "/api/bots", cookie)).body.bots as Bot[]).map((one) => one.name);
  const cards = async (cookie: string, threadId: string) =>
    ((await server.answer("GET", `/api/threads/${threadId}/messages`, cookie)).body.messages as Array<{ card?: Card }>).flatMap((line) => (line.card?.appSettingRequest ? [line.card] : []));
  type Turn = { botId: string; evidence?: Array<{ step?: unknown; response: { result: { content: Array<{ text: string }> } } }> };
  const turns = (): Turn[] => existsSync(`${plan}.evidence.jsonl`)
    ? readFileSync(`${plan}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : [];
  const answers = () => turns().flatMap((turn) => turn.evidence ?? []).filter((entry) => entry.step).map((entry) => entry.response.result.content[0]!.text);
  /** One turn in which the bot calls one tool once; the tool's answer. */
  const ask = async (cookie: string, bot: Bot, threadId: string, text: string, call: { tool: string; args: object }) => {
    const before = answers().length;
    // The step goes to the turn that carries this request's own mark, once. Any other turn of the bot (a title, the
    // person's DmzBot trying a failed turn again) runs no step, however many turns came before it. Queued, so a turn
    // still running in the conversation never takes the request in as its own.
    const mark = `[${randomUUID().slice(0, 8)}]`;
    writeFileSync(plan, JSON.stringify({ [bot.id]: { script: [
      { key: mark, match: [mark], steps: [{ tool: call.tool, arguments: call.args }], reply: "Done." },
      { key: "plain", repeat: true, match: [], steps: [], reply: "Done." }] } }));
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text: `${text} ${mark}`, threadId, sendId: randomUUID(), followUp: "queue" });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    await expect.poll(() => answers().length, { timeout: 60_000 }).toBe(before + 1);
    return answers()[before]!;
  };

  const set = (cookie: string, through: Bot, threadId: string, id: string, value: unknown) =>
    ask(cookie, through, threadId, `Change ${id}.`, { tool: "app_settings", args: { action: "set", id, value: typeof value === "string" ? value : JSON.stringify(value) } });

  beforeAll(async () => {
    plans = mkdtempSync(join(tmpdir(), "dmz-owner-chat-plan-"));
    plan = join(plans, "room-plan.json");
    server = await startIdentityServer({ FAKE_CLAUDE_ROOM_PLAN: plan });
    owner = server.ownerCookie();
    ana = server.cookieFor(["bots.create"]);
    beto = server.cookieFor(["bots.create"]);
    manager = server.cookieFor(["bots.manage", "bots.create"]);
    hers = await make(ana, "Ledger");
    second = await make(ana, "Second");
    his = await make(beto, "Other");
    expect((await server.answer("PUT", `/api/bots/${hers.id}/access`, manager, {}, { everyone: "chat", people: {} })).status).toBe(200);
  }, 180_000);
  afterAll(async () => { await server?.stop(); if (plans) await removeTempDir(plans); });

  it("saves the ten settings from the screen, and still refuses the ones that take more", async () => {
    for (const patch of OPEN) expect([patch, (await server.answer("PATCH", `/api/bots/${hers.id}`, ana, {}, patch)).status]).toEqual([patch, 200]);
    for (const patch of CLOSED) expect([patch, (await server.answer("PATCH", `/api/bots/${hers.id}`, ana, {}, patch)).status]).toEqual([patch, 403]);
    // A colleague, even one given the right to edit the bot, is not its owner.
    const beto_ = (await server.answer("GET", "/api/bots", beto)).body.bots as Bot[];
    expect(beto_.length).toBeGreaterThan(0);
    expect((await server.answer("PATCH", `/api/bots/${hers.id}`, beto, {}, { voiceNotes: true })).status).toBe(403);
    expect((await server.answer("PUT", `/api/bots/${hers.id}/access`, manager, {}, { everyone: "chat", people: { [his.createdBy!]: "edit" } })).status).toBe(200);
    expect((await server.answer("PATCH", `/api/bots/${hers.id}`, beto, {}, { voiceNotes: true })).status).toBe(403);
    expect((await server.answer("PUT", `/api/bots/${hers.id}/access`, manager, {}, { everyone: "chat", people: {} })).status).toBe(200);
  }, 60_000);

  it("changes their own bot when the owner asks it, and shows them only their own", async () => {
    expect(await set(ana, hers, hers.threadId, "bots.settings", { botId: hers.id, voiceNotes: true })).toContain("Ledger");
    expect((await bot(hers.id)).voiceNotes).toBe(true);
    await set(ana, hers, hers.threadId, "bots.name", { botId: second.id, name: "Renamed" });
    expect((await bot(second.id)).name).toBe("Renamed");
    const read = await ask(ana, hers, hers.threadId, "What are the names?", { tool: "app_settings", args: { action: "get", id: "bots.name" } });
    expect(read).toContain("Ledger");
    expect(read).not.toContain("Other");
    await set(ana, hers, hers.threadId, "bots.settings", { botIds: "all", speakReplies: true });
    expect((await bot(second.id)).speakReplies).toBe(true);
    expect((await bot(his.id)).speakReplies).not.toBe(true);
  }, 200_000);

  it("refuses the whole request for a field or a bot that is not theirs to change", async () => {
    const before = await bot(hers.id);
    expect(await set(ana, hers, hers.threadId, "bots.settings", { botId: hers.id, voiceNotes: false, xResearch: true })).toContain('Turning on research the company pays for is a person\'s to do, in "Research", under "Capabilities", under "What it can do on its own" on Ledger\'s card in the Studio. Tell the user where.');
    expect(await set(ana, hers, hers.threadId, "bots.settings", { botId: hers.id, computer: "local" })).not.toContain("Done");
    await set(ana, hers, hers.threadId, "bots.approvalModes", { botId: hers.id, mode: "full" });
    await set(ana, hers, hers.threadId, "bots.settings", { botIds: [hers.id, his.id], voiceNotes: false });
    const after = await bot(hers.id);
    expect([after.voiceNotes, after.xResearch, after.approvalMode, after.computer]).toEqual([before.voiceNotes, before.xResearch, before.approvalMode, before.computer]);
    expect((await bot(his.id)).voiceNotes).not.toBe(false);
  }, 200_000);

  it("does not open by asking what who manages the bot closed", async () => {
    expect((await server.answer("PATCH", `/api/bots/${hers.id}`, manager, {}, { voiceNotes: false })).status).toBe(200);
    expect(await set(ana, hers, hers.threadId, "bots.settings", { botId: hers.id, voiceNotes: true })).toContain("voiceNotes");
    expect((await bot(hers.id)).voiceNotes).toBe(false);
    // Closing by asking is theirs, and puts no floor under their own bot.
    await set(ana, hers, hers.threadId, "bots.settings", { botId: hers.id, memoryUpkeep: false });
    expect(await bot(hers.id)).toMatchObject({ memoryUpkeep: false, managerLimits: { voiceNotes: false } });
    expect((await bot(hers.id)).managerLimits).not.toHaveProperty("memoryUpkeep");
    expect((await server.answer("PATCH", `/api/bots/${hers.id}`, manager, {}, { voiceNotes: true })).status).toBe(200);
  }, 150_000);

  it("refuses a colleague who asks the owner's shared bot", async () => {
    const opened = await server.answer("POST", `/api/bots/${hers.id}/tasks`, beto, {}, { title: "Beto" });
    const answer = await set(beto, hers, (opened.body.task as { threadId: string }).threadId, "bots.settings", { botId: hers.id, voiceNotes: false });
    expect(answer).toMatch(/permission/);
    expect((await bot(hers.id)).voiceNotes).toBe(true);
  }, 150_000);

  it("writes the order of whoever asked, a manager's too", async () => {
    const [one, two] = [await make(owner, "Uno"), await make(owner, "Dos")];
    expect((await server.answer("PUT", "/api/bots/order", owner, {}, { botIds: [two.id, one.id] })).status).toBe(200);
    const others = await names(manager);
    await set(owner, one, one.threadId, "bots.order", [one.id, two.id]);
    const mine = await names(owner);
    expect(mine.indexOf("Uno")).toBeLessThan(mine.indexOf("Dos"));
    expect(await names(manager)).toEqual(others);
  }, 150_000);

  it("adds a skill to their own bot when they ask it", async () => {
    expect((await server.answer("PUT", "/api/config", owner, {}, { features: { skillAuthoring: true } })).status).toBe(200);
    const skill = "---\nname: filing\ndescription: Files things.\n---\n\n# Filing\n\nFile it.\n";
    const answer = await ask(ana, hers, hers.threadId, "Learn filing.", { tool: "skill_manage", args: { action: "create", skill_md: skill, source: "conversation" } });
    expect(answer).not.toMatch(/permission/);
  }, 150_000);

  it("changes a saved Skill Burger for whoever saved it, and for nobody else's", async () => {
    const workflow = { version: 1, summary: "Report", args: {}, steps: [
      { id: "s1", kind: "file", label: "Write one", path: "one.txt", content: "one" }, { id: "s2", kind: "file", label: "Write two", path: "two.txt", content: "two" }] };
    const save = (cookie: string, name: string, from: Bot) => server.answer("POST", "/api/skill-burgers", cookie, {}, { workflow, name, botId: from.id });
    expect((await save(ana, "hers-report", hers)).status).toBeLessThan(300);
    expect((await save(beto, "his-report", his)).status).toBeLessThan(300);
    const edit = (name: string) => ask(ana, hers, hers.threadId, `Change ${name}.`, { tool: "workflow_edit", args: { action: "set_when", name, step: "s2", when: { $step: "s1", op: "exists" } } });
    expect(await edit("hers-report")).toContain("Changed the Skill Burger hers-report");
    expect(await edit("his-report")).toContain("can't change a saved Skill Burger");
  }, 150_000);

  it("no longer undoes for someone who stopped being the owner", async () => {
    await set(ana, hers, hers.threadId, "bots.settings", { botId: second.id, voiceNotes: false });
    const card = (await cards(ana, hers.threadId)).at(-1)!;
    expect((await server.answer("PUT", `/api/bots/${second.id}/reports-to`, manager, {}, { person: his.createdBy })).status).toBe(200);
    const undone = await server.answer("POST", `/api/threads/${hers.threadId}/undo`, ana, {}, { requestId: card.requestId });
    expect(undone.status, JSON.stringify(undone.body)).toBeGreaterThanOrEqual(400);
    expect((await bot(second.id)).voiceNotes).toBe(false);
  }, 150_000);
});
