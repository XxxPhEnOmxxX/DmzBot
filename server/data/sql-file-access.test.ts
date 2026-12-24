import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pageRpc, type PageRpcDeps } from "../routes/bot-page-rpc.ts";
import { useDownloadedExtensions } from "../testing/duckdb-extensions.ts";
import { FakeDataDatabase } from "../testing/fake-data-database.ts";
import { createDataEngine, nativeRequire } from "./engine.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { dataFiles } from "./files.ts";
import { NO_FILES_MESSAGE } from "./lane.ts";
import { DataSheetStore } from "./sheet.ts";
import { loadData, runDataTool, type DataContext } from "./tools.ts";
import type { BotDatabase } from "./types.ts";

const SECRET = "valor-da-pessoa-a";
const root = mkdtempSync(join(tmpdir(), "dmz-sql-files-"));
const outside = join(root, "outside");
const folder = (botId: string) => join(root, "bots", botId);
const engine = createDataEngine({ botFolder: folder, dataDir: join(root, "data") });
const file = (name: string) => join(outside, name);
const run = (db: BotDatabase, sql: string) => db.run(sql, { connection: "bot" });
const outcome = async (work: Promise<unknown>) => work.then((value) => JSON.stringify(value), (error: Error) => `refused: ${error.message}`);
let db: BotDatabase;

beforeAll(async () => {
  mkdirSync(outside, { recursive: true });
  writeFileSync(file("a.csv"), `id,v\n1,${SECRET}\n`);
  writeFileSync(file("a.json"), JSON.stringify({ v: SECRET }));
  const other = await engine.forBot("other");
  await run(other, `CREATE TABLE t AS SELECT '${SECRET}' AS v`);
  await other.close();
  db = await engine.forBot("bot");
  await run(db, "SELECT 1");
  symlinkSync(file("a.csv"), join(folder("bot"), "link.csv"));
});
afterAll(async () => { await engine.closeAll(); rmSync(root, { recursive: true, force: true }); });

describe("a bot's SQL opens no file and no address", () => {
  it.each([
    ["read_text", () => `SELECT * FROM read_text('${file("a.json")}')`],
    ["read_blob", () => `SELECT decode(content) FROM read_blob('${file("a.json")}')`],
    ["read_csv", () => `SELECT * FROM read_csv('${file("a.csv")}')`],
    ["read_json_auto", () => `SELECT * FROM read_json_auto('${file("a.json")}')`],
    ["a path as a table", () => `SELECT * FROM '${file("a.csv")}'`],
    ["query()", () => `SELECT * FROM query('SELECT * FROM read_text(''${file("a.json")}'')')`],
    ["file://", () => `SELECT * FROM read_text('file://${file("a.json")}')`],
    ["..", () => `SELECT * FROM read_text('${folder("bot")}/../../outside/a.json')`],
    ["a symlink", () => `SELECT * FROM read_csv('${join(folder("bot"), "link.csv")}')`],
    ["another bot's database by path", () => `SELECT * FROM '${join(folder("other"), "data.duckdb")}'`],
    ["read_duckdb", () => `SELECT * FROM read_duckdb('${join(folder("other"), "data.duckdb")}', table_name = 't')`],
  ])("%s", async (_name, sql) => {
    const got = await outcome(run(db, sql()));
    expect(got).toBe(`refused: ${NO_FILES_MESSAGE}`);
    expect(got).not.toContain(SECRET);
  });

  it("glob lists no folder", async () => {
    expect(await outcome(run(db, `SELECT * FROM glob('${outside}/*')`))).toMatch(/^refused: /);
  });

  it("ATTACH opens no other database", async () => {
    expect(await outcome(run(db, `ATTACH '${join(folder("other"), "data.duckdb")}' AS other (READ_ONLY)`))).toMatch(/^refused: /);
  });

  it("COPY TO writes nothing outside", async () => {
    expect(await outcome(run(db, `COPY (SELECT 1) TO '${file("written.csv")}'`))).toMatch(/^refused: /);
    expect(existsSync(file("written.csv"))).toBe(false);
  });

  it.each(["httpfs", "sqlite_scanner", "postgres_scanner", "mysql_scanner", "azure"])("LOAD %s is refused, not merely missing", async (extension) => {
    expect(await outcome(run(db, `LOAD ${extension}`))).toBe(`refused: ${NO_FILES_MESSAGE}`);
  });

  it("an address is refused before any connection", async () => {
    expect(await outcome(run(db, "SELECT * FROM read_csv('http://127.0.0.1:1/x.csv')"))).toBe(`refused: ${NO_FILES_MESSAGE}`);
  });

  it.each([
    "SET enable_external_access = true", "RESET enable_external_access", "SET GLOBAL allowed_directories = ['/']", "RESET allowed_directories",
    "SET lock_configuration = false", "RESET lock_configuration", "SET temp_directory = '/tmp'", "SET log_query_path = '/tmp/x'",
  ])("%s is refused by the lock", async (sql) => {
    expect(await outcome(run(db, sql))).toContain("the configuration has been locked");
  });
});

describe("what a turn saved over a file", () => {
  const make = {
    view: () => `CREATE OR REPLACE VIEW saved_view AS SELECT content FROM read_text('${file("a.json")}')`,
    table: () => `CREATE OR REPLACE TABLE saved_table AS SELECT content FROM read_text('${file("a.json")}')`,
    macro: () => `CREATE OR REPLACE MACRO saved_macro() AS TABLE SELECT content FROM read_text('${file("a.json")}')`,
  };
  it.each(["view", "table", "macro"] as const)("a new %s is refused", async (kind) => {
    expect(await outcome(run(db, make[kind]()))).toMatch(/^refused: /);
  });

  it("a page reads nothing through a view", async () => {
    await outcome(run(db, make.view()));
    const deps = { data: { unavailable: () => null, forConversation: () => engine.forBot("bot") }, apps: { declaredUses: () => ["data"], declaredConnectors: () => [], paused: () => false } } as unknown as PageRpcDeps;
    const got = await pageRpc(deps, { botId: "bot", threadId: "thread-b", messageId: "m", method: "dmzbot/data/query", params: { sql: "SELECT * FROM saved_view" } });
    expect(JSON.stringify(got.body)).not.toContain(SECRET);
  });
});

/** A database file from before the limit, written by an instance that has none. */
async function writeUnlimited(botId: string, statements: string[]) {
  const duckdb = nativeRequire()("@duckdb/node-api") as typeof import("@duckdb/node-api");
  mkdirSync(folder(botId), { recursive: true });
  const instance = await duckdb.DuckDBInstance.create(join(folder(botId), "data.duckdb"));
  const connection = await instance.connect();
  for (const sql of statements) await connection.run(sql);
  connection.closeSync();
  instance.closeSync();
}

const contextFor = (botId: string, database: BotDatabase, roots: string[], attached: string[] = []) => ({
  database, sheet: new DataSheetStore({ botId, dir: join(root, "sheets", botId) }), exportRoots: () => [join(root, "exports")],
  files: dataFiles({ roots, attached: () => attached.map((path) => ({ path, name: "attached" })) }),
  signal: new AbortController().signal, connection: "bot", by: "bot",
}) as unknown as DataContext;
const stagesOf = (botId: string) => readdirSync(join(folder(botId), "data-tmp", "stage"));

describe("a database that already holds a view and a macro over a file", () => {
  it("reads neither, and the broken view hides no other table and stops no load", async () => {
    await writeUnlimited("old", [
      "CREATE TABLE good AS SELECT 1 AS n",
      `CREATE VIEW old_view AS SELECT content FROM read_text('${file("a.json")}')`,
      `CREATE MACRO old_macro() AS TABLE SELECT content FROM read_text('${file("a.json")}')`,
    ]);
    const old = await engine.forBot("old");
    for (const sql of ["SELECT * FROM old_view", "SELECT * FROM old_macro()"]) expect(await outcome(run(old, sql))).toBe(`refused: ${NO_FILES_MESSAGE}`);
    expect((await old.listTables()).map(({ name, rowCount }) => [name, rowCount])).toEqual([["good", 1], ["old_view", 0]]);
    expect(await outcome(old.page("old_view", { offset: 0, limit: 5 }))).toBe(`refused: ${NO_FILES_MESSAGE}`);
    const work = join(root, "work-old");
    mkdirSync(work);
    writeFileSync(join(work, "new.csv"), "n\n7\n");
    const loaded = await loadData(contextFor("old", old, [work]), { source: join(work, "new.csv"), name: "fresh" });
    expect(loaded.tables).toMatchObject([{ name: "fresh", rowCount: 1 }]);
  });
});

describe("data_load's reach", () => {
  const work = join(root, "work");
  const refusedSource = { structuredContent: { code: "source_not_found" } };
  beforeAll(() => {
    mkdirSync(join(work, ".dmzbot-secrets"), { recursive: true });
    writeFileSync(join(work, "one.csv"), "v\n1\n");
    writeFileSync(join(work, ".dmzbot-secrets", "token.csv"), `v\n${SECRET}\n`);
    symlinkSync(file("a.csv"), join(work, "link.csv"));
    symlinkSync(outside, join(work, "linked"));
    const sqlite = new DatabaseSync(file("a.sqlite"));
    sqlite.exec(`CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('${SECRET}')`);
    sqlite.close();
    symlinkSync(file("a.sqlite"), join(work, "link.sqlite"));
  });

  // The sqlite extension ignores allowed_directories (DuckDB 1.5.6): only this check keeps an outside file from it.
  it.each([
    ["by path", () => file("a.sqlite")], ["through a symlink", () => join(work, "link.sqlite")], ["through ..", () => `${work}/../outside/a.sqlite`],
  ])("an outside sqlite file %s never reaches a loader", async (_name, source) => {
    const database = new FakeDataDatabase();
    expect(await runDataTool(contextFor("fake", database, [work]), "data_load", { source: source(), kind: "sqlite" })).toMatchObject(refusedSource);
    expect(database.loads).toEqual([]);
  });

  it.each([
    ["a file", () => ({ source: file("a.csv") })], ["a file as a url", () => ({ source: file("a.csv"), kind: "url" })],
    ["file://", () => ({ source: `file://${file("a.csv")}`, kind: "url" })],
    ["a folder", () => ({ source: outside })], ["a glob", () => ({ source: `${outside}/*.csv` })],
    ["a glob that climbs out", () => ({ source: `${work}/*/../../outside/*.csv` })],
    ["a glob through a symlink", () => ({ source: `${work}/linked/*.csv` })], ["a glob over symlinks", () => ({ source: `${work}/link*.csv` })],
    ["a symlink", () => ({ source: join(work, "link.csv") })], ["a secret", () => ({ source: join(work, ".dmzbot-secrets", "token.csv") })],
  ])("refuses %s outside and stages nothing", async (_name, args) => {
    const got = await runDataTool(contextFor("bot", db, [work]), "data_load", { ...args(), name: "taken" });
    expect(got.isError, JSON.stringify(got)).toBe(true);
    expect(JSON.stringify(got)).not.toContain(SECRET);
    expect((await db.listTables()).map((table) => table.name)).not.toContain("taken");
    expect(stagesOf("bot")).toEqual([]);
  });

  it("says the same of a missing file and one out of reach", async () => {
    const say = async (source: string) => (await runDataTool(contextFor("bot", db, [work]), "data_load", { source })).content[0]!.text.replaceAll(source, "X");
    expect(await say(file("a.csv"))).toBe(await say(file("missing.csv")));
  });

  it("skips a folder's secrets and loads the rest", async () => {
    const tidy = join(root, "tidy");
    mkdirSync(join(tidy, ".dmzbot-secrets"), { recursive: true });
    writeFileSync(join(tidy, "one[1].csv"), "v\n1\n");
    writeFileSync(join(tidy, ".dmzbot-secrets", "token.csv"), `v\n${SECRET}\n`);
    symlinkSync(join(tidy, ".dmzbot-secrets", "token.csv"), join(tidy, "plain-name.csv"));
    const loaded = await loadData(contextFor("bot", db, [tidy]), { source: tidy, name: "tidy" });
    expect(loaded.tables).toMatchObject([{ rowCount: 1 }]);
    expect((await run(db, "SELECT * FROM tidy")).rows).toEqual([["1", join(tidy, "one[1].csv")]]);
  });

  it("takes an attachment only when this conversation carries it, and reads the copy", async () => {
    mkdirSync(ATTACHMENTS_DIR, { recursive: true });
    const mine = join(ATTACHMENTS_DIR, "sql-reach-mine.csv"), other = join(ATTACHMENTS_DIR, "sql-reach-other.csv");
    for (const path of [mine, other]) writeFileSync(path, "v\n1\n");
    try {
      const ctx = contextFor("bot", db, [work], [mine]);
      expect((await loadData(ctx, { source: mine, name: "one" })).tables).toMatchObject([{ rowCount: 1 }]);
      expect(await runDataTool(ctx, "data_load", { source: other })).toMatchObject(refusedSource);
      expect(await runDataTool(ctx, "data_load", { source: `${ATTACHMENTS_DIR}/*.csv` })).toMatchObject(refusedSource);
    } finally { for (const path of [mine, other]) rmSync(path, { force: true }); }
    expect(stagesOf("bot")).toEqual([]);
  });

  it("clears the stage when the load fails, and names the caller's file in the failure", async () => {
    writeFileSync(join(work, "bad.parquet"), "not parquet");
    const failed = await outcome(loadData(contextFor("bot", db, [work]), { source: join(work, "bad.parquet") }));
    expect(failed).toMatch(/^refused: /);
    expect(failed).toContain(join(work, "bad.parquet"));
    expect(failed).not.toContain("data-tmp");
    expect(stagesOf("bot")).toEqual([]);
  });

  it("clears the stage when the caller cancels", async () => {
    const cancel = new AbortController();
    const load = db.load({ kind: "folder", roots: [work] }, { connection: "bot", signal: cancel.signal }, async (loader) => {
      expect(stagesOf("bot")).toHaveLength(1);
      cancel.abort();
      await loader.create("cancelled", "range(3)", true);
    });
    await expect(load).rejects.toThrow();
    expect(stagesOf("bot")).toEqual([]);
    expect((await db.listTables()).map((table) => table.name)).not.toContain("cancelled");
  });

  it("sweeps what an earlier process left in the stage", async () => {
    mkdirSync(join(folder("swept"), "data-tmp", "stage", "left"), { recursive: true });
    await run(await engine.forBot("swept"), "SELECT 1");
    expect(stagesOf("swept")).toEqual([]);
  });
});

describe("the loader runs only SQL this server composed", () => {
  // What is left of a statement without its quoted literals and identifiers: hostile text must not change it.
  const skeleton = (sql: string) => sql.replace(/'(?:[^']|'')*'/g, "'…'").replace(/"(?:[^"]|"")*"/g, '"…"');
  const HOSTILE = [`x'); DROP TABLE t; --`, `x"; ATTACH 'y' AS z; --`, `'' OR 1=1 /*`, `\\'; SELECT 1; --`, `$$; SELECT 1; $$`, `E'\\''; SELECT 1; --`, "x\n; SELECT 1"];
  const work = join(root, "hostile");
  const statements = async (args: Record<string, unknown>) => {
    const database = new FakeDataDatabase();
    const got = await runDataTool(contextFor(`fake-${Math.random()}`, database, [work]), "data_load", args);
    expect(got.isError, JSON.stringify(got)).not.toBe(true);
    return database.calls.filter((call) => call.method === "run").map((call) => skeleton(call.sql!));
  };
  beforeAll(() => { mkdirSync(work); for (const name of ["plain.xlsx", "plain.csv"]) writeFileSync(join(work, name), "v\n1\n"); });

  it.each(HOSTILE)("%j as a file name, sheet, delimiter, address, connection and table", async (text) => {
    const flat = text.replaceAll("/", "_");
    for (const extension of ["csv", "xlsx"]) {
      writeFileSync(join(work, `${flat}.${extension}`), "v\n1\n");
      expect(await statements({ source: join(work, `${flat}.${extension}`) })).toEqual(await statements({ source: join(work, `plain.${extension}`) }));
    }
    const same = async (hostile: Record<string, unknown>, plain: Record<string, unknown>) => expect(await statements(hostile)).toEqual(await statements(plain));
    await same({ source: join(work, "plain.xlsx"), sheet: text }, { source: join(work, "plain.xlsx"), sheet: "S" });
    await same({ source: join(work, "plain.csv"), options: { delimiter: text.slice(0, 4) } }, { source: join(work, "plain.csv"), options: { delimiter: "," } });
    await same({ source: `https://example.com/${text}`, kind: "csv" }, { source: "https://example.com/a", kind: "csv" });
    // A database address takes no space or delimiter written as it is; quotes still go in raw.
    const db = `postgres://93.184.216.34/${encodeURIComponent(text)}`;
    await same({ source: db, sheet: text }, { source: "postgres://93.184.216.34/a", sheet: "t" });
    await same({ source: db }, { source: "postgres://93.184.216.34/a" });
  });

  it("takes no table name that is not a plain identifier", async () => {
    for (const name of HOSTILE) expect(await runDataTool(contextFor("fake", new FakeDataDatabase(), [work]), "data_load", { source: join(work, "plain.csv"), name })).toMatchObject({ structuredContent: { code: "invalid_input" } });
  });
});

// Opt-in: downloads DuckDB's signed extensions into this test's own folder. The CI's "database load" job runs it.
describe.runIf(process.env.DMZ_TEST_DUCKDB_EXTENSIONS === "1")("with the real extensions", () => {
  beforeAll(() => useDownloadedExtensions(join(root, "data")));
  it("exports xlsx in order, loads it and a sqlite file back, and the bot's instance has neither extension", async () => {
    const place = join(root, "exports");
    mkdirSync(place, { recursive: true });
    const ctx = contextFor("bot", db, [place]);
    await run(db, "CREATE OR REPLACE TABLE wide AS SELECT i AS id, hash(i) % 1000 AS h FROM range(20000) r(i)");
    const made = await runDataTool(ctx, "data_export", { sql: "SELECT * FROM wide ORDER BY h DESC, id", format: "xlsx" });
    expect(made.isError, JSON.stringify(made)).not.toBe(true);
    expect(made.structuredContent).toMatchObject({ rowCount: 20000 });
    const back = await loadData(ctx, { source: made.structuredContent!.path as string, name: "back" });
    expect(back.tables[0]).toMatchObject({ rowCount: 20000 });
    const rows = (await run(db, "SELECT h, id FROM back")).rows.map(([h, id]) => [Number(h), Number(id)]);
    expect(rows).toEqual([...rows].sort((a, b) => b[0]! - a[0]! || a[1]! - b[1]!));
    const sqlite = new DatabaseSync(join(place, "own.sqlite"));
    sqlite.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('own')");
    expect((await loadData(ctx, { source: join(place, "own.sqlite"), name: "own" })).tables).toMatchObject([{ rowCount: 1 }]);
    sqlite.close();
    expect(await outcome(run(db, `SELECT * FROM sqlite_scan('${join(place, "own.sqlite")}', 't')`))).toBe(`refused: ${NO_FILES_MESSAGE}`);
    expect(stagesOf("bot")).toEqual([]);
  }, 120_000);
});
