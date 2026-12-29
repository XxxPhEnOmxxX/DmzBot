// A server in server mode in a disposable home, for the ratchets that sweep its routes. Callers come in as through the
// reverse proxy, so this machine's own trust never answers for them.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { openIdentityDb } from "../identity/db.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { removeTempDir, waitForExit } from "./cleanup.ts";
import { madeGroup } from "./fixture-fetch.ts";
import { freePortBlock } from "./ports.ts";
import { seedIdentity } from "./server-fixture.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC_URL = "https://dmz.example.test";

/** Every `/api` path the client code names, with what it fills in at run time replaced by `x`. */
export function clientApiPaths(): string[] {
  const src = join(ROOT, "src");
  const found = new Set<string>();
  for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file) || /preview/.test(file)) continue; // a gallery fixture is no caller
    for (const [, path] of readFileSync(join(src, file), "utf8").matchAll(/["'`](\/api\/(?:\$\{[^}]*\}|[^"'`\s?#$])*)/g)) {
      // A whole segment from a template is an id ("x"); a tail glued to a segment is a query or a suffix the caller adds,
      // and a path that opens with a template is not one route at all.
      const one = path!.replace(/\$\{[^}]*\}/g, (_hit, at: number) => (path![at - 1] === "/" ? "x" : "")).replace(/\/+$/, "");
      if (/^\/api\/(?:x(?:\/|$)|$)|\/x\/x(?:\/|$)/.test(one) || one === "/api") continue; // a path made of templates alone is no route
      found.add(one);
    }
  }
  return [...found].sort();
}

export interface IdentityServer {
  /** Status of one request from outside; a stream is closed once it answers. */
  call(method: string, path: string, cookie?: string): Promise<number>;
  /** Like `call`, with the answer's JSON body (`{}` when it has none). */
  answer(method: string, path: string, cookie?: string, headers?: Record<string, string>, body?: unknown): Promise<{ status: number; body: Record<string, unknown>; cookies: string[] }>;
  /** The session cookie of a new signed-in owner. */
  ownerCookie(): string;
  /** The session cookie of a new person whose profile holds exactly `permissions`. */
  cookieFor(permissions: readonly Permission[]): string;
  /** The id of the profile a `cookieFor` person holds, so a test can change it through the API. */
  profileOf(cookie: string): string;
  /** Opens the event stream of that person: every event read so far, and whether the server has closed it. */
  stream(cookie: string, query?: string, headers?: Record<string, string>): EventStreamReader;
  /** Runs `use` on the server's identity.db, for a change the API does not offer to a test (a new address, a state). */
  database<T>(use: (db: DatabaseSync) => T): T;
  /** Where the fake engine writes the arguments of its latest turn (`FAKE_CLAUDE_DUMP`). */
  dumpPath: string;
  /** The port the server listens on, for what runs beside it on the same machine (the command line). */
  port(): number;
  output(): string;
  /** Stops the server, runs `change` on its data folder, and starts it again on the same folder and port: what a
   * restart after damage leaves. Open streams end; sessions stay. SIGKILL: it goes with no stop of its own. */
  restart(change?: (dataDir: string) => void, signal?: "SIGTERM" | "SIGKILL"): Promise<void>;
  stop(): Promise<void>;
}

export interface EventStreamReader {
  events: { event: string; data: Record<string, unknown> }[];
  /** Resolves with the matching event, or rejects after `ms`. */
  waitFor(match: (event: { event: string; data: Record<string, unknown> }) => boolean, ms?: number): Promise<{ event: string; data: Record<string, unknown> }>;
  /** Resolves once the server ended the stream, rejects after `ms`. */
  closed(ms?: number): Promise<void>;
  close(): void;
}

const isFree = (port: number): Promise<boolean> => new Promise((resolve) => {
  const probe = createServer();
  probe.once("error", () => resolve(false));
  probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
});

/** A group is born being put together, and holds its bots. A test's group is one that works already, unless `assembling`. */
export async function startIdentityServer(extraEnv: Record<string, string> = {}, config: Record<string, unknown> = {}, { assembling = false }: { assembling?: boolean } = {}): Promise<IdentityServer> {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-identity-ratchet-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") } } },
    ...config,
  }));
  let port = await freePortBlock([0, 1]);
  const environment = () => ({
    ...verificationServerEnvironment(process.env, dataDir, port),
    DMZ_PUBLIC_URL: PUBLIC_URL, DMZ_SERVER_NAME: "Fixture office",
    // Nothing here is mailed: the address only has to be configured.
    DMZ_SIGNIN_SMTP_URL: "smtp://127.0.0.1:9", DMZ_SIGNIN_SMTP_FROM: "DmzBot <noreply@example.test>",
    ...extraEnv,
  });
  let output = "";
  /** Where the latest child's own output begins. */
  let from = 0;
  const launch = () => {
    from = output.length;
    const env = environment();
    const started: ChildProcess = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
    started.stdout!.on("data", (chunk) => (output += chunk));
    started.stderr!.on("data", (chunk) => (output += chunk));
    return started;
  };
  let child = launch();

  const ask = (method: string, path: string, cookie?: string, extra: Record<string, string> = {}, sent: unknown = {}) => new Promise<{ status: number; body: Record<string, unknown>; cookies: string[] }>((resolve, reject) => {
    const req = request({
      host: "127.0.0.1", port, method, path, timeout: 15_000,
      headers: {
        host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https",
        origin: PUBLIC_URL, "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}),
        // Node sends a DELETE body unframed unless told its length.
        ...(method === "GET" ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(JSON.stringify(sent))) }),
        // Last, so a test may send another content type.
        ...extra,
      },
    }, (res) => {
      // Read whole, so what the handler does before its last byte has happened; a stream is cut after a moment.
      let text = "";
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        let body: Record<string, unknown> = {};
        try { body = JSON.parse(text) as Record<string, unknown>; } catch { /* not JSON: no body to read */ }
        resolve({ status: res.statusCode ?? 0, body, cookies: (res.headers["set-cookie"] ?? []).map((line) => line.split(";")[0]!) });
      };
      res.on("data", (chunk) => (text += chunk));
      res.on("end", finish);
      const cut = setTimeout(() => { finish(); res.destroy(); }, 500);
      res.on("close", () => { clearTimeout(cut); finish(); });
      res.on("error", finish);
    });
    req.on("timeout", () => req.destroy(new Error(`${method} ${path} did not answer`)));
    req.on("error", (error) => reject(new Error(`${method} ${path}: ${error.message}`)));
    req.end(method === "GET" ? undefined : JSON.stringify(sent));
  });
  const database = <T>(use: (db: DatabaseSync) => T): T => {
    const db = openIdentityDb(dataDir);
    try { return use(db); } finally { db.close(); }
  };
  const answer: typeof ask = async (method, path, ...rest) => {
    const given = await ask(method, path, ...rest);
    if (!assembling && madeGroup(method, path, given)) {
      const { id } = given.body.unit as { id: string };
      database((db) => {
        db.prepare("UPDATE org_units SET assembling = 0 WHERE id = ?").run(id);
        db.prepare("UPDATE org_version SET version = version + 1 WHERE id = 1").run();
      });
    }
    return given;
  };

  const streams: EventStreamReader[] = [];
  const profiles = new Map<string, string>();
  const stream = (cookie: string, query = "", extra: Record<string, string> = {}): EventStreamReader => {
    const events: EventStreamReader["events"] = [];
    let ended = false;
    const waiters = new Set<() => void>();
    // A copy: a waiter that is satisfied takes itself out of the set.
    const wake = () => { for (const waiter of Array.from(waiters)) waiter(); };
    const req = request({ host: "127.0.0.1", port, method: "GET", path: `/api/events${query}`, headers: { host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", origin: PUBLIC_URL, "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}), ...extra } }, (res) => {
      let buffer = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          // The frame's kind rides inside its JSON; a heartbeat comment has no data line.
          const text = /^data: (.*)$/m.exec(block)?.[1];
          if (!text) continue;
          try {
            const data = JSON.parse(text) as Record<string, unknown>;
            events.push({ event: String(data.kind ?? ""), data });
          } catch { /* not a frame */ }
        }
        wake();
      });
      res.on("close", () => { ended = true; wake(); });
      res.on("error", () => { ended = true; wake(); });
    });
    req.on("error", () => { ended = true; wake(); });
    req.end();
    const until = <T>(probe: () => T | undefined, ms: number, what: string) => new Promise<T>((resolve, reject) => {
      const check = () => { const found = probe(); if (found !== undefined) { cleanup(); resolve(found); } };
      const timer = setTimeout(() => { cleanup(); reject(new Error(`${what} did not happen in ${ms} ms`)); }, ms);
      const cleanup = () => { clearTimeout(timer); waiters.delete(check); };
      waiters.add(check);
      check();
    });
    const reader: EventStreamReader = {
      events,
      waitFor: (match, ms = 15_000) => until(() => events.find(match), ms, "the event"),
      closed: (ms = 15_000) => until(() => (ended ? true : undefined), ms, "the end of the stream").then(() => undefined),
      close: () => req.destroy(),
    };
    streams.push(reader);
    return reader;
  };

  const call = async (method: string, path: string, cookie?: string) => (await answer(method, path, cookie)).status;

  const stop = async () => {
    for (const open of streams) open.close();
    child.kill();
    await waitForExit(child);
    await removeTempDir(dataDir);
  };

  // A port is only probed, never reserved (ports.ts), and another DmzBot that took it answers health as this one would.
  // Only this child's own "listening" line makes the port its own. `elsewhere`: how many other ports it may still try;
  // a restart keeps its port, which the sessions' clients and open pages know.
  const answering = async (elsewhere: number) => {
    let deadline = Date.now() + 90_000;
    for (;;) {
      const own = output.slice(from);
      if (new RegExp(`EADDRINUSE: address already in use 127\\.0\\.0\\.1:${port}(?!\\d)`).test(own)) {
        await waitForExit(child, { signal: "SIGTERM" });
        if (elsewhere-- <= 0) throw new Error(`port ${port} was taken by another process:\n${own}`);
        port = await freePortBlock([0, 1]);
        child = launch();
        deadline = Date.now() + 90_000;
        continue;
      }
      if (child.exitCode !== null) throw new Error(`server exited:\n${output}`);
      if (own.includes(`dmzbot server on http://127.0.0.1:${port}\n`) && await call("GET", "/api/health").catch(() => 0) === 200) return;
      if (Date.now() > deadline) { await stop(); throw new Error(`server did not answer:\n${output}`); }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  await answering(2);

  let people = 0;
  return {
    call,
    answer,
    stream,
    profileOf: (cookie) => profiles.get(cookie) ?? "",
    cookieFor(permissions) {
      const n = ++people;
      const [seeded] = seedIdentity({ dataDir, people: [{ permissions, profileName: `Fixture ${n}`, email: `person${n}@example.test` }] });
      profiles.set(seeded!.cookie, seeded!.profileId);
      return seeded!.cookie;
    },
    ownerCookie: () => seedIdentity({ dataDir, people: [{ profile: "owner", email: "owner@example.test" }] })[0]!.cookie,
    database,
    dumpPath: join(dataDir, "fake-claude-dump.json"),
    port: () => port,
    output: () => output,
    async restart(change, signal = "SIGTERM") {
      for (const open of streams.splice(0)) open.close();
      await waitForExit(child, { signal });
      change?.(dataDir);
      // Asked here, so a taken port fails by name at once, not after a whole start-up.
      if (!await isFree(port)) throw new Error(`port ${port} was taken by another process before the restart`);
      child = launch();
      await answering(0);
    },
    stop,
  };
}
