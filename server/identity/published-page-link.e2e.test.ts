// The stable link of an owner-only page, /api/published-pages/<id>/ (trailing slash and all), on a real server with two
// people: whoever holds publish.create opens it signed in, anyone else is refused, and an unpublished page is gone.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer } from "../../scripts/control-dmz.ts";
import { fixtureFetch } from "../testing/fixture-fetch.ts";
import { seedFixturePerson, type FixturePerson } from "../testing/server-fixture.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let member: FixturePerson;

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, { scripted: true }, [], undefined, undefined, undefined, { serverMode: true });
  member = seedFixturePerson(fixture.info.dataDir, fixture.info.url, { permissions: ["bots.create"] });
}, 90_000);
afterAll(async () => { await fixture?.close(); });

it("serves the stable link to its owner, refuses a person without publish.create and a stranger, and 404s it once unpublished", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", { name: "Link publisher" })).body.bot;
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
