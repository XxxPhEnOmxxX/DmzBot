// End-to-end, in server mode: a bot on a real server and a real agents proxy publishes a page for its owner alone. The
// public-link case (publish, republish to the same link, unpublish from the card) has no server-mode twin: a server
// hosts no pages Worker (server/pages/client.ts answers "isn't available on self-hosted servers yet", selfHosted set at
// server/index.ts without the desktop's parent port), and server/pages/published-pages.test.ts "says publishing isn't
// available on a self-hosted server" proves that refusal. A loopback stub still stands in for the Admin's token route and
// the pages Worker, so "never asks the Worker" is checked against something that would answer.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-dmz.ts";
import { FAKE_DESKTOP_TOKEN, fakePagesService } from "./testing/fake-pages.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

const CAPABILITY_KEY = randomBytes(16).toString("hex");
let stub: Awaited<ReturnType<typeof serveStub>>;
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

async function serveStub() {
  let service!: ReturnType<typeof fakePagesService>;
  let hold: { committed: boolean; arrived: () => void; aborted: () => void; released: Promise<void> } | null = null;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    let gone = false;
    res.once("close", () => { if (!res.writableEnded) { gone = true; held?.aborted(); } });
    const held = req.method === "PUT" ? hold : null;
    if (held) hold = null;
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", async () => {
      const body = Buffer.concat(chunks);
      if (held && !held.committed) {
        held.arrived();
        await held.released;
        if (gone) return;
      }
      const answer = await service.fetch(new Request(`${url}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>,
        ...(body.length ? { body } : {}) })).catch(() => new Response("{}", { status: 404 }));
      if (held?.committed) {
        held.arrived();
        await held.released;
        if (gone) return;
      }
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(Buffer.from(await answer.arrayBuffer()));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no stub port");
  const url = `http://127.0.0.1:${address.port}`;
  service = fakePagesService({ admin: url, upload: url });
  /** Keeps the next upload unanswered until `release`, the way a large upload is still in flight. */
  const holdUpload = (committed: boolean) => {
    let arrived!: () => void, aborted!: () => void, release!: () => void;
    const upload = { arrived: new Promise<void>((resolve) => { arrived = resolve; }), aborted: new Promise<void>((resolve) => { aborted = resolve; }), release: () => release() };
    hold = { committed, arrived, aborted, released: new Promise<void>((resolve) => { release = resolve; }) };
    return upload;
  };
  return { server, url, service, holdUpload };
}

const sendTo = async (botId: string, threadId: string, text: string, script: unknown[]) => {
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  writeFileSync(planPath, JSON.stringify({ [botId]: { script } }));
  expect((await fixture.api!("POST", `/api/bots/${botId}/messages`, { threadId, text })).status).toBe(202);
  await expect.poll(async () => (await fixture.api!("GET", "/api/bots")).body.bots.every((one: any) => !one.busy), { timeout: 30_000 }).toBe(true);
  const lines = existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean) : [];
  return lines.map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId).at(-1).evidence as any[];
};

beforeAll(async () => {
  stub = await serveStub();
  fixture = await launchVerificationServer({ ...process.env, DMZ_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY,
    DMZ_TEST_DESKTOP_PAGES_ACCESS: JSON.stringify({ url: `${stub.url}/api/cloud/pages/token`, token: FAKE_DESKTOP_TOKEN }) },
    undefined, undefined, undefined, { scripted: true }, [], undefined, undefined, undefined, { serverMode: true });
}, 90_000);
afterAll(async () => {
  stub?.server.close();
  await fixture?.close();
});

it("keeps an owner-only page on this server, serves its stable link to the owner alone, opens it elsewhere only through a one-time code, and never asks the Worker", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", { name: "Private publisher" })).body.bot;
  const site = join(fixture.info.dataDir, "workspaces", bot.id, "private-site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<!doctype html><h1>Traffic</h1>");
  writeFileSync(join(site, "data.csv"), "day,hits\nmon,3\n");
  const before = { pages: stub.service.pages.size, mints: stub.service.minted.length };
  await sendTo(bot.id, bot.threadId ?? bot.activeTaskId, "Publish the traffic report for me only.", [{ key: "publish", match: ["traffic report"],
    steps: [{ tool: "publish_page", arguments: { path: "private-site", title: "Traffic", visibility: "owner" } }], reply: "Done.", timeoutMs: 20_000 }]);
  expect(stub.service.pages.size).toBe(before.pages);
  expect(stub.service.minted.length).toBe(before.mints);

  const thread = (await api("GET", `/api/threads/${bot.threadId ?? bot.activeTaskId}/messages?limit=50`)).body;
  const card = thread.messages.find((message: any) => message.publishedPage?.visibility === "owner")?.publishedPage;
  expect(card).toMatchObject({ state: "live", title: "Traffic" });
  const link = new URL(card.url);
  expect(link.pathname).toMatch(new RegExp(`^/api/published-pages/${card.pageId}/$`));

  // A browser that is not signed in opens it through a one-time code, spent for a cookie scoped to the page.
  // (The owner's own signed-in GET of the stable link is the it.fails case below: the route table refuses its trailing slash.)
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

// OPEN FINDING (not fixed here: product). In server mode the owner's own signed-in GET of the stable link
// /api/published-pages/<id>/ is refused 403 route_undeclared, because server/identity/route-match.ts treats a trailing
// slash as no route and route-permissions.ts:286 declares only "/api/published-pages/*" segments, never "<id>/". The
// local-mode test asserted 200 here. This case states the right behaviour and fails today; it flips to a normal `it`
// when the route table covers the link.
it.fails("serves the stable link to the signed-in owner themself", async () => {
  const api = fixture.api!;
  const bot = (await api("POST", "/api/bots", { name: "Link publisher" })).body.bot;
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
