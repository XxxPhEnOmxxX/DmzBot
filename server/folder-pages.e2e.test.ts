// End-to-end on the fakes: a scripted bot shows a dashboard folder (index.html, a script and a Parquet file) inline,
// its frame's files load through the token route with no sign-in, another bot can't show that folder, and publishing the
// folder gives the same card its link. One loopback stub stands in for the pages service; no model is called.
// Publishing uses the DmzBot account the desktop is signed in to (server/pages/access.ts), which a company server has no
// way to hold (finding B1): a server's publish_page makes a page for its owner alone (server/pages/owner-links), never
// a public link, and never asks the stubbed Worker. The public link is open as 2026-12-16-19; the server refuses it today
// with "Publishing pages isn't available on self-hosted servers yet." (server/pages/client.ts:68-72, proven in
// server/chat-pages.e2e.test.ts through the card's publish route and server/published-pages.e2e.test.ts).
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchVerificationServer, runControlDmz } from "../scripts/control-dmz.ts";
import { FAKE_DESKTOP_TOKEN, fakePagesService } from "./testing/fake-pages.ts";
import { fixtureFetch } from "./testing/fixture-fetch.ts";

let stub: { server: Server; url: string; service: ReturnType<typeof fakePagesService> };
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
const PARQUET = Buffer.concat([Buffer.from("PAR1"), randomBytes(2_048), Buffer.from("PAR1")]);

async function serveStub() {
  let service!: ReturnType<typeof fakePagesService>;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", async () => {
      const body = Buffer.concat(chunks);
      const answer = await service.fetch(new Request(`${url}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>,
        ...(body.length ? { body } : {}) })).catch(() => new Response("{}", { status: 404 }));
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(Buffer.from(await answer.arrayBuffer()));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no stub port");
  const url = `http://127.0.0.1:${address.port}`;
  service = fakePagesService({ admin: url, upload: url });
  return { server, url, service };
}

describe("server mode", () => {
  // The person's requests go through the proxy; the frame's own carry no session.
  const asPerson = (path: string, init: RequestInit = {}) => fixtureFetch(`${fixture.info.url}${path}`, init, fixture.auth!);
  const frame = (url: string, init: RequestInit = {}) => fixtureFetch(url, init, null);
  const verbs = () => ({ env: fixture.auth!.env });

  beforeAll(async () => {
    stub = await serveStub();
    fixture = await launchVerificationServer({ ...process.env,
      DMZ_TEST_DESKTOP_PAGES_ACCESS: JSON.stringify({ url: `${stub.url}/api/cloud/pages/token`, token: FAKE_DESKTOP_TOKEN }) },
      undefined, undefined, undefined, { scripted: true }, undefined, undefined, undefined, undefined, { serverMode: true });
  }, 90_000);
  afterAll(async () => {
    stub?.server.close();
    await fixture?.close();
  });

  it("shows a dashboard folder inline, serves its Parquet to the frame by token only, keeps other bots out, and is told publishing isn't available on a server", async () => {
    const cli = (...args: string[]) => runControlDmz(args, verbs()) as Promise<any>;
    const api = async (path: string, init: RequestInit = {}) => {
      const response = await asPerson(path, { ...init, headers: { "content-type": "application/json" } });
      return { status: response.status, body: await response.json() as any };
    };
    const planPath = join(fixture.info.dataDir, "room-plan.json");
    const evidence = (botId: string) => (existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean) : [])
      .map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId);
    const turn = async (bot: any, steps: unknown[]) => {
      writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "Done." } }));
      await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Show me the sales dashboard.");
      expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
      return evidence(bot.id).at(-1).evidence.filter((entry: any) => entry.step).map((entry: any) => entry.response.result.content[0].text as string);
    };
    const analyst = (await cli("new-bot", "--name", "Analyst")).bot;
    const dash = join(fixture.info.dataDir, "workspaces", analyst.id, "dash");
    mkdirSync(dash, { recursive: true });
    writeFileSync(join(dash, "index.html"), "<!doctype html><h1>Sales</h1><script src=\"app.js\"></script>");
    writeFileSync(join(dash, "app.js"), "fetch(new URL(\"data.parquet\", document.baseURI));");
    writeFileSync(join(dash, "data.parquet"), PARQUET);
    writeFileSync(join(dash, "regions.geojson"), "{\"type\":\"FeatureCollection\",\"features\":[]}");
    writeFileSync(join(dash, "regions.kml"), "<kml/>");

    const [shown] = await turn(analyst, [{ tool: "show_html", arguments: { path: "dash", title: "Sales dashboard" } }]);
    const appId = /^Shown as app ([\w-]+)\./.exec(shown!)?.[1];
    expect(appId, shown).toBeTruthy();
    expect(shown).toMatch(/ Left out regions\.kml \(pages can't carry \.kml files\)\.$/);
    const doc = await api(`/api/threads/${analyst.activeTaskId}/messages/${appId}/app?origin=${encodeURIComponent(fixture.info.url)}`);
    const base = /<base href="([^"]+)">/.exec(doc.body.srcdoc)?.[1] ?? "";
    expect(base).toMatch(new RegExp(`^${fixture.info.url}/api/page-files/[A-Za-z0-9_-]{43}/$`));
    expect(doc.body.csp).toContain(`connect-src https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com ${base} https://extensions.duckdb.org;`);
    expect(doc.body.srcdoc).toContain("<h1>Sales</h1><script src=\"app.js\"></script>");

    // The frame's own requests: no sign-in, only the token, from an opaque origin.
    const ranged = await frame(`${base}data.parquet`, { headers: { range: "bytes=0-3" } });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("access-control-allow-origin")).toBe("*");
    expect(Buffer.from(await ranged.arrayBuffer()).toString()).toBe("PAR1");
    const whole = await frame(`${base}data.parquet`);
    expect(Buffer.from(await whole.arrayBuffer()).equals(PARQUET)).toBe(true);
    const regions = await frame(`${base}regions.geojson`);
    expect([regions.status, regions.headers.get("content-type"), await regions.text()]).toEqual([200, "application/geo+json", "{\"type\":\"FeatureCollection\",\"features\":[]}"]);
    // A dot segment, even percent-encoded, is folded away by the URL itself and lands outside the token's folder.
    expect((await frame(`${base}%2e%2e/index.html`)).status).toBe(404);
    expect((await frame(`${base}..%2Fapp.js`)).status).toBe(400);
    expect((await frame(`${base.replace(/\/api\/page-files\/[^/]+\//, `/api/page-files/${"A".repeat(43)}/`)}data.parquet`)).status).toBe(404);

    const other = (await cli("new-bot", "--name", "Other")).bot;
    writeFileSync(planPath, JSON.stringify({ [other.id]: { steps: [{ tool: "show_html", arguments: { path: dash, title: "Not mine" }, expectError: true }], reply: "No." } }));
    await cli("send", "--bot", other.id, "--task", other.activeTaskId, "--text", "Show me their dashboard.");
    expect((await cli("wait", "--bot", other.id, "--task", other.activeTaskId, "--timeout", "30")).status).toBe("settled");
    expect(evidence(other.id).at(-1).evidence.find((entry: any) => entry.step).response.result.content[0].text).toMatch(/^path: Only files in your working folder/);

    const [published] = await turn(analyst, [{ tool: "publish_page", arguments: { path: "dash", title: "Sales dashboard" } }]);
    const url = /Published “Sales dashboard” for you only: (\S+)/.exec(published!)?.[1];
    expect(url, published).toBeTruthy();
    expect(published).toContain("Left out regions.kml (pages can't carry .kml files).");
    expect(stub.service.pages.size, "a server publishes for its owner alone and never asks the pages Worker").toBe(0);
    const rows = (await api(`/api/threads/${analyst.activeTaskId}/messages?limit=50`)).body.messages as any[];
    expect(rows.filter((message) => message.kind === "app").map((message) => [message.id, message.publishedPage?.state, message.publishedPage?.url]))
      .toEqual([[appId, "live", url]]);
    expect(rows.filter((message) => message.publishedPage && message.kind !== "app")).toEqual([]);
  }, 120_000);

  it("streams a folder's video to the card by byte range, keeps it streaming after a refused publish, and refuses it once the file is replaced", async () => {
    const cli = (...args: string[]) => runControlDmz(args, verbs()) as Promise<any>;
    const api = async (path: string) => (await asPerson(path, { headers: { "content-type": "application/json" } })).json() as Promise<any>;
    const planPath = join(fixture.info.dataDir, "room-plan.json");
    const reply = (botId: string) => readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === botId)
      .at(-1).evidence.find((entry: any) => entry.step).response.result.content[0].text as string;
    const turn = async (bot: any, step: unknown) => {
      writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps: [step], reply: "Done." } }));
      await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Show the film.");
      expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
      return reply(bot.id);
    };
    const bot = (await cli("new-bot", "--name", "Film")).bot;
    const folder = join(fixture.info.dataDir, "workspaces", bot.id, "film");
    const movie = randomBytes(3 * 1024 * 1024);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "index.html"), "<!doctype html><video src=\"clip.webm\" controls></video>");
    writeFileSync(join(folder, "clip.webm"), movie);

    const appId = /^Shown as app ([\w-]+)\./.exec(await turn(bot, { tool: "show_html", arguments: { path: "film", title: "Film" } }))?.[1];
    expect(appId).toBeTruthy();
    const base = async () => /<base href="([^"]+)">/.exec((await api(`/api/threads/${bot.activeTaskId}/messages/${appId}/app?origin=${encodeURIComponent(fixture.info.url)}`)).srcdoc)?.[1] ?? "";
    const seek = await frame(`${await base()}clip.webm`, { headers: { range: "bytes=2000000-2000099" } });
    expect(seek.status).toBe(206);
    expect(seek.headers.get("content-type")).toBe("video/webm");
    expect(Buffer.from(await seek.arrayBuffer()).equals(movie.subarray(2_000_000, 2_000_100))).toBe(true);

    const published = await turn(bot, { tool: "publish_page", arguments: { path: "film", title: "Film" } });
    expect(published).toContain("Left out clip.webm (published pages can't carry video).");
    const kept = await frame(`${await base()}clip.webm`, { headers: { range: "bytes=0-9" } });
    expect(kept.status).toBe(206);
    expect(Buffer.from(await kept.arrayBuffer()).equals(movie.subarray(0, 10))).toBe(true);

    rmSync(join(folder, "clip.webm"));
    writeFileSync(join(folder, "clip.webm"), movie);
    expect((await frame(`${await base()}clip.webm`)).status).toBe(404);
  }, 120_000);
});
