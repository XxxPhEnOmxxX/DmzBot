// Opt-in, like the other tests with DuckDB's real extensions: they are downloaded into this test's own folder.
// The servers here speak only the start of each protocol: enough to see that a load connects and signs in.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { setReleaseSource } from "../internal-addresses.ts";
import { useDownloadedExtensions } from "../testing/duckdb-extensions.ts";
import { createDataEngine, nativeRequire } from "./engine.ts";
import { dataFiles } from "./files.ts";
import { DataSheetStore } from "./sheet.ts";
import { runDataTool, type DataContext } from "./tools.ts";

const PASSWORD = "hunter2-synthetic";
const root = mkdtempSync(join(tmpdir(), "dmz-database-load-"));
const engine = createDataEngine({ botFolder: (botId) => join(root, "bots", botId), dataDir: join(root, "data") });
const seen: string[] = [];
const listen = (server: Server) => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

const postgres = createServer((socket) => {
  socket.on("error", () => undefined);
  socket.on("data", (bytes: Buffer) => {
    if (bytes.length === 8 && bytes.readInt32BE(4) === 80877103) return void socket.write("N");
    if (bytes[0] !== 0x70) return void socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 3]));
    seen.push(bytes.includes(PASSWORD) ? "postgres signed in" : "postgres without the password");
    const body = "SFATAL\0C28P01\0Mrefused by the test\0\0";
    const head = Buffer.alloc(5);
    head[0] = 0x45;
    head.writeInt32BE(4 + body.length, 1);
    socket.end(Buffer.concat([head, Buffer.from(body)]));
  });
});
const mysql = createServer((socket) => {
  socket.on("error", () => undefined);
  seen.push("mysql connected");
  const body = Buffer.concat([Buffer.from([0xff, 0x15, 0x04]), Buffer.from("#28000refused by the test")]);
  socket.end(Buffer.concat([Buffer.from([body.length, 0, 0, 0]), body]));
});

// The extensions look for a secret by a name of their own (`__default_postgres`, `__default_mysql`), which data_load creates
// empty. No published contract fixes that name, and the tests below run only in the CI's
// "database load" job, so a new DuckDB has to stop here.
it("runs the DuckDB version whose database extensions were tried", () => {
  const { version } = nativeRequire()("@duckdb/node-api") as typeof import("@duckdb/node-api");
  expect(version(), "DuckDB changed: run this file with DMZ_TEST_DUCKDB_EXTENSIONS=1, and update this version only if it passes").toBe("v1.5.6");
});

describe.runIf(process.env.DMZ_TEST_DUCKDB_EXTENSIONS === "1")("data_load of a database", () => {
  const ports: Record<string, number> = {};
  beforeAll(async () => { useDownloadedExtensions(join(root, "data")); ports.postgres = await listen(postgres); ports.mysql = await listen(mysql); });
  afterAll(async () => { postgres.close(); mysql.close(); await engine.closeAll(); rmSync(root, { recursive: true, force: true }); });

  it.each([["postgres", "postgres signed in"], ["mysql", "mysql connected"]])("%s reaches the server, says why it failed without the password, and leaves nothing on disk", async (type, arrived) => {
    seen.length = 0;
    const context = {
      database: await engine.forBot(type), sheet: new DataSheetStore({ botId: type, dir: join(root, "sheets", type) }), exportRoots: () => [],
      files: dataFiles({ roots: [], attached: () => [] }), network: { isBlocked: () => false }, signal: new AbortController().signal, connection: "bot", by: "bot",
    } as unknown as DataContext;
    const got = await runDataTool(context, "data_load", { source: `${type}://bob:${PASSWORD}@127.0.0.1:${ports[type]}/shop`, sheet: "orders" });
    const said = JSON.stringify(got);
    expect.soft(got.isError).toBe(true);
    expect.soft(said, `the ${type} extension no longer takes the empty secret __default_${type}: see loadDatabase in tools.ts`).not.toContain("secret storage");
    expect.soft(said).toContain("refused by the test");
    expect.soft(said).not.toContain(PASSWORD);
    expect(seen).toContain(arrived);
    const written = readdirSync(join(root, "bots"), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    expect(written.map((entry) => entry.name).filter((name) => name.endsWith("duckdb_secret"))).toEqual([]);
    for (const entry of written) expect(readFileSync(join(entry.parentPath, entry.name)).includes(PASSWORD)).toBe(false);
  }, 120_000);

  // The system resolver knows no db.test, so the connection arrives only if the address went in place of the name.
  it("opens a released internal MySQL at the checked address, and encoded text in the account moves it nowhere", async () => {
    setReleaseSource({ entries: () => [{ use: "data", scheme: "mysql", host: "db.test", port: ports.mysql!, addresses: ["127.0.0.1"] }], ownPort: () => false });
    const context = {
      database: await engine.forBot("released"), sheet: new DataSheetStore({ botId: "released", dir: join(root, "sheets", "released") }), exportRoots: () => [],
      files: dataFiles({ roots: [], attached: () => [] }), network: { internal: true, resolve: async () => [{ address: "127.0.0.1", family: 4 }] }, signal: new AbortController().signal, connection: "bot", by: "bot",
    } as unknown as DataContext;
    for (const account of [`bob:${PASSWORD}`, `bob:${PASSWORD}%20host%3D127.0.0.2`, `bob%20host%3D127.0.0.2:${PASSWORD}`]) {
      seen.length = 0;
      const said = JSON.stringify(await runDataTool(context, "data_load", { source: `mysql://${account}@db.test:${ports.mysql}/shop`, sheet: "orders" }));
      expect.soft(seen, account).toContain("mysql connected");
      expect.soft(said).toContain("refused by the test");
      expect.soft(said).not.toContain(PASSWORD);
    }
    setReleaseSource(null);
  }, 120_000);

  it.each(["postgres", "mysql"] as const)("the %s loader refuses a persistent secret and keeps none in its folder", async (type) => {
    const database = await engine.forBot(type);
    await database.load({ kind: "database", extensions: [type] }, { connection: "bot" }, async (loader) => {
      await loader.run(`CREATE TEMPORARY SECRET __default_${type} (TYPE ${type})`);
      await expect(loader.run(`CREATE PERSISTENT SECRET kept (TYPE ${type}, PASSWORD '${PASSWORD}')`)).rejects.toThrow("Persistent secrets are disabled");
      const stage = join(root, "bots", type, "data-tmp", "stage");
      expect(readdirSync(stage)).toHaveLength(1);
      expect(readdirSync(stage, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())).toEqual([]);
    });
  }, 120_000);
});
