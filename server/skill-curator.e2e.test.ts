// The skill curator on a real server with a fake engine and a clock the test moves (2026-12-27-92): what a bot learned and
// does not use for 30 of its working days leaves its prompt, is still its own, and comes back when the bot reads it.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

// The clock starts in the past and ends today, so that sessions made on the real clock last through the test.
const FIRST_DAY = -40, WAIT = { timeout: hostTimeout(30_000), interval: 50 };
const folder = mkdtempSync(join(tmpdir(), "dmz-curator-days-")), release = join(folder, "release");
let server: IdentityServer, owner: string;
type Bot = { id: string; threadId: string };
type Skill = { name: string; enabled: boolean; archived?: { at: number; workDays: number } };

const goTo = (day: number) => writeFileSync(join(folder, "days"), String(FIRST_DAY + day));
const reads = (name: string) => [{ name: "Read", input: { file_path: `skills/${name}/SKILL.md` }, ok: true, output: "read" }];
const HELD = [{ name: "Bash", input: { command: "sleep" }, hold: true }];

beforeAll(async () => {
  goTo(0);
  server = await startIdentityServer({
    NODE_OPTIONS: `--import=${new URL("./testing/day-clock-hooks.mjs", import.meta.url).href}`, DMZ_TEST_DAYS: folder,
    FAKE_CLAUDE_TOOL_CALLS_FILE: join(folder, "calls.json"), FAKE_CLAUDE_RELEASE: release,
  });
  owner = server.ownerCookie();
}, hostTimeout(180_000));
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = await server.answer(method, path, owner, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body as any;
};
const newBot = async (name: string): Promise<Bot> => {
  const { bot } = await ok("POST", "/api/bots", { name, visibility: "everyone", connections: ["skill-authoring"] });
  await ok("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full" });
  return bot;
};
const busy = async (bot: Bot) => (await ok("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy;
const dump = () => { try { return JSON.parse(readFileSync(server.dumpPath, "utf8")); } catch { return null; } };
/** One turn that makes `calls`, answering the system prompt it was given, once `during` is done and the turn is over. */
async function turn(bot: Bot, calls: unknown[], during?: (at: { url: string; token: string }) => Promise<void>) {
  const text = `Go on ${randomUUID()}`;
  writeFileSync(join(folder, "calls.json"), JSON.stringify(calls));
  await ok("POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId, sendId: randomUUID() });
  await expect.poll(() => JSON.stringify(dump()?.prompt ?? ""), WAIT).toContain(text);
  const given = dump();
  if (during) {
    const env = given.mcpConfig.mcpServers.agents.env;
    await during({ url: env.DMZ_HARNESS_URL, token: env.DMZ_COMMS_TOKEN });
    writeFileSync(release, "");
  }
  await expect.poll(() => busy(bot), WAIT).toBe(false);
  rmSync(release, { force: true });
  return String(given.systemPrompt ?? "");
}
const internal = async (at: { url: string; token: string }, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${at.url}/api/internal/${path}`, { method, headers: { authorization: `Bearer ${at.token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() as any };
};
const learn = (bot: Bot, names: string[]) => turn(bot, HELD, async (at) => {
  for (const name of names) {
    const made = await internal(at, "POST", "skills/stage", { action: "create", source: "conversation", skill_md: `---\nname: ${name}\ndescription: Use for ${name}.\n---\n\n# ${name}\n\nDo it in order.\n` });
    expect([made.status, made.body.state], JSON.stringify(made.body)).toEqual([201, "applied"]);
  }
});
const skills = async (bot: Bot): Promise<Record<string, string>> => Object.fromEntries(((await ok("GET", `/api/bots/${bot.id}/skills`)).skills as Skill[])
  .filter((one) => ["send-invoice", "weekly-recap"].includes(one.name)).map((one) => [one.name, one.archived ? `archived ${one.archived.workDays}` : one.enabled ? "in use" : "off"]));
const hourOver = () => writeFileSync(join(folder, "hour-over"), randomUUID());
/** The unused days the last pass wrote down: a pass that changes nothing else is only seen there. */
const curation = (bot: Bot, name: string) => JSON.parse(readFileSync(join(dirname(server.dumpPath), "skill-state", bot.id, "skill-curator.json"), "utf8")).skills[name];
const idleDays = (bot: Bot, name: string) => curation(bot, name).idleDays;

it("archives what the bot did not use in 30 working days, and gives it back when read", async () => {
  const works = await newBot("Works"), rests = await newBot("Rests");
  await learn(works, ["send-invoice", "weekly-recap", "ruled-recap", "woken-recap", "posted-recap"]);
  await learn(rests, ["weekly-recap"]);
  // What else holds a skill: the rules of every bot, the bulletin of its room, and a channel trigger that wakes this one.
  await ok("POST", "/api/groups", { name: "Desk", memberIds: [works.id], setup: { bulletin: "Close the day with /posted-recap.", defaultResponder: { kind: "mentions" } } });
  await ok("PUT", "/api/config", { everyBotRules: "Each evening, /ruled-recap." });
  server.database((db) => {
    // The server pauses a trigger whose author cannot answer for it.
    const author = String(db.prepare("SELECT id FROM people WHERE profile_id = 'owner'").get()!.id);
    db.prepare("INSERT INTO messenger_channels (id, kind, name, place, created_by, created_at, updated_at) VALUES ('c', 'free', 'Yard', 'company', 'x', 1, 1)").run();
    db.prepare("INSERT INTO messenger_links (id, channel, bot_id, permissions, created_by, created_at, updated_at) VALUES ('l', 'c', ?, '[]', 'x', 1, 1)").run(works.id);
    db.prepare("INSERT INTO messenger_triggers (id, link_id, kind, name, words, per_person, per_group, instructions, created_by, enabled, created_at, updated_at) VALUES ('t', 'l', 'word', 'Orders', '[\"order\"]', 1, 1, 'Run /woken-recap.', ?, 1, 1, 1)").run(author);
  });
  // It can no longer list what would be archived.
  await ok("PATCH", `/api/bots/${rests.id}`, { toolScope: { deny: ["mcp:agents:skills_list"] } });

  let prompt = "";
  for (let day = 1; day <= 30; day++) {
    goTo(day);
    // The clock is read every 20 ms.
    await new Promise((resolve) => setTimeout(resolve, 60));
    prompt = await turn(works, reads("send-invoice"));
    if (day === 14) {
      // Off, as it ships: the hour goes by and nothing is written. On, this pass would note 14 idle days.
      hourOver();
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      expect(idleDays(works, "weekly-recap")).toBeUndefined();
      await ok("PUT", "/api/config", { features: { skillCurator: true } });
    }
    if (day === 15) await server.restart();
    if (day === 29) {
      // Its pass must be over before the clock moves: one that ran on day 30 would be that day's.
      hourOver();
      await expect.poll(() => idleDays(works, "weekly-recap"), WAIT).toBe(29);
      expect(await skills(works)).toEqual({ "send-invoice": "in use", "weekly-recap": "in use" });
    }
  }
  expect(prompt).toContain("weekly-recap");
  // While the group's text cannot be read, nothing of the bot that reads it is archived. The other bot shows the pass ran.
  const context = join(dirname(server.dumpPath), "section-contexts.json"), counted = curation(rests, "weekly-recap").countedSince;
  writeFileSync(context, "{broken");
  hourOver();
  await expect.poll(() => curation(rests, "weekly-recap").countedSince, WAIT).toBeGreaterThan(counted);
  expect(await skills(works)).toEqual({ "send-invoice": "in use", "weekly-recap": "in use" });
  rmSync(context);
  // A mark that finds a pass running, or the bot busy, does nothing: it is given again until the pass is seen.
  await expect.poll(() => { hourOver(); return skills(works); }, { ...WAIT, interval: 500 }).toEqual({ "send-invoice": "in use", "weekly-recap": "archived 30" });
  expect(await skills(rests)).toEqual({ "weekly-recap": "in use" });
  expect((await ok("GET", `/api/bots/${works.id}/skills`)).skills.filter((one: Skill) => one.archived).map((one: Skill) => one.name)).toEqual(["weekly-recap"]);
  // Its count began again at this pass, not at the first.
  expect(curation(rests, "weekly-recap").countedSince).toBeGreaterThan(curation(works, "send-invoice").countedSince + 20 * 86_400_000);

  await server.restart();
  expect(await skills(works)).toEqual({ "send-invoice": "in use", "weekly-recap": "archived 30" });
  prompt = await turn(works, HELD, async (at) => {
    const listed = await internal(at, "GET", `skills?threadId=${works.threadId}`);
    expect(JSON.stringify(listed.body)).toContain("weekly-recap");
  });
  expect(prompt).toContain("send-invoice");
  expect(prompt).not.toContain("weekly-recap");
  expect(prompt).toContain("1 of your learned skills is archived");
  expect(await skills(works)).toMatchObject({ "weekly-recap": "archived 30" });

  await turn(works, reads("weekly-recap"));
  await expect.poll(() => skills(works), WAIT).toEqual({ "send-invoice": "in use", "weekly-recap": "in use" });
  prompt = await turn(works, []);
  expect(prompt).toContain("weekly-recap");
  expect(prompt).not.toContain("learned skills is archived");

  const { entries } = await ok("GET", "/api/admin-activity?what=all");
  expect(entries.filter((entry: any) => entry.author?.tool === "skill_curator").map((entry: any) => [entry.who, entry.action, entry.target?.name]).sort())
    .toEqual([["Works", "skill.archive", "weekly-recap"], ["Works", "skill.restore", "weekly-recap"]]);
}, hostTimeout(300_000));
