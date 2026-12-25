// data_load reaches public addresses only: nothing is opened for an internal one (2026-12-23-06).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setReleaseSource, type InternalAddress } from "../internal-addresses.ts";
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
afterEach(() => {
  setReleaseSource(null);
  for (const server of servers.splice(0)) server.close();
});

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

const release = (...entries: InternalAddress[]) => setReleaseSource({ entries: () => entries, ownPort: (port) => port === 8799 });
const entry = (scheme: InternalAddress["scheme"], host: string, port: number, address = host, use: InternalAddress["use"] = "data"): InternalAddress =>
  ({ use, scheme, host, port, addresses: [address] });

async function fileServer(answer: (url: string) => { status: number; location?: string } = () => ({ status: 200 })) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? "");
    const reply = answer(request.url ?? "");
    response.writeHead(reply.status, reply.location ? { location: reply.location } : {}).end("id\n1\n");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { asked, port: (server.address() as AddressInfo).port };
}

/** A load whose download runs and whose attach is recorded; DuckDB itself is left out. */
function opening(network: Record<string, unknown>) {
  const statements: string[] = [];
  const downloads: string[] = [];
  const { ctx } = context({ network });
  ctx.database.load = (async (from: LoadFrom, _options: unknown, work: (loader: unknown) => Promise<unknown>) => {
    const folder = mkdtempSync(join(tmpdir(), "dmz-load-address-"));
    try {
      if (from.kind === "download") { await from.save(join(folder, "file.csv")); downloads.push(readFileSync(join(folder, "file.csv"), "utf8")); throw new Error("stop"); }
      return await work({ run: async (sql: string) => { statements.push(sql); if (sql.startsWith("ATTACH")) throw new Error("stop"); return { rows: [] }; } });
    } finally { rmSync(folder, { recursive: true, force: true }); }
  }) as never;
  return { ctx, statements, downloads };
}

describe("data_load of an address released for data", () => {
  const inside = { internal: true };

  it("downloads from the exact address, and tells nobody of a refusal", async () => {
    const { asked, port } = await fileServer();
    release(entry("http", "127.0.0.1", port));
    const refused = vi.fn();
    const { ctx, downloads } = opening({ ...inside, refused });
    await refusalOf(ctx, { source: `http://127.0.0.1:${port}/a.csv` });
    expect([asked, downloads, refused.mock.calls]).toEqual([["/a.csv"], ["id\n1\n"], []]);
  });

  it.each<[string, (port: number) => InternalAddress[]]>([
    ["nothing is released", () => []],
    ["the name now has another IP", (port) => [entry("http", "127.0.0.1", port, "10.0.0.9")]],
    ["another port was released", (port) => [entry("http", "127.0.0.1", port + 1)]],
    ["another scheme was released", (port) => [entry("https", "127.0.0.1", port)]],
    ["it is released for the browser and apps alone", (port) => [entry("http", "127.0.0.1", port, "127.0.0.1", "browser"), entry("http", "127.0.0.1", port, "127.0.0.1", "apps")]],
  ])("refuses when %s, and says so to whoever asked to know", async (_label, entries) => {
    const { asked, port } = await fileServer();
    release(...entries(port));
    const refused = vi.fn();
    const { ctx } = opening({ ...inside, refused });
    expect(await refusalOf(ctx, { source: `http://127.0.0.1:${port}/a.csv` })).toContain("administrator can release that exact address");
    expect(asked).toEqual([]);
    expect(refused).toHaveBeenCalled();
  });

  it("reaches nothing internal unless the caller says it may: a conversation answering a link or the API", async () => {
    const { asked, port } = await fileServer();
    release(entry("http", "127.0.0.1", port), entry("postgres", "10.0.0.5", 5432));
    for (const network of [{}, { internal: false }]) {
      for (const source of [`http://127.0.0.1:${port}/a.csv`, "postgres://bob@10.0.0.5/shop"]) {
        expect(await refusalOf(opening(network).ctx, { source }), source).toContain("never reaches internal addresses");
      }
    }
    expect(asked).toEqual([]);
  });

  it("judges every redirect: another internal address is refused, a released one is followed", async () => {
    const other = await fileServer();
    const { port } = await fileServer(() => ({ status: 302, location: `http://127.0.0.1:${other.port}/b.csv` }));
    release(entry("http", "127.0.0.1", port));
    expect(await refusalOf(opening(inside).ctx, { source: `http://127.0.0.1:${port}/a.csv` })).toContain("public addresses only");
    expect(other.asked).toEqual([]);
    release(entry("http", "127.0.0.1", port), entry("http", "127.0.0.1", other.port));
    const { ctx, downloads } = opening(inside);
    await refusalOf(ctx, { source: `http://127.0.0.1:${port}/a.csv` });
    expect([other.asked, downloads]).toEqual([["/b.csv"], ["id\n1\n"]]);
  });

  it.each([
    ["postgres://bob:hunter2@DB.local/shop", "postgres://bob:hunter2@DB.local/shop?hostaddr=10.0.0.5"],
    ["postgresql://bob@db.local:6432/shop?sslmode=require", "postgresql://bob@db.local:6432/shop?sslmode=require&hostaddr=10.0.0.5"],
  ])("pins Postgres at %s to the saved IP", async (source, attached) => {
    release(entry("postgres", "db.local", 5432, "10.0.0.5"), entry("postgres", "db.local", 6432, "10.0.0.5"));
    const { ctx, statements } = opening({ ...inside, resolve: async () => [{ address: "10.0.0.5", family: 4 }] });
    await refusalOf(ctx, { source });
    expect(statements.at(-1)).toContain(`ATTACH '${attached}'`);
  });

  it("refuses a released Postgres whose name now answers another IP, or one of them unsaved", async () => {
    release(entry("postgres", "db.local", 5432, "10.0.0.5"));
    for (const addresses of [["10.0.0.6"], ["10.0.0.5", "10.0.0.6"]]) {
      const { ctx, statements } = opening({ ...inside, resolve: async () => addresses.map((address) => ({ address, family: 4 })) });
      expect(await refusalOf(ctx, { source: "postgres://bob@db.local/shop" })).toContain("public addresses only");
      expect(statements).toEqual([]);
    }
  });

  it.each([
    ["mysql://bob:hunter2@DB.local/shop", "mysql://bob:hunter2@10.0.0.5/shop"],
    ["mysql://db.local:6432/db.local?ssl-mode=required&compression=disabled", "mysql://10.0.0.5:6432/db.local?ssl-mode=required&compression=disabled"],
    ["mysql://db.local%40x@db.local/shop?ssl-mode=verify_ca", "mysql://db.local%40x@10.0.0.5/shop?ssl-mode=verify_ca"],
  ])("connects a released MySQL at %s to the saved IP instead of the name", async (source, attached) => {
    release(entry("mysql", "db.local", 3306, "10.0.0.5"), entry("mysql", "db.local", 6432, "10.0.0.5"));
    const { ctx, statements } = opening({ ...inside, resolve: async () => [{ address: "10.0.0.5", family: 4 }] });
    await refusalOf(ctx, { source });
    expect(statements.at(-1)).toContain(`ATTACH '${attached}'`);
  });

  it("writes a released IPv6 address in brackets", async () => {
    release(entry("mysql", "db.local", 3306, "fd00::5"));
    const { ctx, statements } = opening({ ...inside, resolve: async () => [{ address: "fd00::5", family: 6 }] });
    await refusalOf(ctx, { source: "mysql://bob@db.local/shop" });
    expect(statements.at(-1)).toContain("ATTACH 'mysql://bob@[fd00::5]/shop'");
  });

  it.each([
    "ssl-mode=verify_identity", "ssl-mode=VERIFY_IDENTITY", "ssl-mode=verify%5Fidentity", "ssl-mode=required&ssl-mode=verify_identity", "ssl-mode=required&ssl-mode=required",
  ])("refuses a released MySQL with %s, without echoing the password or the address", async (query) => {
    release(entry("mysql", "db.local", 3306, "10.0.0.5"));
    const { ctx, statements } = opening({ ...inside, resolve: async () => [{ address: "10.0.0.5", family: 4 }] });
    const said = await refusalOf(ctx, { source: `mysql://bob:hunter2@db.local/shop?${query}` });
    expect(said).toContain("ssl-mode=verify_ca");
    expect(said).not.toContain("hunter2");
    expect(said).not.toContain("bob");
    expect(statements).toEqual([]);
  });

  it.each(["host=127.0.0.1", "port=1", "socket=%2Ftmp%2Fs", "unix_socket=%2Ftmp%2Fs", "compression=preferred%20host%3D127.0.0.2", "compression=disabled&compression=preferred"])(
    "takes nothing that could name another server from a released MySQL: %s", async (query) => {
      release(entry("mysql", "10.0.0.5", 3306));
      const { ctx, statements } = opening(inside);
      expect(await refusalOf(ctx, { source: `mysql://bob:hunter2@10.0.0.5/shop?${query}` })).not.toContain("hunter2");
      expect(statements).toEqual([]);
    });

  it("refuses an unreleased internal MySQL as it refuses any internal server, and a fenced conversation even when released", async () => {
    const refused = vi.fn();
    const unreleased = opening({ ...inside, refused });
    expect(await refusalOf(unreleased.ctx, { source: "mysql://bob@10.0.0.5/shop" })).toContain("An administrator can release that exact address");
    expect(refused).toHaveBeenCalled();
    release(entry("mysql", "10.0.0.5", 3306));
    const fenced = opening({ internal: false });
    expect(await refusalOf(fenced.ctx, { source: "mysql://bob@10.0.0.5/shop" })).toContain("never reaches internal addresses");
    expect([...unreleased.statements, ...fenced.statements]).toEqual([]);
  });

  it("keeps the name of a public MySQL, verify_identity included", async () => {
    const source = "mysql://bob@db.example.com/shop?ssl-mode=verify_identity";
    const { ctx, statements } = opening({ resolve: async () => [{ address: "93.184.216.34", family: 4 }] });
    await refusalOf(ctx, { source });
    expect(statements.at(-1)).toContain(`ATTACH '${source}'`);
  });
});

describe("data_load of object storage and database parameters", () => {
  const anywhere = { resolve: async () => [{ address: "93.184.216.34", family: 4 }] };

  it.each(["s3://bucket/a.csv?", "s3://bucket/part-?.csv", "gs://bucket/a.csv?x", "r2://bucket/a.csv?\n&s3_endpoint=127.0.0.1:9000", "S3://bucket/a.csv?\n&s3_url_style=path"])(
    "refuses any ? in %j, and says to use *", async (source) => {
      const { ctx, load } = context();
      expect(await refusalOf(ctx, { source, kind: "csv" })).toContain("use *");
      expect(load).not.toHaveBeenCalled();
    });

  it("refuses connect-timeout for MySQL, which its extension does not take, and keeps it for Postgres", async () => {
    const { ctx } = context({ network: anywhere });
    expect(await refusalOf(ctx, { source: "mysql://bob@db.example.com/shop?connect-timeout=5" })).toContain("only these parameters: ssl-mode, compression.");
    const pg = opening(anywhere);
    await refusalOf(pg.ctx, { source: "postgres://bob@db.example.com/shop?connect_timeout=5" });
    expect(pg.statements.at(-1)).toContain("connect_timeout=5");
  });
});

describe("who is told where a load goes (2026-12-13-13)", () => {
  it("is told of a remote source once its address passed, never of a refused one or a local file", async () => {
    const reached = vi.fn();
    const network = { resolve: async () => [{ address: "93.184.216.34", family: 4 }], reached };
    const { ctx } = context({ network });
    await refusalOf(ctx, { source: "s3://bucket/a.parquet" });
    expect(reached.mock.calls).toEqual([["s3://bucket/a.parquet"]]);
    reached.mockClear();
    await refusalOf(ctx, { source: "postgres://bob:hunter2@10.1.2.3:5432/shop" });
    await refusalOf(context({ network: { reached, resolve: async () => [{ address: "10.0.0.5", family: 4 }] } }).ctx, { source: "https://inside.example/a.csv" });
    await refusalOf(context({ network }).ctx, { source: "a.csv" });
    expect(reached).not.toHaveBeenCalled();
  });
});
