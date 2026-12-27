// The backup's copy of the bots' DuckDB databases (2026-12-27-08). DuckDB locks a database it has open against every
// other process, so `dmzbot data snapshot FILE` asks the running server, which closes the database (DuckDB writes its
// WAL into the file), copies it, and sends the copy back.
//
// The socket is beside the server's socket for Caddy: under /run, which a bot's box does not share, and open to the
// server's own user alone.
import { chmodSync, createReadStream, existsSync, rmSync } from "node:fs";
import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import { createConnection, createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";

import { DATA_DB_FILE } from "./engine.ts";
import type { DataEngine } from "./types.ts";

const USAGE = "usage: dmzbot data snapshot FILE   (a bot's data.duckdb; writes a consistent copy of it to standard output)";
/** Silence from the server for this long fails the command: a backup must not hang for good. */
const ANSWER_MS = 10 * 60_000;
const LINE_MAX = 4096;

export function snapshotSocket(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.DMZ_TUNNEL_SOCKET ? join(dirname(env.DMZ_TUNNEL_SOCKET), "data-snapshot.sock") : null;
}

interface SnapshotOptions {
  engine: Pick<DataEngine, "atRest">;
  dataDir: string;
  env?: NodeJS.ProcessEnv;
}

/** Only a file the server itself made: <data>/bots/<id>/data.duckdb. */
function botOf(dataDir: string, file: string): string {
  const parts = resolve(file).split(sep);
  const botId = parts.at(-2) ?? "";
  if (resolve(file) !== resolve(dataDir, "bots", botId, DATA_DB_FILE) || !existsSync(file)) throw new Error(`Not a bot's database: ${file}`);
  return botId;
}

async function answer(options: SnapshotOptions, file: string, socket: Socket): Promise<void> {
  const botId = botOf(options.dataDir, file);
  const staging = await mkdtemp(join(tmpdir(), "dmz-snapshot-"));
  try {
    const copy = join(staging, DATA_DB_FILE);
    const closed = await options.engine.atRest(botId, async () => {
      if (existsSync(`${file}.wal`)) throw new Error("The database kept a write-ahead log after closing, so it was not copied.");
      await copyFile(file, copy);
    });
    if (!closed) throw new Error("The database did not close, so it was not copied.");
    socket.write(`ok ${(await stat(copy)).size}\n`);
    await pipeline(createReadStream(copy), socket);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Null, listening nowhere, without a tunnel socket: only the container install has a backup that asks. */
export function startDataSnapshots(options: SnapshotOptions): Server | null {
  const path = snapshotSocket(options.env);
  if (!path || process.platform === "win32") return null;
  const server = createServer((socket) => {
    let line = "";
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    socket.on("data", function read(chunk: string) {
      line += chunk;
      const end = line.indexOf("\n");
      if (end < 0) {
        if (line.length > LINE_MAX) socket.destroy();
        return;
      }
      socket.off("data", read);
      void answer(options, line.slice(0, end), socket).catch((error: unknown) => {
        const message = (error instanceof Error ? error.message : String(error)).split("\n")[0]!;
        console.warn(`data: snapshot failed: ${message}`);
        socket.end(`error ${message}\n`);
      });
    });
  });
  server.on("error", (error) => console.warn(`data: the backup cannot ask for database copies: ${error.message}`));
  rmSync(path, { force: true });
  server.listen(path, () => chmodSync(path, 0o600));
  server.unref();
  return server;
}

interface DataIo {
  out: NodeJS.WritableStream;
  error(line: string): void;
}

function receive(socketPath: string, file: string, out: NodeJS.WritableStream): Promise<void> {
  return new Promise((done, failed) => {
    const socket = createConnection(socketPath, () => socket.write(`${file}\n`));
    let head = Buffer.alloc(0);
    let size = -1;
    let got = 0;
    const fail = (message: string) => { socket.destroy(); failed(new Error(message)); };
    const take = (chunk: Buffer) => {
      got += chunk.length;
      if (!out.write(chunk)) {
        socket.pause();
        out.once("drain", () => socket.resume());
      }
    };
    socket.setTimeout(ANSWER_MS, () => fail("The server did not answer in time."));
    socket.on("error", (error) => fail(`Could not reach the running server: ${error.message}`));
    socket.on("data", (chunk: Buffer) => {
      if (size >= 0) return take(chunk);
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf(10);
      if (end < 0) return;
      const line = head.subarray(0, end).toString("utf8");
      const ok = /^ok (\d+)$/.exec(line);
      if (!ok) return fail(line.replace(/^error /, ""));
      size = Number(ok[1]);
      if (head.length > end + 1) take(head.subarray(end + 1));
    });
    socket.on("end", () => (got === size ? done() : fail("The server closed before the whole copy arrived.")));
  });
}

export async function runDataCli(
  argv: string[],
  io: DataIo = { out: process.stdout, error: (line) => console.error(line) },
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const [command, file, ...rest] = argv;
  if (command !== "snapshot" || !file || rest.length) {
    io.error(USAGE);
    return 2;
  }
  const socket = snapshotSocket(env);
  try {
    if (!socket) throw new Error("DMZ_TUNNEL_SOCKET is not set, so there is no running server to ask: run this in the server's container.");
    await receive(socket, resolve(file), io.out);
    return 0;
  } catch (error) {
    io.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
