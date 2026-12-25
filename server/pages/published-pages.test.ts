import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PublishedPageCard } from "../../shared/published-page.ts";
import { PageBundleError, readPageBundle, skippedNote } from "./bundle.ts";
import { PublishedPagesStore } from "./store.ts";
import { createPublishedPages } from "./service.ts";
import { createPagesInternalRoutes, createPublishedPageRoutes, type AppPages } from "../routes/published-pages.ts";
import { PASS } from "../routes/table.ts";
import { personKey } from "../person-key.ts";

const SITE = { "index.html": "<!doctype html><h1>Bake sale</h1>", "style.css": "h1{color:red}" };
let dir: string;

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-pages-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function writeSite(folder: string, files: Record<string, string> = SITE) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

function setup(options: { liveRoots?: (botId: string, threadId: string) => readonly string[] | null; paused?: () => boolean } = {}) {
  const work = join(dir, "work"), data = join(dir, "data");
  mkdirSync(work, { recursive: true });
  const cards: Array<{ threadId: string; id: string; text: string; card: PublishedPageCard }> = [];
  let ids = 0;
  const pages = createPublishedPages({ dataDir: data,
    pageOrigin: () => "https://cloud.example.test",
    ...(options.liveRoots ? { liveRoots: options.liveRoots } : {}), ...(options.paused ? { paused: options.paused } : {}),
    patch: (threadId, messageId, text, card) => { const shown = cards.find((each) => each.id === messageId && each.threadId === threadId); if (shown) Object.assign(shown, { text, card }); } });
  const post = (threadId: string) => (text: string, card: PublishedPageCard) => { const id = `m${++ids}`; cards.push({ threadId, id, text, card }); return id; };
  const publish = (input: { path: string; title?: string; pageId?: string; botId?: string; threadId?: string; live?: boolean; post?: (text: string, card: PublishedPageCard) => string;
    call?: { assertActive?: () => void; signal?: AbortSignal } }) => pages.publisher.publish({
    botId: input.botId ?? "bot-1", threadId: input.threadId ?? "thread-1", path: input.path, title: input.title ?? "Bake sale",
    ...(input.pageId ? { pageId: input.pageId } : {}), ...(input.live !== undefined ? { live: input.live } : {}),
    ...(input.call ? { call: input.call } : {}), roots: [work], post: input.post ?? post(input.threadId ?? "thread-1") });
  const stored = (pageId: string) => new PublishedPagesStore(join(data, "owner-pages.json")).get(pageId);
  const file = (pageId: string, path = "") => pages.files.read(pageId, path)?.toString() ?? null;
  return { pages, work, data, cards, publish, stored, file };
}
const ownerUrl = (pageId: string) => `https://cloud.example.test/api/published-pages/${pageId}/`;
describe("publishing a page", () => {
  it("publishes a folder to a link for its person alone, with a card showing it, and remembers it on this server", async () => {
    const f = setup();
    writeSite(join(f.work, "report"), { "index.html": "<!doctype html><h1>Traffic</h1>", "data.csv": "day,hits\nmon,3\n" });
    const outcome = await f.publish({ path: "report", title: "Traffic" });
    expect(outcome.status).toBe(200);
    const [record] = f.pages.store.list();
    const url = ownerUrl(record!.pageId);
    expect(outcome.text).toContain(`Published “Traffic” for you only: ${url}`);
    expect(outcome.text).toContain("Only you can open it");
    expect(f.cards).toEqual([{ threadId: "thread-1", id: "m1", text: `“Traffic” is published for you: ${url}. Only you can open it.`,
      card: { state: "live", title: "Traffic", pageId: record!.pageId, url, visibility: "owner" } }]);
    expect(f.file(record!.pageId)).toBe("<!doctype html><h1>Traffic</h1>");
    expect(f.file(record!.pageId, "data.csv")).toBe("day,hits\nmon,3\n");
    expect(f.stored(record!.pageId)).toMatchObject({ url, visibility: "owner", botId: "bot-1", cards: [{ threadId: "thread-1", messageId: "m1" }] });
  });

  it("republishes the same folder to the same link, also from a new conversation, and with an explicit page id", async () => {
    const f = setup();
    const site = writeSite(join(f.work, "site"));
    const page = (await f.publish({ path: "site" })).card!.pageId!;
    writeFileSync(join(site, "index.html"), "<h1>Tomorrow's menu</h1>");
    const again = await f.publish({ path: join(site), threadId: "routine-run-2" });
    expect(again.text).toContain(`Updated “Bake sale” at the same link: ${ownerUrl(page)}`);
    expect(f.file(page)).toBe("<h1>Tomorrow's menu</h1>");
    writeSite(join(f.work, "other"), { "index.html": "<p>Other</p>" });
    expect((await f.publish({ path: "other", pageId: page })).card!.pageId).toBe(page);
    expect(f.file(page)).toBe("<p>Other</p>");
    expect(f.pages.store.list()).toHaveLength(1);
    expect(f.cards.map((card) => card.card.url)).toEqual(Array(3).fill(ownerUrl(page)));
  });

  it("takes no page id it does not know: nothing is saved under an id a caller chose", async () => {
    const f = setup();
    writeSite(join(f.work, "site"));
    const chosen = "a".repeat(32);
    expect(await f.publish({ path: "site", pageId: chosen })).toEqual({ status: 404, text: "There is no page of yours with that id." });
    expect(f.pages.files.has(chosen)).toBe(false);
    expect(f.pages.store.list()).toEqual([]);
    expect(f.cards).toEqual([]);
    expect(await f.pages.publisher.unpublish({ pageId: chosen })).toEqual({ status: 404, text: "There is no page of yours with that id." });
  });

  it("changes nothing when the tool call has ended before the save or the unpublish", async () => {
    const f = setup();
    writeSite(join(f.work, "report"));
    const page = (await f.publish({ path: "report" })).card!.pageId!;
    writeFileSync(join(f.work, "report", "late.txt"), "later");
    const stop = new AbortController();
    stop.abort();
    expect(await f.publish({ path: "report", call: { signal: stop.signal } })).toMatchObject({ status: 503 });
    expect(f.file(page, "late.txt")).toBeNull();
    expect(f.cards).toHaveLength(1);
    await expect(f.publish({ path: "report", call: { assertActive: () => { throw new Error("the turn ended"); } } })).rejects.toThrow("the turn ended");
    expect(f.file(page, "late.txt")).toBeNull();
    expect(await f.pages.publisher.unpublish({ pageId: page, call: { signal: stop.signal } })).toMatchObject({ status: 503 });
    expect(f.pages.files.has(page)).toBe(true);
    expect(f.pages.store.get(page)).not.toBeNull();
    expect(f.cards.map(({ card }) => card.state)).toEqual(["live"]);
  });

  it("refuses a missing path, a path outside the working folder, a single file that isn't a page, and a folder without index.html", async () => {
    const f = setup();
    expect(await f.publish({ path: "nowhere" })).toMatchObject({ status: 404 });
    const outside = writeSite(join(dir, "outside"));
    expect(await f.publish({ path: outside })).toMatchObject({ status: 403, text: expect.stringContaining("working folder") });
    writeFileSync(join(f.work, "notes.md"), "# hi");
    expect(await f.publish({ path: "notes.md" })).toMatchObject({ status: 400, text: expect.stringContaining(".html") });
    writeSite(join(f.work, "noindex"), { "home.html": "<p>hi</p>" });
    expect(await f.publish({ path: "noindex" })).toMatchObject({ status: 400, text: expect.stringContaining("index.html") });
    expect(await f.publish({ path: "notes.md", title: "  " })).toMatchObject({ status: 400 });
    expect(f.pages.store.list()).toEqual([]);
  });

  it("publishes a single .html file as the page, and leaves out hidden files, server code and links out of the folder", async () => {
    const f = setup();
    writeFileSync(join(f.work, "card.html"), "<p>Card</p>");
    await f.publish({ path: "card.html", title: "Card" });
    const single = f.pages.store.list()[0]!.pageId;
    expect(f.file(single)).toBe("<p>Card</p>");
    const site = writeSite(join(f.work, "site"), { ...SITE, ".env": "SECRET=1", ".git/config": "x", "app.py": "print()", "node_modules/a.js": "x", "img/logo.svg": "<svg/>" });
    writeFileSync(join(dir, "secret.txt"), "outside");
    symlinkSync(join(dir, "secret.txt"), join(site, "linked.txt"));
    const outcome = await f.publish({ path: "site" });
    expect(outcome.text.split("\n").at(-1))
      .toBe("Left out app.py (pages can't carry .py files), linked.txt (links a page can't follow), node_modules/ (package and cache folders) and .env, .git/ (hidden).");
    const published = outcome.card!.pageId!;
    for (const path of ["img/logo.svg", "index.html", "style.css"]) expect(f.file(published, path), path).not.toBeNull();
    for (const path of ["app.py", "linked.txt", ".env", "node_modules/a.js"]) expect(f.file(published, path), path).toBeNull();
  });

  it("publishes a dashboard's csv, parquet, arrow and map data with it, and leaves out a wasm file", async () => {
    const f = setup();
    writeSite(join(f.work, "dash"), { "index.html": "<p>Sales</p>", "data.parquet": "PAR1", "data/backup.csv": "a\n1\n", "data/live.arrow": "ARROW1",
      "data/land.geojson": "{}", "duckdb.wasm": "x" });
    const outcome = await f.publish({ path: "dash" });
    expect(outcome.text).toContain("Left out duckdb.wasm (pages can't carry .wasm files).");
    const page = outcome.card!.pageId!;
    for (const path of ["data.parquet", "data/backup.csv", "data/land.geojson", "data/live.arrow", "index.html"]) expect(f.file(page, path), path).not.toBeNull();
    expect(f.file(page, "duckdb.wasm")).toBeNull();
  });

  it("says why each file was left out, a few names per reason, and how many more", async () => {
    const site = writeSite(join(dir, "site"), { "index.html": "<p>x</p>", "page#2.js": "x", [`${"d/".repeat(10)}deep.js`]: "x" });
    expect((await readPageBundle(site, [dir])).skipped).toEqual([{ path: "d/".repeat(10), why: "deep" }, { path: "page#2.js", why: "name" }]);
    expect(skippedNote([])).toBe("");
    const py = ["a.py", "b.py", "c.py", "d.py", "e.py"].map((path) => ({ path, why: "type" as const }));
    expect(skippedNote([{ path: ".env", why: "hidden" }, ...py, { path: "x.foo", why: "type" }, { path: "Makefile", why: "type" }, { path: "a#b.js", why: "name" }]))
      .toBe("Left out a.py, b.py, c.py and 2 more (pages can't carry .py files), x.foo (pages can't carry .foo files), " +
        "Makefile (pages can't carry files without an extension), a#b.js (names with characters a page can't hold) and 1 more.");
  });

  it("refuses a folder over a page's bytes or files and publishes nothing", async () => {
    const f = setup();
    const site = writeSite(join(f.work, "big"), { "index.html": "x".repeat(2000), "a.css": "a", "b.css": "b" });
    await expect(readPageBundle(site, [f.work], { bytes: 1000, files: 200 })).rejects.toThrow(PageBundleError);
    await expect(readPageBundle(site, [f.work], { bytes: 5000, files: 2 })).rejects.toThrow(/more than 2 files/);
    expect((await readPageBundle(site, [f.work], { bytes: 5000, files: 3 })).files).toHaveLength(3);
    writeFileSync(join(site, "huge.png"), Buffer.alloc(5 * 1024 * 1024 + 1));
    expect(await f.publish({ path: "big" })).toMatchObject({ status: 413 });
    expect(f.pages.store.list()).toEqual([]);
  });
  it("publishes one page when the same folder is published twice at once", async () => {
    const f = setup();
    writeSite(join(f.work, "site"));
    const outcomes = await Promise.all([f.publish({ path: "site" }), f.publish({ path: "site", threadId: "thread-2" })]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual([200, 200]);
    expect(f.pages.store.list()).toHaveLength(1);
    expect(f.pages.store.list()[0]!.cards).toHaveLength(2);
  });
});

describe("a page tool call whose turn ends", () => {
  function tool(f: ReturnType<typeof setup>) {
    const turn = { active: true };
    const handler = createPagesInternalRoutes(f.pages.publisher);
    const sent: { status?: number } = {};
    const call = (path: string, body: unknown) => handler({ method: "POST", path, res: {} as never, botId: "bot-1", threadId: "thread-1", actor: "p_anaanaanaanaanaanaanaa",
      json: ((_res: unknown, status: number) => { sent.status = status; }) as never,
      readBody: async () => body,
      // Stop ends the turn while the tool's folders are being resolved.
      folders: async () => { turn.active = false; return { roots: [f.work] }; },
      generation: "g", unattended: () => false, requireActive: () => { if (!turn.active) throw Object.assign(new Error("the internal turn capability has expired"), { status: 401 }); },
      signal: new AbortController().signal,
      post: () => "m1" });
    return { call, sent };
  }

  it("publishes nothing when Stop ends the turn while its folders are resolved", async () => {
    const f = setup();
    writeSite(join(f.work, "site"));
    const { call, sent } = tool(f);
    await expect(call("/api/internal/pages/publish", { path: "site", title: "Bake sale" })).rejects.toMatchObject({ status: 401 });
    expect(sent.status).toBeUndefined();
    expect(f.pages.store.list()).toEqual([]);
  });

  it("takes nothing down when the turn ends before unpublish_page reaches the publisher", async () => {
    const f = setup();
    writeSite(join(f.work, "site"));
    const page = (await f.publish({ path: "site" })).card!.pageId!;
    const { call } = tool(f);
    await expect(call("/api/internal/pages/unpublish", { path: "site" })).rejects.toMatchObject({ status: 401 });
    expect(f.pages.files.has(page)).toBe(true);
    expect(f.pages.store.get(page)).not.toBeNull();
  });
});

describe("unpublishing a page", () => {
  it("takes it down by id or by the folder it came from, takes its files away, and marks every card that showed it", async () => {
    const f = setup();
    writeSite(join(f.work, "site"));
    writeSite(join(f.work, "menu"));
    const site = (await f.publish({ path: "site" })).card!.pageId!;
    await f.publish({ path: "site", threadId: "thread-2" });
    const menu = (await f.publish({ path: "menu", title: "Menu" })).card!.pageId!;
    const outcome = await f.pages.publisher.unpublish({ pageId: site });
    expect(outcome).toMatchObject({ status: 200, text: "Unpublished “Bake sale”. Its link no longer opens.", card: { state: "unpublished", visibility: "owner" } });
    expect(f.cards.filter((card) => card.card.pageId === site).map((card) => [card.threadId, card.card.state, card.text])).toEqual([
      ["thread-1", "unpublished", "Unpublished “Bake sale”. Its link no longer opens."], ["thread-2", "unpublished", "Unpublished “Bake sale”. Its link no longer opens."]]);
    expect(f.pages.files.has(site)).toBe(false);
    expect((await f.pages.publisher.unpublish({ path: "menu", botId: "bot-1", roots: [f.work] })).status).toBe(200);
    expect(f.pages.files.has(menu)).toBe(false);
    expect(f.pages.store.list()).toEqual([]);
    expect(await f.pages.publisher.unpublish({ path: "menu", botId: "bot-1", roots: [f.work] })).toMatchObject({ status: 404 });
    expect(await f.pages.publisher.unpublish({ pageId: "NOT-AN-ID" })).toMatchObject({ status: 400 });
    expect(await f.pages.publisher.unpublish({})).toMatchObject({ status: 400 });
  });

  it("unpublishes by path after the first publish in flight creates its record", async () => {
    const f = setup();
    writeSite(join(f.work, "site"));
    let unpublished!: ReturnType<typeof f.pages.publisher.unpublish>;
    // Asked while the publish is under way: the card is posted before the record is written.
    const outcome = await f.publish({ path: "site", post: () => {
      unpublished = f.pages.publisher.unpublish({ path: "site", botId: "bot-1", roots: [f.work] });
      return "m1";
    } });
    expect(outcome.status).toBe(200);
    expect((await unpublished).status).toBe(200);
    expect(f.pages.store.list()).toEqual([]);
  });

  it("leaves nothing behind when an update and an unpublish are asked together", async () => {
    const f = setup();
    const files = [{ path: "index.html", data: Buffer.from("<h1>App</h1>") }];
    const share = (pageId?: string) => f.pages.publisher.publishFiles({ botId: "bot-1", threadId: "thread-1", source: "app:thread-1/m1", title: "App", files,
      post: () => "m1", ...(pageId ? { pageId } : {}) });
    const page = (await share()).card!.pageId!;
    await Promise.all([f.pages.publisher.unpublish({ pageId: page }), share(page)]);
    expect(f.pages.store.list()).toEqual([]);
    expect(f.pages.files.has(page)).toBe(false);
  });
});

describe("sharing a chat page from its card", () => {
  function route(f: ReturnType<typeof setup>, page: AppPages["page"] = () => ({ ok: true, title: "Pricing", files: [{ path: "index.html", data: Buffer.from("<!DOCTYPE html><h1>Pricing</h1>") }], rev: 2 })) {
    const shown: Array<{ threadId: string; messageId: string; card: PublishedPageCard }> = [];
    const handler = createPublishedPageRoutes(f.pages.publisher, {
      botOf: (threadId) => (threadId === "room-1" ? null : { id: "bot-1" }),
      page,
      published: (threadId, messageId) => {
        const last = shown.filter((each) => each.threadId === threadId && each.messageId === messageId).at(-1)?.card;
        return last?.state === "live" ? last.pageId ?? null : null;
      },
      show: (threadId, messageId, card) => { shown.push({ threadId, messageId, card }); return messageId; },
    });
    const call = async (method: string, path: string, body?: unknown) => {
      let answer: { status: number; body: any } | null = null;
      const out = await handler({
        req: {} as never, res: {} as never, url: new URL(`http://x${path}`), path, method, auth: { kind: "session", session: { id: "s1" } } as never,
        json: ((_res: unknown, status: number, value: unknown) => { answer = { status, body: value }; }) as never,
        readBody: (async () => body) as never,
      });
      return out === PASS ? PASS : answer!;
    };
    return { call, shown };
  }

  it("publishes the page's files, gives its own card the link, and keeps that link on the next share", async () => {
    const f = setup();
    const { call, shown } = route(f);
    const path = "/api/threads/thread-1/messages/m7/app/publish";
    const first = await call("POST", path, { rev: 2 }) as { status: number; body: any };
    expect(first).toMatchObject({ status: 200, body: { ok: true, card: { state: "live", title: "Pricing", visibility: "owner" } } });
    const { pageId } = first.body.card;
    expect(f.pages.files.read(pageId, "index.html")?.toString()).toBe("<!DOCTYPE html><h1>Pricing</h1>");
    expect(shown).toEqual([{ threadId: "thread-1", messageId: "m7", card: first.body.card }]);
    expect(f.cards).toEqual([]);
    expect(await call("POST", path, {})).toMatchObject({ status: 200, body: { card: { pageId } } });
    expect(f.pages.store.list()).toHaveLength(1);
  });

  it("publishes a folder page's files beside index.html under the folder's own link", async () => {
    const f = setup();
    writeSite(join(f.work, "dash"), { "index.html": "<h1>Dash</h1>", "data.csv": "a\n1" });
    await f.pages.publisher.publish({ botId: "bot-1", threadId: "thread-1", path: "dash", title: "Dash",
      person: personKey({ id: "s1" }), roots: [f.work], post: () => "m1" });
    const pageId = f.pages.store.list()[0]!.pageId;
    const { call } = route(f, () => ({ ok: true, title: "Dash", rev: 0, folder: join(realpathSync.native(f.work), "dash"),
      files: [{ path: "index.html", data: Buffer.from("<h1>Dash, again</h1>") }, { path: "data.csv", data: Buffer.from("a\n2") }] }));
    expect(await call("POST", "/api/threads/thread-1/messages/m9/app/publish", {})).toMatchObject({ status: 200, body: { card: { pageId } } });
    expect(f.pages.files.read(pageId, "index.html")?.toString()).toBe("<h1>Dash, again</h1>");
    expect(f.pages.files.read(pageId, "data.csv")?.toString()).toBe("a\n2");
  });

  it("gives a new link when the card's page is gone", async () => {
    const f = setup();
    const { call } = route(f);
    const path = "/api/threads/thread-1/messages/m7/app/publish";
    const first = (await call("POST", path, {}) as { body: any }).body.card.pageId;
    await f.pages.publisher.unpublish({ pageId: first });
    const again = await call("POST", path, {}) as { status: number; body: any };
    expect(again.status).toBe(200);
    expect(again.body.card.pageId).not.toBe(first);
  });

  it("refuses a room, a bad body, a public link and a page that can't be built", async () => {
    const f = setup();
    const { call, shown } = route(f);
    expect(await call("POST", "/api/threads/room-1/messages/m7/app/publish", {})).toMatchObject({ status: 404 });
    expect(await call("POST", "/api/threads/thread-1/messages/m7/app/publish", { rev: "2" })).toMatchObject({ status: 400 });
    expect(await call("POST", "/api/threads/thread-1/messages/m7/app/publish", { visibility: "public" })).toMatchObject({ status: 400, body: { error: expect.stringContaining("for you alone") } });
    expect(shown).toEqual([]);
    const broken = route(f, () => ({ ok: false, status: 422, error: "jsx: line 2: Unexpected token." }));
    expect(await broken.call("POST", "/api/threads/thread-1/messages/m7/app/publish", {})).toEqual({ status: 422, body: { error: "jsx: line 2: Unexpected token." } });
    expect(await call("GET", "/api/threads/thread-1/messages/m7/app/publish")).toBe(PASS);
    expect(await call("POST", "/api/threads/thread-1/messages/m7/app")).toBe(PASS);
  });
});


describe("a live published page", () => {
  const publishLive = (f: ReturnType<typeof setup>, live?: boolean) => f.publish({ path: "site", ...(live !== undefined ? { live } : {}) });

  it("carries a version and a reload check in its index.html, and is remembered as live", async () => {
    const f = setup();
    writeSite(join(f.work, "site"));
    const page = (await publishLive(f, true)).card!.pageId!;
    const html = f.file(page)!;
    expect(html.startsWith("<!doctype html><meta name=\"dmz-live\" content=\"")).toBe(true);
    expect(html).toContain("location.reload()");
    expect(html.endsWith("<h1>Bake sale</h1>")).toBe(true);
    expect(f.file(page, "style.css")).toBe(SITE["style.css"]);
    expect(f.pages.store.get(page)).toMatchObject({ live: true, visibility: "owner" });
  });

  it("publishes again to the same link when its folder changes, at most once a minute, and never a page that isn't live", async () => {
    const f = setup();
    const site = writeSite(join(f.work, "site"));
    const page = (await publishLive(f, true)).card!.pageId!;
    writeSite(join(f.work, "still"), { "index.html": "<p>Still</p>" });
    await f.publish({ path: "still", title: "Still" });
    const version = () => /content="([^"]+)"/u.exec(f.file(page)!)?.[1];
    const first = version();
    expect(await f.pages.publisher.refreshLive(Date.now() + 61_000)).toBe(0);
    writeFileSync(join(site, "style.css"), "h1{color:blue}");
    expect(await f.pages.publisher.refreshLive(Date.now() + 1_000)).toBe(0);
    expect(await f.pages.publisher.refreshLive(Date.now() + 61_000)).toBe(1);
    expect(f.file(page, "style.css")).toBe("h1{color:blue}");
    expect(version()).not.toBe(first);
    expect(await f.pages.publisher.refreshLive(Date.now() + 130_000)).toBe(0);
    // Publishing it again keeps it live unless told otherwise.
    await publishLive(f);
    expect(f.pages.store.get(page)).toMatchObject({ live: true });
    await publishLive(f, false);
    expect(f.pages.store.get(page)).not.toHaveProperty("live");
    expect(f.file(page)).toBe(SITE["index.html"]);
  });

  it("stops being published again once its bot can no longer read the folder, and keeps its link", async () => {
    let roots: readonly string[] | null = null;
    const asked: string[] = [];
    const f = setup({ liveRoots: (botId, threadId) => { asked.push(`${botId} ${threadId}`); return roots; } });
    roots = [f.work];
    const site = writeSite(join(f.work, "site"));
    const page = (await publishLive(f, true)).card!.pageId!;
    writeFileSync(join(site, "style.css"), "h1{color:blue}");
    expect(await f.pages.publisher.refreshLive(Date.now() + 61_000)).toBe(1);
    expect(asked).toContain("bot-1 thread-1");
    roots = null;
    writeFileSync(join(site, "style.css"), "h1{color:green}");
    expect(await f.pages.publisher.refreshLive(Date.now() + 130_000)).toBe(0);
    expect(f.pages.store.get(page)).not.toHaveProperty("live");
    expect(f.pages.store.get(page)).toMatchObject({ url: ownerUrl(page) });
    expect(f.file(page, "style.css")).toBe("h1{color:blue}");
  });

  it("waits while the workspace is backed up, restored or moved", async () => {
    let paused = false;
    const f = setup({ paused: () => paused });
    const site = writeSite(join(f.work, "site"));
    await publishLive(f, true);
    writeFileSync(join(site, "style.css"), "h1{color:blue}");
    paused = true;
    expect(await f.pages.publisher.refreshLive(Date.now() + 61_000)).toBe(0);
    paused = false;
    expect(await f.pages.publisher.refreshLive(Date.now() + 61_000)).toBe(1);
  });

  it("waits ten minutes before trying a folder that can't be published as it is", async () => {
    const f = setup();
    const site = writeSite(join(f.work, "site"));
    await publishLive(f, true);
    const start = Date.now();
    rmSync(join(site, "index.html"));
    expect(await f.pages.publisher.refreshLive(start + 61_000)).toBe(0);
    writeFileSync(join(site, "index.html"), "<h1>Back</h1>");
    expect(await f.pages.publisher.refreshLive(start + 130_000)).toBe(0);
    expect(await f.pages.publisher.refreshLive(start + 662_000)).toBe(1);
  });
});

describe("who reaches an owner-only page", () => {
  const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";
  const site = (f: ReturnType<typeof setup>, name: string) => writeSite(join(f.work, name), { "index.html": `<h1>${name}</h1>` });
  const publishAs = (f: ReturnType<typeof setup>, input: { path: string; person?: string; botId?: string; pageId?: string }) => f.pages.publisher.publish({
    botId: input.botId ?? "bot-1", threadId: "thread-1", path: input.path, title: "Report", roots: [f.work], post: () => "m1",
    ...(input.person ? { person: input.person } : {}), ...(input.pageId ? { pageId: input.pageId } : {}) });

  it("refuses another bot, and another person, who name its page id", async () => {
    const f = setup();
    site(f, "mine");
    site(f, "theirs");
    const pageId = (await publishAs(f, { path: "mine", person: ANA })).card!.pageId!;
    for (const other of [{ botId: "bot-2", person: ANA }, { botId: "bot-1", person: BIA }]) {
      const over = await publishAs(f, { path: "theirs", pageId, ...other });
      const down = await f.pages.publisher.unpublish({ pageId, scope: other });
      expect({ over: over.status, down: down.status }).toEqual({ over: 404, down: 404 });
    }
    expect(f.pages.files.read(pageId, "index.html")?.toString()).toContain("mine");
    expect(f.pages.store.get(pageId)?.person).toBe(ANA);
    expect((await f.pages.publisher.unpublish({ pageId, scope: { botId: "bot-1", person: ANA } })).status).toBe(200);
  });

  it("gives each person their own page for the same folder", async () => {
    const f = setup();
    site(f, "report");
    const ana = (await publishAs(f, { path: "report", person: ANA })).card!.pageId;
    const bia = (await publishAs(f, { path: "report", person: BIA })).card!.pageId;
    expect(bia).not.toBe(ana);
    expect((await publishAs(f, { path: "report", person: ANA })).card!.pageId).toBe(ana);
    const gone = await f.pages.publisher.unpublish({ path: join(f.work, "report"), botId: "bot-1", roots: [f.work], scope: { botId: "bot-1", person: BIA } });
    expect(gone.status).toBe(200);
    expect(f.pages.store.get(ana!)).not.toBeNull();
    expect(f.pages.store.get(bia!)).toBeNull();
  });

  it("leaves a page with no recorded person out of reach, and publishing again gives the person a new one", async () => {
    const f = setup();
    site(f, "report");
    const old = (await publishAs(f, { path: "report" })).card!.pageId!;
    expect((await f.pages.publisher.unpublish({ pageId: old, scope: { person: ANA } })).status).toBe(404);
    const again = (await publishAs(f, { path: "report", person: ANA })).card!.pageId;
    expect(again).not.toBe(old);
  });

  it("gives the person sharing a chat page their own link when the card holds someone else's", async () => {
    const f = setup();
    const files = [{ path: "index.html", data: Buffer.from("<h1>App</h1>") }];
    const share = (person: string, pageId?: string) => f.pages.publisher.publishFiles({ botId: "bot-1", threadId: "thread-1", source: "app:thread-1/m1",
      title: "App", files, person, post: () => "m1", ...(pageId ? { pageId } : {}) });
    const ana = (await share(ANA)).card!.pageId!;
    const bia = await share(BIA, ana);
    expect(bia.status).toBe(200);
    expect(bia.card!.pageId).not.toBe(ana);
    expect(f.pages.store.get(ana)?.person).toBe(ANA);
  });
});
