// The backup's copy of the bots' DuckDB databases (2026-12-27-08), against the real engine and a real socket.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";

import { main } from "../cli.ts";
import { createDataEngine } from "./engine.ts";
import { runDataCli, snapshotSocket, startDataSnapshots } from "./snapshot.ts";

const posix = process.platform !== "win32";
const root = mkdtempSync(join(tmpdir(), "dmz-snapshot-test-"));
const dataDir = join(root, "data");
const folder = (botId: string) => join(dataDir, "bots", botId);
const file = (botId: string) => join(folder(botId), "data.duckdb");
const env = { DMZ_TUNNEL_SOCKET: join(root, "http.sock") };
const engine = createDataEngine({ dataDir, botFolder: folder });
const servers: Server[] = [];

afterAll(async () => {
  for (const server of servers) server.close();
  await engine.closeAll();
  rmSync(root, { recursive: true, force: true });
});

async function serve(): Promise<void> {
  if (servers.length) return;
  const server = startDataSnapshots({ engine, dataDir, env })!;
  servers.push(server);
  await new Promise<void>((resolve) => server.on("listening", resolve));
}

async function snapshot(path: string, run = runDataCli) {
  const chunks: Buffer[] = [];
  const errors: string[] = [];
  // Full after every chunk: the command has to wait for it, as it does for a slow pipe.
  const out = new Writable({ highWaterMark: 1, write(chunk, _, done) { chunks.push(chunk); setImmediate(done); } });
  const code = await run(["snapshot", path], { out, error: (line) => errors.push(line) }, env);
  return { code, bytes: Buffer.concat(chunks), errors: errors.join("\n") };
}

async function rows(bytes: Buffer, sql: string): Promise<unknown> {
  const restored = mkdtempSync(join(root, "restored-"));
  mkdirSync(join(restored, "bots", "b"), { recursive: true });
  writeFileSync(join(restored, "bots", "b", "data.duckdb"), bytes);
  const other = createDataEngine({ dataDir, botFolder: (id) => join(restored, "bots", id) });
  try {
    return (await (await other.forBot("b")).run(sql, { connection: "panel" })).rows;
  } finally {
    await other.closeAll();
  }
}

const sql = async (botId: string, text: string) => (await (await engine.forBot(botId)).run(text, { connection: "bot" })).rows;

describe.skipIf(!posix)("dmzbot data snapshot", () => {
  it("copies a database the server holds open, whole and restorable, and leaves it working", async () => {
    await serve();
    // A foreign key: COPY FROM DATABASE refuses this one (the child's rows are inserted first).
    await sql("fk", "CREATE TABLE zparent(id INTEGER PRIMARY KEY)");
    await sql("fk", "CREATE TABLE achild(p INTEGER REFERENCES zparent(id))");
    await sql("fk", "INSERT INTO zparent VALUES (1)");
    await sql("fk", "INSERT INTO achild VALUES (1)");
    const handle = await engine.forBot("fk");

    const taken = await snapshot(file("fk"));
    expect(taken.errors).toBe("");
    expect(taken.code).toBe(0);
    expect(await rows(taken.bytes, "SELECT p FROM achild")).toEqual([[1]]);
    expect((await handle.run("SELECT count(*) FROM zparent", { connection: "bot" })).rows).toHaveLength(1);
  });

  it("makes a statement that arrives during the copy wait for it, without refusing it", async () => {
    await sql("wait", "CREATE TABLE t AS SELECT 1 AS n");
    let during: Promise<unknown> | undefined;
    let answered = false;
    let answeredDuring = true;
    expect(await engine.atRest("wait", async () => {
      during = sql("wait", "INSERT INTO t VALUES (2)").then(() => { answered = true; });
      await new Promise((resolve) => setTimeout(resolve, 200));
      answeredDuring = answered;
      expect(existsSync(`${file("wait")}.wal`)).toBe(false);
    })).toBe(true);
    expect(answeredDuring).toBe(false);
    await during;
    expect(await sql("wait", "SELECT count(*) FROM t")).toEqual([["2"]]);
  });

  it("writes in the WAL a killed server left before copying", async () => {
    mkdirSync(folder("crashed"), { recursive: true });
    const script = `const { DuckDBInstance } = require(${JSON.stringify(join(process.cwd(), "node_modules", "@duckdb", "node-api"))});
      (async () => { const c = await (await DuckDBInstance.create(${JSON.stringify(file("crashed"))})).connect();
        await c.run("CREATE TABLE t AS SELECT 7 AS n"); process.kill(process.pid, "SIGKILL"); })();`;
    spawnSync(process.execPath, ["-e", script]);
    expect(existsSync(`${file("crashed")}.wal`)).toBe(true);
    await serve();
    const taken = await snapshot(file("crashed"));
    expect(taken.code, taken.errors).toBe(0);
    expect(await rows(taken.bytes, "SELECT n FROM t")).toEqual([[7]]);
  });

  it("is the dmzbot data command", async () => {
    await serve();
    expect(await main(["data", "nonsense"])).toBe(2);
  });

  it.each([
    ["a file that is not a bot's database", join(dataDir, "identity.db")],
    ["a bot that has none", file("nobody")],
    ["a path that leaves the bots' folder", `${dataDir}/bots/../bots/fk/x/../../../../etc/passwd`],
  ])("refuses %s, and writes nothing", async (_, path) => {
    await serve();
    const taken = await snapshot(path);
    expect(taken.code).toBe(1);
    expect(taken.bytes).toHaveLength(0);
    expect(taken.errors).not.toBe("");
  });

  it("fails, writing nothing, when no server answers", async () => {
    const out = new Writable({ write(_c, _e, done) { done(); } });
    const errors: string[] = [];
    const code = await runDataCli(["snapshot", file("fk")], { out, error: (line) => errors.push(line) }, { DMZ_TUNNEL_SOCKET: join(root, "none", "http.sock") });
    expect(code).toBe(1);
    expect(errors.join()).toContain("server");
  });

  it("listens only beside the server's tunnel socket, for its own user alone", async () => {
    await serve();
    expect(snapshotSocket({})).toBeNull();
    expect(statSync(snapshotSocket(env)!).mode & 0o777).toBe(0o600);
  });
});
