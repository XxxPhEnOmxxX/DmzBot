// The resource bot of a group on the real server (2026-12-27-81, P7): nothing of it with the single line off; on, set at
// the screen and by the person's own bot, said in the prompts of the group's bots, and undone.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { studioViewSchema } from "../../shared/studio.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";

const folder = mkdtempSync(join(tmpdir(), "dmz-unit-work-e2e-"));
const dump = join(folder, "spawn.json"), release = join(folder, "release");
let server: IdentityServer, owner: string, gina: string;

const ok = async (cookie: string, method: string, path: string, body?: unknown): Promise<any> => {
  const answer = await server.answer(method, path, cookie, {}, body);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body).slice(0, 400)}`).toBeLessThan(300);
  return answer.body;
};
/** Starts a turn of the bot in a conversation of its own and reads what its engine was launched with. */
async function turn(cookie: string, bot: string, text: string) {
  const { threadId } = (await ok(cookie, "POST", `/api/bots/${bot}/tasks`, { title: text })).task;
  rmSync(dump, { force: true });
  await ok(cookie, "POST", `/api/bots/${bot}/messages`, { text, threadId });
  const seen = await vi.waitFor(() => {
    const read = JSON.parse(existsSync(dump) ? readFileSync(dump, "utf8") : "{}");
    expect(read.cwd).toContain(threadId);
    return read;
  }, { timeout: 30_000, interval: 100 });
  const { DMZ_COMMS_TOKEN: token } = seen.mcpConfig.mcpServers.agents.env;
  const call = (method: string, path: string, body?: unknown) => server.answer(method, `/api/internal/${path}`, undefined, { authorization: `Bearer ${token}` }, body);
  const end = async () => {
    writeFileSync(release, "");
    await vi.waitFor(async () => expect((await call("GET", "agents")).status).toBe(401), { timeout: 30_000, interval: 100 });
    rmSync(release);
  };
  return { threadId: threadId as string, prompt: seen.systemPrompt as string, call, end };
}
const promptOf = async (bot: string, text: string) => { const { prompt, end } = await turn(owner, bot, text); await end(); return prompt; };
const group = async (cookie: string, id: string) => studioViewSchema.parse(await ok(cookie, "GET", "/api/studio")).nodes.find((node) => node.id === `unit:${id}`)!;

beforeAll(async () => {
  server = await startIdentityServer({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release });
  owner = server.ownerCookie();
  gina = server.cookieFor([]);
}, 120_000);
afterAll(async () => { await server?.stop(); await removeTempDir(folder); });

it("is nowhere while off, and on is set, told, read and undone by both paths", async () => {
  const south = (await ok(owner, "POST", "/api/org/units", { name: "South" })).unit.id as string;
  await ok(owner, "PUT", `/api/org/units/${south}/people/${(await ok(gina, "GET", "/api/identity/me")).person.id}`, { role: "responsible" });
  const [clerk, ada] = await Promise.all(["Clerk", "Ada"].map(async (name) => (await ok(owner, "POST", "/api/bots", { name, visibility: "everyone" })).bot.id as string));
  await ok(owner, "PUT", `/api/bots/${clerk}/unit`, { unitId: south });
  const named = [{ op: "set_group_work", group: south, bot: ada }], enters = [{ op: "move_bot", bot: ada, group: south }];

  expect(await server.answer("POST", "/api/studio/preview", owner, {}, { operations: named })).toMatchObject({ status: 403, body: { code: "wrong-path" } });
  expect((await ok(owner, "POST", "/api/studio/preview", { operations: enters })).warnings).toBeUndefined();
  expect(JSON.stringify([await ok(gina, "GET", "/api/org"), await group(gina, south)])).not.toMatch(/"work"|no-resource|set_group_work/);
  const before = await promptOf(clerk!, "first words");
  expect(before).not.toContain("resource bot");

  await server.restart((dataDir) => {
    const file = join(dataDir, "config.json"), saved = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...saved, features: { ...saved.features, singleLine: true } }));
  });

  expect((await group(gina, south)).warnings).toEqual(["no-resource"]);
  const seen = await ok(owner, "POST", "/api/studio/preview", { operations: enters });
  expect(seen).toMatchObject({ warnings: [{ code: "no-resource", group: south }] });
  await ok(owner, "POST", "/api/studio/apply", { operations: enters, mark: seen.mark });

  // Choosing the resource bot changes where work goes: it is shown and asks the yes (2026-12-27-88).
  expect(await server.answer("POST", "/api/studio/apply", gina, {}, { operations: named })).toMatchObject({ status: 409, body: { code: "confirm" } });
  const { mark } = await ok(gina, "POST", "/api/studio/preview", { operations: named });
  const { change } = await ok(gina, "POST", "/api/studio/apply", { operations: named, mark });
  expect((await group(gina, south)).warnings).toBeUndefined();
  expect(await promptOf(clerk!, "second words")).toContain(`The resource bot of your group is "Ada" (id ${ada})`);
  expect(await promptOf(ada!, "third words")).toContain("You are the resource bot of your group");
  await ok(gina, "POST", `/api/studio/changes/${change}/undo`);
  expect(await promptOf(clerk!, "fourth words")).not.toContain("resource bot");

  const own = (await ok(gina, "GET", "/api/bots")).bots.find((bot: { defaultBot?: unknown }) => bot.defaultBot).id as string;
  const asked = await turn(gina, own, "make Ada the way to me");
  expect((await asked.call("GET", "team-setup-catalog")).body).toMatchObject({ groups: [{ id: south, work: { bot: null, pick: "load", resource: false } }] });
  const done = await asked.call("POST", "team-setup-requests", { fromBotId: own, fromThreadId: asked.threadId, plan: { reason: "Asked", org: [{ op: "set_group_work", group: "South", bot: "Ada" }] } });
  expect(done, JSON.stringify(done.body)).toMatchObject({ status: 201, body: { state: "applied" } });
  await asked.end();
  const work = async () => (await ok(gina, "GET", "/api/org")).units[0].work;
  expect(await work()).toMatchObject({ bot: ada, resource: true });
  const receipt = (await ok(gina, "GET", `/api/threads/${asked.threadId}/messages`)).messages.findLast((message: any) => message.card?.orgRequest).card;
  expect(receipt.subtitle).toContain("Ada is now the resource bot");
  const file = await ok(owner, "POST", "/api/teams/export", { format: "backup" });
  expect(file.units).toMatchObject([{ name: "South", work: { botKey: ada } }]);
  await ok(gina, "POST", `/api/threads/${asked.threadId}/undo`, { requestId: receipt.requestId });
  expect(await work()).toMatchObject({ bot: null, resource: false });

  const back = await ok(owner, "POST", "/api/teams/import", file);
  const copy = (await ok(owner, "GET", "/api/org")).units.find((unit: { name: string }) => unit.name === "South 2");
  expect(copy.work).toMatchObject({ bot: back.bots.find((bot: { name: string }) => bot.name === "Ada 2").id, person: null, resource: true });
}, 240_000);
