import { createServer, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { json, readBody } from "../harness/http.ts";
import { dispatchRoutes } from "../routes/table.ts";
import { FakeDataDatabase } from "../testing/fake-data-database.ts";
import { createDataRoutes, dataErrorStatus, type DataRouteDeps } from "./routes.ts";
import { createDataEngine } from "./engine.ts";
import { DataSheetRegistry } from "./sheet.ts";
import { DataFailure } from "./types.ts";
import { ownerTestSession } from "../testing/session.ts";

const servers: Server[] = [];
const dirs: string[] = [];
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
const TMPDIR = process.env.TMPDIR;
afterEach(async () => {
  if (TMPDIR === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = TMPDIR;
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function serve(overrides: Partial<DataRouteDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-data-routes-"));
  dirs.push(dir);
  const database = new FakeDataDatabase("bot-1");
  database.tables.set("orders", { columns: [{ name: "id", type: "INTEGER" }, { name: "total", type: "DOUBLE" }], rows: [[1, 9.5], [2, 3.25], [3, 7]] });
  const frames: unknown[] = [];
  const sheets = new DataSheetRegistry({ broadcast: (frame) => frames.push(frame), dropResult: (_bot, name) => database.dropResult(name), dir: (botId) => join(dir, "bots", botId) });
  const routes = [createDataRoutes({
    bot: (id) => (id === "bot-1" ? { id, cwd: join(dir, "work") } : undefined),
    engine: { unavailable: () => null, forBot: async () => database },
    sheets, conversation: (_auth, botId, threadId) => (threadId === "thread-a" ? { id: botId, audience: "member:a", scope: "member" } : null),
    room: () => null, hasData: () => false,
    compileChart: (spec, _columns, from) => ({ sql: `SELECT ${spec.x} AS x, count(*) AS y FROM ${from} GROUP BY ALL`, vegaLite: { mark: spec.type }, reduction: { method: "group" } }),
    validateVegaLite: async (spec) => spec as Record<string, unknown>,
    renderer: { svg: async (_s, rows) => `<svg>${rows.length}</svg>`, png: async (_s, rows, _c, options) => Buffer.from(`png ${rows.length} ${options.theme} ${options.width ?? "-"} ${options.scale ?? "-"}`) },
    ...overrides,
  })];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: ownerTestSession(), json, readBody });
      if (!handled) json(res, 404, { from: "inline routes" });
    } catch (error) {
      json(res, 500, { error: String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  /** A path that names no conversation is asked in `thread-a`; `raw` sends it as it is. */
  const inThread = (path: string) => `${path}${path.includes("?") ? "&" : "?"}thread=thread-a`;
  const call = (method: string, path: string, body?: unknown) => raw(method, inThread(path), body);
  const raw = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const type = response.headers.get("content-type") ?? "";
    return { status: response.status, type, body: type.startsWith("image/") ? Buffer.from(await response.arrayBuffer()) : await response.json() as any };
  };
  return { call, raw, database, sheets, frames, dir, base };
}

/** Points os.tmpdir() at an empty folder, so a test sees everything an export leaves behind. */
function isolatedTmp(dir: string) {
  const tmp = join(dir, "tmp");
  mkdirSync(tmp);
  process.env.TMPDIR = tmp;
  return tmp;
}

async function exportFixture(overrides: Partial<DataRouteDeps> = {}) {
  const served = await serve(overrides);
  const tmp = isolatedTmp(served.dir);
  const download = (body: unknown, init: RequestInit = {}, thread = "thread-a") => fetch(`${served.base}/api/bots/bot-1/data/export?thread=${thread}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...init });
  return { ...served, tmp, download };
}

describe("the Data export download", () => {
  it("answers the file's bytes as an attachment named from the title, and keeps nothing on disk", async () => {
    const { call, download, tmp } = await exportFixture();
    await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT id FROM orders", title: "Ids" });
    const response = await download({ cardId: "c_1", format: "csv" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="ids.csv"');
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(0);
    expect(response.headers.get("content-length")).toBe(String(bytes.length));
    await expect.poll(() => readdirSync(tmp)).toEqual([]);
  });

  it("keeps quotes and control characters of a title out of the header", async () => {
    const { call, download } = await exportFixture();
    await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT id FROM orders", title: 'a"; filename="x.exe\r\nSet-Cookie: y\u0000/../z' });
    const response = await download({ cardId: "c_1", format: "csv" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="a_filename_x_exe_set_cookie_y_z.csv"');
    expect(response.headers.get("set-cookie")).toBeNull();
    await response.arrayBuffer();
  });

  it("renders a chart card as an image attachment", async () => {
    const { call, download, tmp } = await exportFixture();
    await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT * FROM orders", chart: { type: "pie", x: "id" }, title: "Share" });
    const response = await download({ cardId: "c_1", format: "svg" });
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="share.svg"');
    expect(response.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(await response.text()).toBe("<svg>3</svg>");
    await expect.poll(() => readdirSync(tmp)).toEqual([]);
  });

  it.each([
    ["the database's refusal", (path: string) => new DataFailure({ code: "sql_error", message: `Cannot open file "${path}"`, hint: `Check ${path}` })],
    ["an unexpected failure", (path: string) => new Error(`ENOSPC: no space left on device, open '${path}'`)],
  ])("names no server path and leaves no file after %s", async (_name, failure) => {
    const { download, database, tmp } = await exportFixture();
    database.copyTo = async (_relation, path) => {
      writeFileSync(path, "half");
      throw failure(path);
    };
    const response = await download({ table: "orders", format: "csv" });
    expect(response.status).toBe(422);
    const text = await response.text();
    expect(text).not.toContain(tmp);
    expect(response.headers.get("content-disposition")).toBeNull();
    await expect.poll(() => readdirSync(tmp)).toEqual([]);
  });

  it("deletes the folder when the person leaves in the middle of the download", async () => {
    const { download, database, tmp } = await exportFixture();
    database.copyTo = async (_relation, path) => {
      writeFileSync(path, Buffer.alloc(64 * 1024 * 1024));
      return { columns: [], rows: [[1]], rowCount: 1, truncated: false, elapsedMs: 0 };
    };
    const leave = new AbortController();
    const response = await download({ table: "orders", format: "csv" }, { signal: leave.signal });
    await response.body!.getReader().read();
    expect(readdirSync(tmp)).toHaveLength(1);
    leave.abort();
    await expect.poll(() => readdirSync(tmp)).toEqual([]);
  });

  it("refuses a conversation the person cannot see exactly as before, writing nothing", async () => {
    const { download, tmp } = await exportFixture();
    const response = await download({ table: "orders", format: "csv" }, {}, "thread-of-someone-else");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "source_not_found", message: "no such conversation" } });
    await expect.poll(() => readdirSync(tmp)).toEqual([]);
  });
});

describe("the Data routes", () => {
  it("passes on other paths and answers the sheet with the loaded tables", async () => {
    const { call } = await serve();
    expect((await call("GET", "/api/bots/bot-1/memory")).body).toEqual({ from: "inline routes" });
    expect((await call("GET", "/api/bots/bot-1/browser/live")).body).toEqual({ from: "inline routes" });
    const sheet = await call("GET", "/api/bots/bot-1/data");
    expect(sheet.status).toBe(200);
    expect(sheet.body.sheet).toMatchObject({ version: 1, botId: "bot-1", cards: [], sources: [] });
    expect(sheet.body.tables).toEqual([{ name: "orders", rowCount: 3, columns: [{ name: "id", type: "INTEGER" }, { name: "total", type: "DOUBLE" }] }]);
    expect((await call("GET", "/api/bots/nobody/data")).status).toBe(404);
    expect((await call("GET", "/api/bots/bot-1/data/nothing")).status).toBe(400);
  });

  it("asks which conversation, and answers one it cannot show the same way whatever the reason, opening no database", async () => {
    const asked: string[] = [], opened: string[] = [];
    const { raw, database } = await serve({
      conversation: (auth, botId, threadId) => { asked.push(`${auth.kind} ${botId} ${threadId}`); return threadId === "thread-a" ? { id: `${botId}--member-a`, audience: "member:a", scope: "member" } : null; },
      engine: { unavailable: () => null, forBot: async (id) => { opened.push(id); return database; } },
    });
    const requests: Array<[string, string, unknown?]> = [
      ["GET", ""], ["POST", "/page", { table: "orders", offset: 0, limit: 1 }], ["POST", "/run", { sql: "SELECT 1" }], ["POST", "/cancel", { cardId: "c_1" }],
      ["PATCH", "/cards/c_1", { title: "x" }], ["DELETE", "/cards/c_1"], ["GET", "/cards/c_1/image"], ["GET", "/tables/orders/stats"],
      ["GET", "/tables/orders/histogram?column=total"], ["POST", "/export", { table: "orders", format: "csv" }],
    ];
    const at = (path: string, thread: string) => `/api/bots/bot-1/data${path}${path.includes("?") ? "&" : "?"}thread=${thread}`;
    for (const [method, path, body] of requests) {
      const none = await raw(method, `/api/bots/bot-1/data${path}`, body);
      expect([none.status, none.body.error.code], `${method} ${path} without a conversation`).toEqual([400, "invalid_input"]);
      expect((await raw(method, at(path, ""), body)).status).toBe(400);
      expect(await raw(method, at(path, "someone-elses"), body), `${method} ${path}`).toMatchObject({ status: 404, body: { error: { code: "source_not_found", message: "no such conversation" } } });
    }
    expect(opened).toEqual([]);
    expect(database.calls).toEqual([]);
    expect(new Set(asked)).toEqual(new Set(["session bot-1 someone-elses"]));
    expect((await raw("GET", at("", "thread-a"))).status).toBe(200);
    expect(opened).toEqual(["bot-1--member-a"]);
    expect((await raw("GET", "/api/bots/nobody/data")).status, "an unknown bot comes first").toBe(404);
  });

  it("answers a table name that is not valid percent-encoding as a bad request, not a 500", async () => {
    const { call } = await serve();
    for (const path of [
      "/api/bots/bot-1/data/tables/%/stats",
      "/api/bots/bot-1/data/tables/%/histogram?column=total",
    ]) {
      const answer = await call("GET", path);
      expect(answer.status, path).toBe(400);
      expect(String(answer.body.error), path).not.toMatch(/URI malformed/);
    }
  });

  it("reads the sheet without writing it or telling every client about the catalog", async () => {
    const { call, frames, dir } = await serve();
    await call("GET", "/api/bots/bot-1/data");
    const read = await call("GET", "/api/bots/bot-1/data");
    expect(read.body.sheet).not.toHaveProperty("tables");
    expect(read.body.tables.map((table: { name: string }) => table.name)).toEqual(["orders"]);
    expect(frames).toEqual([]);
    expect(existsSync(join(dir, "bots", "bot-1", "sheet.json"))).toBe(false);
  });

  it("answers 503 engine_unavailable before touching anything when DuckDB cannot run", async () => {
    const { call, database } = await serve({ engine: { unavailable: () => "the DuckDB binding did not load", forBot: async () => { throw new Error("never"); } } });
    const reply = await call("GET", "/api/bots/bot-1/data");
    expect(reply.status).toBe(503);
    expect(reply.body).toEqual({ error: { code: "engine_unavailable", message: "the DuckDB binding did not load" } });
    expect(database.calls).toEqual([]);
  });

  it("answers 503 engine_busy with the sentence's key, for the client to translate", async () => {
    const busy = new DataFailure({ code: "engine_busy", message: "The data is busy right now. Try again in a moment.", retryable: true });
    const { call } = await serve({ engine: { unavailable: () => null, forBot: async () => Object.assign(new FakeDataDatabase("bot-1"), { listTables: async () => { throw busy; } }) } });
    const reply = await call("GET", "/api/bots/bot-1/data");
    expect(reply.status).toBe(503);
    expect(reply.body).toEqual({ error: busy.error, errorKey: "serverError.data.busy" });
  });

  it("turns the person's SQL into a card on the panel's connection, then edits, pages and deletes it", async () => {
    const { call, database, sheets, frames } = await serve();
    database.next = { columns: [{ name: "id", type: "INTEGER" }], rows: [[1], [2]], rowCount: 2 };
    const run = await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT id FROM orders", title: "Ids" });
    expect(run.status).toBe(200);
    expect(run.body.card).toMatchObject({ id: "c_1", by: "person", status: "ready", title: "Ids", result: "c_1", rowCount: 2 });
    expect(run.body.result).toMatchObject({ id: "c_1", rowCount: 2 });
    expect(database.calls.filter((entry) => entry.method === "materialise")).toEqual([expect.objectContaining({ connection: "panel", name: "c_1" })]);
    expect(frames.length).toBeGreaterThan(0);
    const page = await call("POST", "/api/bots/bot-1/data/page", { cardId: "c_1", offset: 0, limit: 10 });
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ rowCount: 2, offset: 0, rows: [[1], [2]] });
    expect(database.calls.at(-1)).toMatchObject({ method: "page", target: 'dmz_results."c_1"' });

    const chart = await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT * FROM orders", chart: { type: "bar", x: "id" }, cardId: "c_1" });
    expect(chart.status).toBe(200);
    expect(chart.body.card).toMatchObject({ id: "c_1", kind: "chart", vegaLite: { mark: "bar" }, title: "Ids" });
    expect(sheets.for("bot-1", { id: "bot-1", audience: "member:a", scope: "member" }).cards()).toHaveLength(1);

    const patched = await call("PATCH", "/api/bots/bot-1/data/cards/c_1", { title: "Orders by id", pinned: true });
    expect(patched.body.card).toMatchObject({ title: "Orders by id", pinned: true });
    expect((await call("PATCH", "/api/bots/bot-1/data/cards/c_1", { sql: "nope" })).status).toBe(400);

    const tablePage = await call("POST", "/api/bots/bot-1/data/page", { table: "orders", offset: 1, limit: 1 });
    expect(tablePage.body.rows).toEqual([[2, 3.25]]);
    expect((await call("POST", "/api/bots/bot-1/data/page", { table: "orders", cardId: "c_1", offset: 0, limit: 1 })).status).toBe(400);
    expect((await call("POST", "/api/bots/bot-1/data/page", { table: "orders", offset: 0, limit: 5000 })).status).toBe(400);
    expect((await call("POST", "/api/bots/bot-1/data/page", { cardId: "c_8", offset: 0, limit: 5 })).status).toBe(404);

    expect((await call("DELETE", "/api/bots/bot-1/data/cards/c_1")).body).toEqual({ ok: true });
    expect(database.calls.at(-1)).toMatchObject({ method: "dropResult", name: chart.body.card.result });
    expect((await call("DELETE", "/api/bots/bot-1/data/cards/c_1")).status).toBe(404);
  });

  it("pages column-filtered results through real DuckDB and rejects stale column names even with no text", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-data-column-filter-"));
    dirs.push(dir);
    const engine = createDataEngine({ dataDir: dir, botFolder: (id) => join(dir, id) });
    try {
      const { call } = await serve({ engine });
      const created = await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT range::INTEGER AS id, CASE WHEN range % 2 = 0 THEN 'needle' ELSE 'other' END AS label, CASE WHEN range % 2 = 1 THEN 'needle' ELSE 'other' END AS notes FROM range(30)" });
      expect(created.status).toBe(200);
      const query = { cardId: created.body.card.id, offset: 1, limit: 2, filter: "needle", sort: { column: "id", direction: "desc" } };
      const scoped = await call("POST", "/api/bots/bot-1/data/page", { ...query, filterColumn: "label" });
      expect(scoped).toMatchObject({ status: 200, body: { rowCount: 15, offset: 1, rows: [[26, "needle", "other"], [24, "needle", "other"]] } });
      expect((await call("POST", "/api/bots/bot-1/data/page", query)).body.rowCount).toBe(30);
      for (const filter of [undefined, ""]) {
        expect(await call("POST", "/api/bots/bot-1/data/page", { ...query, filter, filterColumn: "removed" })).toMatchObject({ status: 400, body: { error: { code: "invalid_input", message: expect.stringContaining("removed") } } });
      }
      for (const filterColumn of ["", "x".repeat(301), 1, null]) {
        expect((await call("POST", "/api/bots/bot-1/data/page", { ...query, filterColumn })).status).toBe(400);
      }
      expect((await call("POST", "/api/bots/bot-1/data/page", { ...query, filter: "", filterColumn: "label" })).body.rowCount).toBe(30);
    } finally {
      await engine.closeAll();
    }
  });

  it("maps refused SQL, missing tables and engine errors to the error envelope", async () => {
    const { call, database } = await serve();
    const refused = await call("POST", "/api/bots/bot-1/data/run", { sql: "DELETE FROM orders" });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: "write_refused", sql: "DELETE FROM orders" });
    const missing = await call("GET", "/api/bots/bot-1/data/tables/nope/stats");
    expect(missing.status).toBe(404);
    expect(missing.body.error).toMatchObject({ code: "table_not_found", candidates: ["orders"] });
    database.failNext = new DataFailure({ code: "sql_error", message: "Binder Error: no", line: 1 });
    const failed = await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT nope FROM orders" });
    expect(failed.status).toBe(422);
    expect(failed.body.error).toMatchObject({ code: "sql_error", line: 1 });
    expect((await call("POST", "/api/bots/bot-1/data/run", { sql: "" })).status).toBe(400);
    expect((await call("POST", "/api/bots/bot-1/data/run", "not json")).status).toBe(400);
    expect(dataErrorStatus("output_too_large")).toBe(422);
    expect(dataErrorStatus("timeout")).toBe(503);
  });

  it("marks an orphan running card cancelled without interrupting another card's query", async () => {
    const { call, database, sheets } = await serve();
    const sheet = sheets.for("bot-1", { id: "bot-1", audience: "member:a", scope: "member" });
    const running = await sheet.addCard({ kind: "table", title: "Slow", sql: "SELECT 1", by: "person" });
    const cancelled = await call("POST", "/api/bots/bot-1/data/cancel", { cardId: running.id });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.card).toMatchObject({ id: running.id, status: "failed", error: { code: "cancelled" } });
    expect(database.interrupted).toEqual([]);
    expect((await call("POST", "/api/bots/bot-1/data/cancel", { cardId: "c_77" })).status).toBe(404);
  });

  it("keeps simple and raw chart specs when live SQL edits omit them, with no intermediate frames", async () => {
    const { call, sheets, frames } = await serve();
    for (const spec of [{ chart: { type: "bar", x: "id" } }, { vegaLite: { mark: "point" } }]) {
      const created = await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT * FROM orders", ...spec });
      expect(created.status).toBe(200);
      const id = created.body.card.id;
      const before = frames.length;
      const edited = await call("POST", "/api/bots/bot-1/data/run", { cardId: id, sql: "SELECT * FROM orders LIMIT 2", live: true });
      expect(edited.status).toBe(200);
      expect(edited.body.card).toMatchObject({ id, kind: "chart", status: "ready", ...spec });
      expect(frames.length - before).toBe(1);
      const good = sheets.for("bot-1", { id: "bot-1", audience: "member:a", scope: "member" }).card(id);
      expect((await call("POST", "/api/bots/bot-1/data/run", { cardId: id, sql: "", live: true })).status).toBe(400);
      expect(sheets.for("bot-1", { id: "bot-1", audience: "member:a", scope: "member" }).card(id)).toBe(good);
      expect(frames.length - before).toBe(1);
    }
    expect((await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT 1", live: true })).status).toBe(400);
  });

  it("cancels superseded native queries and disconnected edits while preserving the last committed result", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-data-live-native-"));
    dirs.push(dir);
    const engine = createDataEngine({ dataDir: dir, botFolder: (id) => join(dir, id) });
    try {
      const database = await engine.forBot("bot-1");
      const { call, sheets, base } = await serve({ engine });
      const initial = await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT 1 AS n" });
      expect(initial.status).toBe(200);
      let started = deferred();
      const materialise = database.materialise.bind(database);
      database.materialise = (sql, name, options) => {
        if (sql.includes("100000000")) started.resolve();
        return materialise(sql, name, options);
      };
      const slowSql = "SELECT count(*) AS n FROM range(100000000) x, range(100000000) y";
      const older = call("POST", "/api/bots/bot-1/data/run", { cardId: "c_1", sql: slowSql, live: true });
      await started.promise;
      const latest = await call("POST", "/api/bots/bot-1/data/run", { cardId: "c_1", sql: "SELECT 9 AS n", live: true });
      expect(latest.status).toBe(200);
      expect((await older).body.error.code).toBe("cancelled");
      expect((await call("POST", "/api/bots/bot-1/data/page", { cardId: "c_1", offset: 0, limit: 10 })).body.rows).toEqual([[9]]);
      const good = sheets.for("bot-1", { id: "bot-1", audience: "member:a", scope: "member" }).card("c_1");

      started = deferred();
      const abort = new AbortController();
      const disconnected = fetch(`${base}/api/bots/bot-1/data/run?thread=thread-a`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: abort.signal,
        body: JSON.stringify({ cardId: "c_1", sql: slowSql, live: true }),
      }).catch((error: Error) => error);
      await started.promise;
      abort.abort();
      expect(await disconnected).toBeInstanceOf(Error);
      // The queued health query can finish only after the abandoned native query is interrupted.
      await database.run("SELECT 1", { connection: "panel", timeoutMs: 1_000 });
      expect(sheets.for("bot-1", { id: "bot-1", audience: "member:a", scope: "member" }).card("c_1")).toBe(good);
      await expect.poll(async () => (await database.run("SELECT table_name FROM information_schema.tables WHERE table_schema = 'dmz_results'", { connection: "bot" })).rows).toEqual([[good!.result]]);
    } finally {
      await engine.closeAll();
    }
  }, 15_000);

  it("serves the explorer's stats and histograms by resolved table", async () => {
    const { call, database } = await serve();
    const stats = await call("GET", "/api/bots/bot-1/data/tables/ORDERS/stats");
    expect(stats.status).toBe(200);
    expect(stats.body).toMatchObject({ rowCount: 3 });
    expect(database.calls.at(-1)).toMatchObject({ method: "stats", target: '"orders"' });
    const histogram = await call("GET", "/api/bots/bot-1/data/tables/orders/histogram?column=total&bins=10");
    expect(histogram.status).toBe(200);
    expect(histogram.body.bins).toHaveLength(2);
    expect((await call("GET", "/api/bots/bot-1/data/tables/orders/histogram")).status).toBe(400);
  });

  it("takes no destination from the caller and renders a chart card's image", async () => {
    const { call } = await serve();
    await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT id FROM orders", title: "Ids" });
    expect((await call("POST", "/api/bots/bot-1/data/export", { cardId: "c_1", format: "csv", path: "/tmp/x.csv" })).status).toBe(400);
    const notChart = await call("GET", "/api/bots/bot-1/data/cards/c_1/image");
    expect(notChart.status).toBe(400);

    await call("POST", "/api/bots/bot-1/data/run", { sql: "SELECT * FROM orders", chart: { type: "pie", x: "id" }, title: "Share" });
    const png = await call("GET", "/api/bots/bot-1/data/cards/c_2/image?theme=dark&width=640&scale=2");
    expect(png.status).toBe(200);
    expect(png.type).toBe("image/png");
    expect((png.body as Buffer).toString()).toBe("png 3 dark 640 2");
    const svg = await call("GET", "/api/bots/bot-1/data/cards/c_2/image?format=svg");
    expect(svg.type).toContain("image/svg+xml");
    expect((svg.body as Buffer).toString()).toBe("<svg>3</svg>");
    expect((await call("GET", "/api/bots/bot-1/data/cards/c_9/image")).status).toBe(404);
  });
});

describe("which bots of a room have data", () => {
  const room = { threadId: "room-thread", memberIds: ["with", "empty", "unseen", "gone"] };
  const ask = async (overrides: Partial<DataRouteDeps> = {}, path = "/api/groups/r1/data") => {
    const asked: string[] = [];
    const served = await serve({
      bot: (id) => (id === "gone" ? undefined : { id }),
      engine: { unavailable: () => "no engine", forBot: async (id) => { throw new Error(`opened ${id}`); } },
      room: (_auth, id) => (id === "r1" ? room : null),
      conversation: (_auth, botId, threadId) => (threadId === room.threadId && botId !== "unseen" ? { id: `layer-${botId}`, audience: "room:r1", scope: "room:r1" } : null),
      hasData: (layer) => { asked.push(layer); return layer !== "layer-empty"; },
      ...overrides,
    });
    const answer = await served.raw("GET", path);
    return { answer, asked };
  };

  it("names only the members with data that the person reaches in the room, and opens no database", async () => {
    const { answer, asked } = await ask();
    expect([answer.status, answer.body]).toEqual([200, { bots: ["with"] }]);
    expect(asked).toEqual(["layer-with", "layer-empty"]);
  });

  it("answers a room the person does not see as one that is not there", async () => {
    const { answer, asked } = await ask({}, "/api/groups/other/data");
    expect([answer.status, answer.body]).toEqual([404, { error: "no such channel" }]);
    expect(asked).toEqual([]);
  });
});
