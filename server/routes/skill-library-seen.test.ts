// Turning a library skill on takes what the person was shown, checked in the same step as the write (2026-12-27-87).
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import { installLibrarySkill, listLibrarySkills, setLibrarySkillEveryBot, setLibrarySkillReviewState, updateLibrarySkill } from "../skill-library.ts";
import type { Store } from "../store.ts";
import { ownerTestSession } from "../testing/session.ts";
import { createBotSkillsRoutes } from "./bot-skills.ts";
import { dispatchRoutes } from "./table.ts";

const md = (name: string, text: string) => `---\nname: ${name}\ndescription: What it does.\n---\n\n${text}\n`;
const bots = [{ id: "seen-a", name: "A", assignedSkills: [] as string[] }, { id: "seen-b", name: "B", assignedSkills: [] as string[] }];
let server: Server, base: string, name: string, turn = 0;
const call = async (method: string, path: string, body?: unknown) => {
  const answer = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: answer.status, body: await answer.json() as any };
};
/** What a screen has read of it. */
const seen = async () => {
  const row = (await call("GET", "/api/skills-library")).body.skills.find((one: { name: string }) => one.name === name);
  return { stamp: (await call("GET", `/api/skills-library/${name}`)).body.stamp, everyBot: row.everyBot, groups: row.groups, bots: row.assignedBots.map((bot: { id: string }) => bot.id) };
};
const on = (what: unknown) => call("PATCH", `/api/skills-library/${name}`, { enabled: true, seen: what });
const isOn = () => listLibrarySkills().find((one) => one.name === name)!.enabled;

beforeAll(async () => {
  const store = { bot: (id: string) => bots.find((bot) => bot.id === id), bots } as unknown as Store;
  const routes = [createBotSkillsRoutes({ store, cfg: { features: { skillsLibrary: true } } as AppConfig, listBotSkills: () => [], readBotSkillFile: () => null, stagedSkillListing: (staged) => staged })];
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: ownerTestSession(), json, readBody })) json(res, 404, {});
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((done) => server.close(done)));
beforeEach(() => {
  name = `seen-${turn += 1}`;
  expect(installLibrarySkill({ name, instructions: md(name, "Do this."), source: "lib", reviewState: "disabled" })).toMatchObject({ name });
  bots[0]!.assignedSkills = [name]; bots[1]!.assignedSkills = [];
});

it("goes on while it is as it was shown, and also when fewer bots have it", async () => {
  expect((await on(await seen())).status).toBe(200);
  expect(isOn()).toBe(true);
  setLibrarySkillReviewState(name, "disabled");
  const before = await seen();
  bots[0]!.assignedSkills = [];
  expect((await on(before)).status).toBe(200);
});

it.each([
  ["one more bot has it", () => { bots[1]!.assignedSkills = [name]; }],
  ["it is every bot's now", () => { setLibrarySkillEveryBot(name, true); }],
  ["its text is another", () => { const { sha256 } = listLibrarySkills().find((one) => one.name === name)!; expect(updateLibrarySkill({ name, instructions: md(name, "Do that."), expectSha256: sha256 })).toMatchObject({ name }); }],
])("is refused, and stays off, once %s", async (_what, change) => {
  const before = await seen();
  change();
  const answer = await on(before);
  expect(answer).toMatchObject({ status: 409, body: { errorKey: "serverError.skill.changedSince" } });
  expect(isOn()).toBe(false);
});

it("is refused once it is every bot's, though each bot here had it: the ones made later would get it", async () => {
  bots[1]!.assignedSkills = [name];
  const before = await seen();
  setLibrarySkillEveryBot(name, true);
  expect((await on(before)).status).toBe(409);
  expect(isOn()).toBe(false);
});

it("is refused by what changed while the request was still arriving", async () => {
  const body = JSON.stringify({ enabled: true, seen: await seen() }), half = body.length >> 1;
  const status = await new Promise<number>((answered, failed) => {
    const req = request(`${base}/api/skills-library/${name}`, { method: "PATCH", headers: { "content-type": "application/json", "content-length": body.length } }, (res) => { res.resume(); answered(res.statusCode!); });
    req.on("error", failed);
    req.write(body.slice(0, half), () => setTimeout(() => { bots[1]!.assignedSkills = [name]; req.end(body.slice(half)); }, 50));
  });
  expect(status).toBe(409);
  expect(isOn()).toBe(false);
});

it("does not take what was seen where it would check nothing", async () => {
  const before = await seen();
  expect((await call("PATCH", `/api/skills-library/${name}`, { enabled: false, seen: before })).status).toBe(400);
  expect((await call("PATCH", `/api/skills-library/${name}`, { everyBot: true, seen: before })).status).toBe(400);
  expect((await on({ stamp: before.stamp })).status).toBe(400);
});
