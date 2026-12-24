// data_load reaches public addresses only: nothing is opened for an internal one (2026-12-23-06).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDataEngine } from "./engine.ts";
import { DataSheetStore } from "./sheet.ts";
import { loadData, type DataContext, type LoadInput } from "./tools.ts";
import { DataFailure, type LoadFrom } from "./types.ts";

function context(extra: Record<string, unknown> = {}) {
  const load = vi.fn(async () => undefined);
  const ctx = { database: { listTables: async () => [], load }, signal: new AbortController().signal, connection: "bot", by: "bot", ...extra } as unknown as DataContext;
  return { ctx, load };
}

async function refusalOf(ctx: DataContext, input: LoadInput): Promise<string> {
  const error = await loadData(ctx, input).then(() => null, (thrown: unknown) => thrown);
  return error instanceof DataFailure ? error.error.message : "loaded";
}

const servers: Server[] = [];
afterEach(() => { for (const server of servers.splice(0)) server.close(); });

describe("data_load of an internal address", () => {
  it.each<[string, LoadInput]>([
    ["this server", { source: "http://127.0.0.1:8899/a.csv" }],
    ["localhost", { source: "http://localhost/a.csv" }],
    ["a private network", { source: "https://10.0.0.5/a.parquet" }],
    ["cloud metadata", { source: "http://169.254.169.254/latest/a.json" }],
    ["IPv6 loopback", { source: "http://[::1]/a.csv" }],
    ["an IPv4-mapped address", { source: "http://[::ffff:192.168.0.10]/a.csv" }],
    ["a Postgres server", { source: "postgres://bob:hunter2@10.1.2.3:5432/shop" }],
    ["a MySQL server", { source: "mysql://bob:hunter2@192.168.1.4/shop" }],
    ["a database with no host", { source: "postgres:///shop" }],
    ["a host given in the query", { source: "postgres://bob@example.com/shop?hostaddr=127.0.0.1" }],
    ["a connection string that is not an address", { source: "host=127.0.0.1 dbname=shop", kind: "postgres" }],
    ["a host MySQL would read after a #", { source: "mysql://93.184.216.34#@127.0.0.1/shop" }],
    ["a host Postgres would read after the first @", { source: "postgres://bob:x@127.0.0.1:5432@example.com/shop" }],
    ["a list of hosts", { source: "postgres://bob@93.184.216.34,127.0.0.1/shop" }],
    ["a socket parameter", { source: "mysql://bob@93.184.216.34/shop?socket=%2Ftmp%2Fmysql.sock" }],
    ["an Azure address on an internal host", { source: "az://10.0.0.5/container/a.parquet", kind: "parquet" }],
    ["an S3 endpoint of the caller's", { source: "s3://bucket/a.parquet?s3_endpoint=127.0.0.1:9000" }],
  ])("refuses %s before anything is opened", async (_label, input) => {
    const { ctx, load } = context();
    const said = await refusalOf(ctx, input);
    expect(said).toContain("public addresses only");
    expect(said).not.toContain("hunter2");
    expect(load).not.toHaveBeenCalled();
  });

  it("tells how to write a key=value connection string as an address", async () => {
    const said = await refusalOf(context().ctx, { source: "host=db.example.com dbname=shop", kind: "postgres" });
    expect(said).toContain("postgres://user:password@host:5432/database");
  });

  it("pins Postgres to the address it checked, keeping the name", async () => {
    const statements: string[] = [];
    const { ctx } = context({ network: { resolve: async () => [{ address: "93.184.216.34", family: 4 }] } });
    ctx.database.load = (async (_from: unknown, _options: unknown, work: (loader: unknown) => Promise<unknown>) =>
      work({ run: async (sql: string) => { statements.push(sql); if (sql.startsWith("ATTACH")) throw new Error("stop"); return { rows: [] }; } })) as never;
    await refusalOf(ctx, { source: "postgres://bob:hunter2@db.example.com/shop?sslmode=verify-full" });
    expect(statements.at(-1)).toContain("ATTACH 'postgres://bob:hunter2@db.example.com/shop?sslmode=verify-full&hostaddr=93.184.216.34'");
  });

  it("downloads a public file itself and hands DuckDB the copy, with the address's sign-in as a header", async () => {
    const asked: string[] = [];
    const server = createServer((request, response) => { asked.push(`${request.url} ${request.headers.authorization}`); response.end("id\n1\n"); });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const folder = mkdtempSync(join(tmpdir(), "dmz-load-address-"));
    let saved = "";
    const { ctx } = context({ network: { isBlocked: () => false } });
    ctx.database.load = (async (from: LoadFrom) => {
      if (from.kind !== "download") throw new Error(`loaded as ${from.kind}`);
      const path = join(folder, `source${from.suffix}`);
      await from.save(path);
      saved = `${from.suffix} ${readFileSync(path, "utf8")}`;
      throw new Error("stop");
    }) as never;
    await refusalOf(ctx, { source: `http://bob:hunter2@127.0.0.1:${(server.address() as AddressInfo).port}/sales.csv?page=1` });
    rmSync(folder, { recursive: true, force: true });
    expect(saved).toBe(".csv id\n1\n");
    expect(asked).toEqual([`/sales.csv?page=1 Basic ${Buffer.from("bob:hunter2").toString("base64")}`]);
  });

  it("loads a file from an address into a real table, with no DuckDB extension", async () => {
    const server = createServer((_request, response) => response.end("id,name\n1,one\n2,two\n"));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const root = mkdtempSync(join(tmpdir(), "dmz-load-address-"));
    const engine = createDataEngine({ botFolder: (botId) => join(root, botId), dataDir: join(root, "data") });
    try {
      const database = await engine.forBot("bot");
      const ctx = { database, sheet: new DataSheetStore({ botId: "bot", dir: join(root, "sheet") }), signal: new AbortController().signal, connection: "bot", by: "bot", network: { isBlocked: () => false } } as unknown as DataContext;
      const loaded = await loadData(ctx, { source: `http://127.0.0.1:${(server.address() as AddressInfo).port}/people.csv` });
      expect(loaded.tables).toMatchObject([{ name: "people", rowCount: 2 }]);
      expect(readdirSync(join(root, "bot", "data-tmp", "stage"))).toEqual([]);
    } finally {
      await engine.closeAll();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a public address that redirects to an internal one", async () => {
    const server = createServer((_request, response) => { response.writeHead(302, { location: "http://169.254.169.254/a.csv" }).end(); });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    // Loopback stands in for a public address here.
    const { ctx } = context({ network: { isBlocked: (address: string) => address !== "127.0.0.1" } });
    ctx.database.load = (async (from: LoadFrom) => { if (from.kind === "download") await from.save(join(tmpdir(), "dmz-load-address-never")); }) as never;
    const said = await refusalOf(ctx, { source: `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.csv` });
    expect(said).toContain("public addresses only");
  });
});
