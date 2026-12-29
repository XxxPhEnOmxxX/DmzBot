// The stable link of an owner-only page, /api/published-pages/<id>/ (trailing slash and all), on a real server with two
// people: whoever holds publish.create opens it signed in, anyone else is refused, and an unpublished page is gone.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";
import { fixtureFetch } from "../testing/fixture-fetch.ts";
import { seedFixturePerson, type FixturePerson } from "../testing/server-fixture.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let member: FixturePerson;

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true }, []);
  member = seedFixturePerson(fixture.info.dataDir, fixture.info.url, { permissions: ["bots.create"] });
}, 90_000);
afterAll(async () => { await fixture?.close(); });

it("serves the stable link to its owner, refuses a person without publish.create and a stranger, and 404s it once unpublished", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Link publisher" }, "pages"))).body.bot;
  const threadId = bot.threadId ?? bot.activeTaskId;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "link-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Link</h1>");
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  writeFileSync(planPath, JSON.stringify({ [bot.id]: { script: [{ key: "publish-link", match: ["link page"],
    steps: [{ tool: "publish_page", arguments: { path: "link-site", title: "Link", visibility: "owner" } }], reply: "Done.", timeoutMs: 20_000 }] } }));
  expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId, text: "Publish the link page for me only." })).status).toBe(202);
  await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.every((one: any) => !one.busy), { timeout: 30_000 }).toBe(true);
  const card = (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages.find((message: any) => message.publishedPage?.visibility === "owner").publishedPage;
  const link = `${fixture.info.url}${new URL(card.url).pathname}`;
  expect(link).toMatch(/\/api\/published-pages\/[a-z0-9]+\/$/);

  const owner = await fixtureFetch(link, {}, fixture.auth!);
  expect(owner.status).toBe(200);
  expect(await owner.text()).toContain("<h1>Link</h1>");

  const refused = await fixtureFetch(link, {}, { cookie: member.cookie });
  expect([refused.status, (await refused.json() as any).code]).toEqual([403, "permission"]);
  expect((await fixtureFetch(link, {}, null)).status).toBe(401);

  expect((await api("POST", `/api/published-pages/${card.pageId}/unpublish`, {})).body).toMatchObject({ ok: true });
  expect((await fixtureFetch(link, {}, fixture.auth!)).status).toBe(404);
}, 120_000);

it("keeps an owner-only page from another person who also holds publish.create and reads neither its bot nor its conversation", async () => {
  const api = fixture.api!;
  const other = seedFixturePerson(fixture.info.dataDir, fixture.info.url, { permissions: ["publish.create"], email: "other@example.test" });
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Private publisher" }, "pages"))).body.bot;
  const threadId = bot.threadId ?? bot.activeTaskId;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "private-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Private</h1>");
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { script: [{ key: "publish-private", match: ["private page"],
    steps: [{ tool: "publish_page", arguments: { path: "private-site", title: "Private" } }], reply: "Done.", timeoutMs: 20_000 }] } }));
  expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId, text: "Publish the private page." })).status).toBe(202);
  await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.every((one: any) => !one.busy), { timeout: 30_000 }).toBe(true);
  const card = (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages.find((message: any) => message.publishedPage?.visibility === "owner").publishedPage;
  const link = `${fixture.info.url}${new URL(card.url).pathname}`;
  const as = { cookie: other.cookie };
  expect((await fixtureFetch(`${fixture.info.url}/api/threads/${threadId}/messages`, {}, as)).status, "the other person does not read the conversation").toBe(404);

  const read = await fixtureFetch(link, {}, as);
  const opened = await fixtureFetch(`${link}open`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }, as);
  const taken = await fixtureFetch(`${fixture.info.url}/api/published-pages/${card.pageId}/unpublish`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }, as);
  expect({ read: read.status, open: opened.status, unpublish: taken.status }).toEqual({ read: 404, open: 404, unpublish: 404 });
}, 120_000);

it("gives a routine's page to the routine's author", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Routine publisher" }, "pages"))).body.bot;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "routine-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Daily</h1>");
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { script: [{ key: "publish-daily", match: ["daily page"],
    steps: [{ tool: "publish_page", arguments: { path: "routine-site", title: "Daily" } }], reply: "Done.", timeoutMs: 20_000 }] } }));
  const routine = (await api("POST", "/api/routines", { name: "Daily", prompt: "Publish the daily page.", botId: bot.id, enabled: true,
    schedule: { type: "once", at: Date.now() + 86_400_000 } })).body.routine;
  expect((await api("PUT", `/api/automations/${routine.id}/mandate`, { classes: ["write"], native: "refused", outside: "refuse" })).status).toBe(200);
  expect((await api("POST", `/api/routines/${routine.id}/run`, {})).status).toBe(201);
  let url = "";
  await expect.poll(async () => {
    const run = ((await api("GET", "/api/routines")).body.runs as any[]).find((one) => one.routineId === routine.id);
    if (!run?.threadId) return "";
    const messages = (await api("GET", `/api/threads/${run.threadId}/messages?limit=50`)).body.messages as any[];
    return (url = messages?.find((message) => message.publishedPage)?.publishedPage.url ?? "");
  }, { timeout: 30_000 }).not.toBe("");
  const opened = await fixtureFetch(`${fixture.info.url}${new URL(url).pathname}`, {}, fixture.auth!);
  expect(opened.status).toBe(200);
  expect(await opened.text()).toContain("<h1>Daily</h1>");
}, 120_000);
