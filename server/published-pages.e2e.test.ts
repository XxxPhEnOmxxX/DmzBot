// End-to-end: a bot on a real server and a real agents proxy publishes a page for its owner alone, asks for its public link,
// which only the person confirms, and manages it with page_links.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const CAPABILITY_KEY = randomBytes(16).toString("hex");
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

const sendTo = async (botId: string, threadId: string, text: string, script: unknown[]) => {
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  writeFileSync(planPath, JSON.stringify({ [botId]: { script } }));
  expect((await fixture.api!("POST", `/api/bots/${botId}/messages`, { threadId, text })).status).toBe(202);
  await expect.poll(async () => (await fixture.api!("GET", "/api/bots")).body.bots.every((one: any) => !one.busy), { timeout: 30_000 }).toBe(true);
  const lines = existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean) : [];
  return lines.map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId).at(-1).evidence as any[];
};

beforeAll(async () => {
  fixture = await launchVerificationServer({ ...process.env, DMZ_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY },
    undefined, undefined, undefined, { scripted: true });
}, 90_000);
afterAll(async () => {
  await fixture?.close();
});

it("keeps an owner-only page on this server, serves its stable link to the owner alone, opens it elsewhere only through a one-time code", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Private publisher" }, "pages"))).body.bot;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "private-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Traffic</h1>");
  writeFileSync(join(site, "data.csv"), "day,hits\nmon,3\n");
  await sendTo(bot.id, bot.threadId ?? bot.activeTaskId, "Publish the traffic report for me only.", [{ key: "publish", match: ["traffic report"],
    steps: [{ tool: "publish_page", arguments: { path: "private-site", title: "Traffic", visibility: "owner" } }], reply: "Done.", timeoutMs: 20_000 }]);
  const thread = (await api("GET", `/api/threads/${bot.threadId ?? bot.activeTaskId}/messages?limit=50`)).body;
  const card = thread.messages.find((message: any) => message.publishedPage?.visibility === "owner")?.publishedPage;
  expect(card).toMatchObject({ state: "live", title: "Traffic" });
  const link = new URL(card.url);
  expect(link.pathname).toMatch(new RegExp(`^/api/published-pages/${card.pageId}/$`));

  // A browser that is not signed in opens it through a one-time code, spent for a cookie scoped to the page.
  // (The owner's own signed-in GET of the stable link is the case below.)
  const once = new URL((await api("POST", `/api/published-pages/${card.pageId}/open`, {})).body.url);
  const onceUrl = `${fixture.info.url}${once.pathname}${once.search}`;
  const spent = await fixtureFetch(onceUrl, {}, null);
  expect(spent.status).toBe(303);
  expect(spent.headers.get("location")).toBe(link.pathname);
  const cookie = spent.headers.get("set-cookie")!.split(";")[0]!;
  const browserHeaders = { "sec-fetch-site": "none", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };
  expect((await fixtureFetch(onceUrl, { headers: browserHeaders }, null)).status, "a spent code opens nothing").not.toBe(200);
  const browser = await fixtureFetch(`${fixture.info.url}${link.pathname}`, { headers: browserHeaders }, { cookie });
  expect(browser.status).toBe(200);
  const html = await browser.text();
  expect(html).toContain("<h1>Traffic</h1>");
  expect(browser.headers.get("access-control-allow-origin")).toBeNull();
  // Its files load from a token folder named only in its markup.
  const folder = /<base href="([^"]+)">/.exec(html)![1]!;
  expect(folder).toMatch(/^\/api\/owner-page-files\/[A-Za-z0-9_-]{43}\/$/);
  const csv = await fixtureFetch(`${fixture.info.url}${folder}data.csv`, { headers: { origin: "null" } }, null);
  expect(csv.status).toBe(200);
  expect(csv.headers.get("access-control-allow-origin")).toBe("null");
  expect(await csv.text()).toBe("day,hits\nmon,3\n");
  const stranger = await fixtureFetch(`${fixture.info.url}${link.pathname}`, { headers: browserHeaders }, null);
  expect(stranger.status).not.toBe(200);

  expect((await api("POST", `/api/published-pages/${card.pageId}/unpublish`, {})).body).toMatchObject({ ok: true, card: { state: "unpublished", visibility: "owner" } });
  expect((await fixtureFetch(`${fixture.info.url}${folder}data.csv`, {}, null)).status).toBe(404);
  expect((await fixtureFetch(`${fixture.info.url}${link.pathname}`, {}, { cookie })).status).not.toBe(200);
}, 120_000);

// The owner's own signed-in GET of the stable link (the route table declares its trailing slash, 2026-12-18-07).
it("serves the stable link to the signed-in owner themself", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Link publisher" }, "pages"))).body.bot;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "link-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Link</h1>");
  await sendTo(bot.id, bot.threadId ?? bot.activeTaskId, "Publish the link page for me only.", [{ key: "publish-link", match: ["link page"],
    steps: [{ tool: "publish_page", arguments: { path: "link-site", title: "Link", visibility: "owner" } }], reply: "Done.", timeoutMs: 20_000 }]);
  const thread = (await api("GET", `/api/threads/${bot.threadId ?? bot.activeTaskId}/messages?limit=50`)).body;
  const card = thread.messages.find((message: any) => message.publishedPage?.visibility === "owner").publishedPage;
  const opened = await fixtureFetch(`${fixture.info.url}${new URL(card.url).pathname}`, {}, fixture.auth!);
  expect(opened.status).toBe(200);
  expect(await opened.text()).toContain("<h1>Link</h1>");
}, 120_000);

it("asks for a public link that only the person puts up, and lengthens it only on their answer to the bot's card", async () => {
  const api = fixture.api!;
  expect((await api("PUT", "/api/server/public-links/settings", { enabled: true })).status).toBe(200);
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Public publisher" }, "pages"))).body.bot;
  const threadId = bot.threadId ?? bot.activeTaskId;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "status-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Status</h1>");
  const messages = async () => (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages as any[];
  const asked = await sendTo(bot.id, threadId, "Give me a public link for the status page.", [{ key: "ask", match: ["public link"],
    steps: [{ tool: "publish_page", arguments: { path: "status-site", title: "Status", visibility: "public", days: 7 } }], reply: "Done.", timeoutMs: 20_000 }]);
  expect(JSON.stringify(asked)).toContain("waiting for the person to confirm");
  const card = (await messages()).find((message) => message.publishedPage?.linkRequest).publishedPage;
  const link = `/api/public-links/${card.pageId}`;
  expect((await api("GET", link)).body.link).toMatchObject({ state: "pending", pending: { requestId: card.linkRequest, days: 7 } });
  const confirmed = await api("POST", `${link}/confirm`, { requestId: card.linkRequest });
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  const token = (confirmed.body.link.path as string).split("/")[2]!;

  const managed = await sendTo(bot.id, threadId, "Keep that link for longer.", [{ key: "longer", match: ["longer"],
    steps: [{ tool: "page_links", arguments: { action: "list" } }, { tool: "page_links", arguments: { action: "set_validity", page_id: card.pageId, days: 90 } }], reply: "Done.", timeoutMs: 20_000 }]);
  expect(JSON.stringify([asked, managed, await messages()])).not.toContain(token);
  const widening = (await messages()).find((message) => message.card?.publicLinkRequest)!.card;
  const before = (await api("GET", link)).body.link.expiresAt as number;
  const answered = await api("POST", `/api/threads/${threadId}/respond`, { requestId: widening.requestId, behavior: "allow" });
  expect(answered.body, JSON.stringify(answered.body)).toMatchObject({ outcome: "allowed-once" });
  expect((await api("GET", link)).body.link.expiresAt).toBeGreaterThan(before + 80 * 24 * 60 * 60_000);
}, 120_000);

it("renews an updating public link from the person's turn, and never from a routine's", async () => {
  const api = fixture.api!;
  expect((await api("PUT", "/api/server/public-links/settings", { enabled: true })).status).toBe(200);
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Renewer" }, "pages"))).body.bot;
  const threadId = bot.threadId ?? bot.activeTaskId;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "renew-site");
  mkdirSync(site, { recursive: true });
  const write = (text: string) => writeFileSync(join(site, "index.html"), `<!doctype html><h1>${text}</h1>`);
  const publish = { tool: "publish_page", arguments: { path: "renew-site", title: "Renew" } };
  write("first");
  await sendTo(bot.id, threadId, "Publish the renew page.", [{ key: "first", match: ["renew page"], steps: [publish], reply: "Done.", timeoutMs: 20_000 }]);
  const pageId = ((await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body.messages as any[]).find((message) => message.publishedPage).publishedPage.pageId;
  const link = `/api/public-links/${pageId}`;
  const asked = await api("POST", link, { days: 7, live: true });
  const confirmed = await api("POST", `${link}/confirm`, { requestId: asked.body.requestId });
  const visit = async () => (await fixtureFetch(`${fixture.info.url}${confirmed.body.link.path}`, {}, null)).text();

  write("second");
  await sendTo(bot.id, threadId, "Publish the renew page again.", [{ key: "second", match: ["again"], steps: [publish], reply: "Done.", timeoutMs: 20_000 }]);
  expect(await visit()).toContain("second");

  write("by-routine");
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  writeFileSync(planPath, JSON.stringify({ [bot.id]: { script: [{ key: "nightly", match: ["nightly renew"], steps: [publish], reply: "Done.", timeoutMs: 20_000 }] } }));
  const made = await api("POST", "/api/routines", { name: "Renew", prompt: "Run the nightly renew.", botId: bot.id, schedule: { type: "once", at: Date.now() + 86_400_000 } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  expect((await api("PUT", `/api/automations/${made.body.routine.id}/mandate`, { classes: ["write"], native: "refused", outside: "refuse" })).status).toBe(200);
  expect((await api("POST", `/api/routines/${made.body.routine.id}/run`, {})).status).toBe(201);
  const pageCopy = async () => (await fixtureFetch(`${fixture.info.url}/api/published-pages/${pageId}/`, {}, fixture.auth!)).text();
  await expect.poll(pageCopy, { timeout: 45_000 }).toContain("by-routine");
  expect(await visit()).toContain("second");
}, 120_000);

it("refuses a public link to a routine's turn, where nobody could confirm it, and publishes nothing", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", withOnly({ name: "Nightly publisher" }, "pages"))).body.bot;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "night-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Night</h1>");
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  writeFileSync(planPath, JSON.stringify({ [bot.id]: { script: [{ key: "nightly", match: ["nightly public page"],
    steps: [{ tool: "publish_page", arguments: { path: "night-site", title: "Night", visibility: "public" } }], reply: "Done.", timeoutMs: 20_000 }] } }));
  const made = await api("POST", "/api/routines", { name: "Night", prompt: "Publish the nightly public page.", botId: bot.id, schedule: { type: "once", at: Date.now() + 86_400_000 } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  expect((await api("PUT", `/api/automations/${made.body.routine.id}/mandate`, { classes: ["send-pay"], native: "refused", outside: "refuse" })).status).toBe(200);
  expect((await api("POST", `/api/routines/${made.body.routine.id}/run`, {})).status).toBe(201);
  const evidence = () => (existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8") : "").split("\n").filter((line) => line.includes(bot.id)).join("\n");
  await expect.poll(evidence, { timeout: 45_000 }).toContain("nobody is in this turn");
  expect(existsSync(join(fixture.info.dataDir, "owner-pages.json")) ? readFileSync(join(fixture.info.dataDir, "owner-pages.json"), "utf8") : "").not.toContain('"Night"');
}, 120_000);
