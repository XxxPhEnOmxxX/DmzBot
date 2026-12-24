// data_load against a real Postgres and a real MySQL, which only the CI's "database load" job has (docs/ci.md): it creates
// the tables of server/testing/fixtures/databases/ and names each server in these variables. Elsewhere this file skips.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { useDownloadedExtensions } from "../testing/duckdb-extensions.ts";
import { createDataEngine } from "./engine.ts";
import { dataFiles } from "./files.ts";
import { DataSheetStore } from "./sheet.ts";
import { runDataTool, type DataContext } from "./tools.ts";
import type { BotDatabase } from "./types.ts";

const SERVERS = [
  { type: "postgres", url: process.env.DMZ_TEST_POSTGRES_URL, tables: ["archive.old_orders", "public.customers", "public.orders"] },
  { type: "mysql", url: process.env.DMZ_TEST_MYSQL_URL, tables: ["shop.customers", "shop.orders"] },
];

describe.runIf(process.env.DMZ_TEST_DUCKDB_EXTENSIONS === "1" && SERVERS.every((server) => server.url)).each(SERVERS)("data_load of a real $type", ({ type, url, tables }) => {
  let root: string;
  let engine: ReturnType<typeof createDataEngine>;
  let sheet: DataSheetStore;
  let database: BotDatabase;
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), `dmz-${type}-server-`));
    useDownloadedExtensions(join(root, "data"));
    engine = createDataEngine({ botFolder: (botId) => join(root, "bots", botId), dataDir: join(root, "data") });
    sheet = new DataSheetStore({ botId: "bot", dir: join(root, "sheets") });
    database = await engine.forBot("bot");
  });
  afterAll(async () => { await engine.closeAll(); rmSync(root, { recursive: true, force: true }); });

  const load = (args: Record<string, unknown>) => runDataTool({
    database, sheet, exportRoots: () => [], files: dataFiles({ roots: [], attached: () => [] }), network: { isBlocked: () => false }, signal: new AbortController().signal, connection: "bot", by: "bot",
  } as unknown as DataContext, "data_load", { source: url, ...args });
  const rowsOf = async (sql: string) => (await database.run(sql, { connection: "bot" })).rows;
  const tableNames = async () => (await database.listTables()).map((table) => table.name).sort();
  const ORDERS = "SELECT id::INTEGER, customer_id::INTEGER, note, total::VARCHAR, placed::VARCHAR FROM orders ORDER BY id";
  const ORDER_ROWS = [[1, 1, "entrega às 9h", "1234.50", "2026-01-31"], [2, 2, null, "0.05", "2026-02-28"], [3, 1, "", "-10.00", "2026-12-23"]];

  // First, so that MySQL has no earlier sign-in of this user to answer from: its first one takes the longer exchange.
  it("refuses a wrong password, repeating neither it nor the address's", async () => {
    const wrong = new URL(url!);
    const right = wrong.password;
    wrong.password = "wrong-synthetic-password";
    const got = await load({ source: wrong.href });
    const said = JSON.stringify(got);
    expect(got.isError, said).toBe(true);
    expect(said).toMatch(/password authentication failed|Access denied/);
    expect(said).not.toContain("wrong-synthetic-password");
    expect(said).not.toContain(right);
    expect(await tableNames()).toEqual([]);
  }, 60_000);

  it("copies one table named by sheet, and only it", async () => {
    const got = await load({ sheet: "customers", name: "clients" });
    expect(got.isError, JSON.stringify(got)).not.toBe(true);
    expect(await tableNames()).toEqual(["clients"]);
    expect(await rowsOf("SELECT id::INTEGER, name FROM clients ORDER BY id")).toEqual([[1, "Conceição"], [2, "João"]]);
    await database.run("DROP TABLE clients", { connection: "bot" });
  }, 60_000);

  it("lists every table but the server's own, and copies each row as it is", async () => {
    const got = await load({});
    expect(got.isError, JSON.stringify(got)).not.toBe(true);
    const names = tables.map((table) => table.split(".")[1]!);
    expect(await tableNames()).toEqual([...names].sort());
    expect(sheet.sheet().sources.map((source) => source.options?.table).sort()).toEqual(expect.arrayContaining(tables));
    expect(await rowsOf(ORDERS)).toEqual(ORDER_ROWS);
  }, 60_000);

  it("leaves the server's rows as they were: a change to the copy is gone after the next load", async () => {
    await database.run("DELETE FROM orders", { connection: "bot" });
    expect(await rowsOf(ORDERS)).toEqual([]);
    const got = await load({ sheet: "orders" });
    expect(got.isError, JSON.stringify(got)).not.toBe(true);
    expect(await rowsOf(ORDERS)).toEqual(ORDER_ROWS);
  }, 60_000);

  it("keeps the password in no answer, no source on the sheet and no file", async () => {
    const { password } = new URL(url!);
    const got = await load({ sheet: "orders" });
    await database.close();
    expect(JSON.stringify(got)).not.toContain(password);
    expect(JSON.stringify(sheet.sheet())).not.toContain(password);
    const written = ["bots", "sheets"].flatMap((folder) => readdirSync(join(root, folder), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
    expect(written.length).toBeGreaterThan(0);
    for (const entry of written) expect(readFileSync(join(entry.parentPath, entry.name)).includes(password), entry.name).toBe(false);
  }, 60_000);
});
