// "All my bots" on the real server in server mode (2026-12-17-27): Ana's skill reaches her bots, one made later too, and
// no one else's; a colleague on her shared bot and someone who manages bots are refused. Only the engine's plan is scripted.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

type Bot = { id: string; name: string; threadId: string };
type Skill = { name: string; enabled: boolean; allBots?: true; canUseOnAllBots?: true };

const SKILL = "---\nname: client-onboarding\ndescription: Sets up a new client the way this person does.\n---\n\n# Client onboarding\n\nMake the folder.\n";

describe("a skill on all of one person's bots, on a server", () => {
  let server: IdentityServer;
  let plans: string, plan: string;
  let owner: string, ana: string, beto: string, manager: string;
  let hers: Bot, his: Bot;

  const make = async (cookie: string, name: string, extra: object = {}) => (await server.answer("POST", "/api/bots", cookie, {}, withOnly({ name, ...extra }, "skill-authoring"))).body.bot as Bot;
  const skillsOf = async (cookie: string, bot: Bot) => ((await server.answer("GET", `/api/bots/${bot.id}/skills`, cookie)).body.skills as Skill[]).filter((skill) => skill.name === "client-onboarding");
  type Turn = { botId: string; evidence?: Array<{ step?: unknown; response: { result: { content: Array<{ text: string }> } } }> };
  const turns = (): Turn[] => existsSync(`${plan}.evidence.jsonl`)
    ? readFileSync(`${plan}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : [];
  const answers = () => turns().flatMap((turn) => turn.evidence ?? []).filter((entry) => entry.step).map((entry) => entry.response.result.content[0]!.text);
  /** One turn in which the bot calls skill_manage once; the tool's answer. */
  const ask = async (cookie: string, bot: Bot, threadId: string, text: string, args: object) => {
    const before = answers().length;
    // The scripted engine picks a turn by how many this bot has had, the ones that title a conversation included.
    const had = turns().filter((turn) => turn.botId === bot.id).length;
    const plain = { steps: [], reply: "Done." };
    writeFileSync(plan, JSON.stringify({ [bot.id]: { turns: [...Array.from({ length: had }, () => plain), { steps: [{ tool: "skill_manage", arguments: args }], reply: "Done." }, plain, plain, plain] } }));
    const sent = await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text, threadId, sendId: randomUUID() });
    expect(sent.status, JSON.stringify(sent.body)).toBeLessThan(300);
    await expect.poll(() => answers().length, { timeout: 60_000 }).toBe(before + 1);
    return answers()[before]!;
  };

  beforeAll(async () => {
    plans = mkdtempSync(join(tmpdir(), "dmz-all-bots-plan-"));
    plan = join(plans, "room-plan.json");
    server = await startIdentityServer({ FAKE_CLAUDE_ROOM_PLAN: plan });
    owner = server.ownerCookie();
    ana = server.cookieFor(["bots.create"]);
    beto = server.cookieFor(["bots.create"]);
    manager = server.cookieFor(["bots.manage"]);
    expect((await server.answer("PUT", "/api/config", owner, {}, { features: { skillAuthoring: true } })).status).toBe(200);
    hers = await make(ana, "Ledger");
    his = await make(beto, "Other");
    expect((await server.answer("PUT", `/api/bots/${hers.id}/access`, manager, {}, { everyone: "chat", people: {} })).status).toBe(200);
  }, 180_000);
  afterAll(async () => { await server?.stop(); if (plans) await removeTempDir(plans); });

  it("goes to her bots when she asks her bot, one made later too, and to no one else's", async () => {
    const answer = await ask(ana, hers, hers.threadId, "Put it on all my bots.", { action: "create", all_bots: true, skill_md: SKILL, source: "conversation" });
    expect(answer).toContain("is on all your bots");
    const later = await make(ana, "Later");
    for (const bot of [hers, later]) expect(await skillsOf(ana, bot)).toEqual([expect.objectContaining({ enabled: true, allBots: true })]);
    for (const bot of [his, await make(beto, "Newer")]) expect(await skillsOf(beto, bot)).toEqual([]);
  }, 150_000);

  it("refuses a colleague who talks to her shared bot", async () => {
    const opened = await server.answer("POST", `/api/bots/${hers.id}/tasks`, beto, {}, { title: "Beto" });
    const answer = await ask(beto, hers, (opened.body.task as { threadId: string }).threadId, "Remove it from all my bots.", { action: "delete", all_bots: true, skill_name: "client-onboarding" });
    expect(answer).toMatch(/permission|Only the person this bot belongs to/);
    // Someone who manages bots gets past the gate and is still refused.
    const theirs = await server.answer("POST", `/api/bots/${hers.id}/tasks`, manager, {}, { title: "Manager" });
    const managed = await ask(manager, hers, (theirs.body.task as { threadId: string }).threadId, "Remove it from all my bots.", { action: "delete", all_bots: true, skill_name: "client-onboarding" });
    expect(managed).toContain("Only the person this bot belongs to");
    expect(await skillsOf(ana, hers)).toEqual([expect.objectContaining({ allBots: true })]);
  }, 150_000);

  it("refuses the Skills page's buttons to anyone but her, whoever manages bots included", async () => {
    for (const cookie of [manager, owner, beto]) {
      for (const method of ["POST", "DELETE"]) {
        expect((await server.answer(method, `/api/bots/${hers.id}/skills/client-onboarding/all-bots`, cookie)).status).toBe(403);
      }
    }
    expect((await server.answer("DELETE", `/api/bots/${hers.id}/skills/client-onboarding/all-bots`, ana)).status).toBe(200);
    expect(await skillsOf(ana, hers)).toEqual([]);
  }, 60_000);
});
