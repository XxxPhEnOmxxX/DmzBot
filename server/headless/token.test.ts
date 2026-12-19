import "../testing/scrub-ambient-dmz-env.ts";

import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { removeTempDir } from "../testing/cleanup.ts";
import type { HeadlessIo } from "./output.ts";
import { runHeadless } from "./main.ts";

const dir = mkdtempSync(join(tmpdir(), "dmz-token-"));
const DAY = 24 * 3_600_000;
const MAX_TERM = 365 * DAY;

/** What the stand-in server keeps for each session it opened. */
interface Opened { id: string; label: string; scopes: string[]; token?: true; secret: string; createdAt: number; lastSeenAt: number; expiresAt: number }

let server: Server;
let origin: string;
/** The sessions the stand-in has open. No DmzBot server serves this protocol any more (`/api/auth/pairing` and `/api/auth/pair`
 * are off in server mode); this stands in for the server the CLI still speaks to until its own rewrite. */
let opened: Opened[];
let codes: Map<string, { label: string; scopes: string[]; tokenTtlMs?: number }>;
/** A server from before access tokens: it ignores tokenTtlMs. */
let oldServer = false;
let counter = 0;
const publicOf = ({ secret: _secret, ...session }: Opened) => session;

beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const send = (status: number, payload: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(payload)); };
    if (req.method === "POST" && req.url === "/api/auth/pairing") {
      const ttl = oldServer ? undefined : body.tokenTtlMs;
      if (ttl !== undefined && (!Number.isInteger(ttl) || ttl < 60_000 || ttl > MAX_TERM)) {
        return send(400, { error: `a token lasts from one minute to ${MAX_TERM / DAY} days on this server (DMZ_SESSION_MAX_DAYS)` });
      }
      const code = `code-${++counter}`;
      codes.set(code, { label: body.label, scopes: body.scopes, ...(ttl !== undefined ? { tokenTtlMs: ttl } : {}) });
      return send(200, { code });
    }
    if (req.method === "POST" && req.url === "/api/auth/pair") {
      const pending = codes.get(body.code);
      if (!pending) return send(401, { error: "unknown code" });
      codes.delete(body.code);
      const now = Date.now();
      const session: Opened = { id: `s-${++counter}`, label: body.label ?? pending.label, scopes: pending.scopes, secret: `dmz_sess_${counter}`, createdAt: now, lastSeenAt: now,
        expiresAt: now + (pending.tokenTtlMs ?? 30 * DAY), ...(pending.tokenTtlMs !== undefined ? { token: true as const } : {}) };
      opened.push(session);
      return send(200, { ok: true, token: session.secret, session: publicOf(session) });
    }
    if (req.method === "GET" && req.url === "/api/auth/sessions") return send(200, { sessions: opened.map(publicOf) });
    const revoking = /^\/api\/auth\/sessions\/([\w-]+)$/.exec(req.url ?? "");
    if (req.method === "DELETE" && revoking) {
      const at = opened.findIndex((session) => session.id === revoking[1]);
      if (at < 0) return send(404, { error: "no such session" });
      opened.splice(at, 1);
      return send(200, { ok: true });
    }
    send(404, { error: "no route" });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  oldServer = false;
  opened = [];
  codes = new Map();
});
afterAll(async () => {
  await new Promise((done) => server.close(done));
  await removeTempDir(dir);
});

const run = async (argv: string[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const io: HeadlessIo = { out: (text) => out.push(text), err: (text) => err.push(text), readStdin: async () => "" };
  const code = await runHeadless([...argv, "--url", origin], { io, env: {} });
  return { code, out, err };
};

describe("token", () => {
  it("makes a client token that ends on its date, saves it to a private file, and never prints it", async () => {
    const file = join(dir, "ci-token");
    const made = await run(["token", "create", "Nightly CI", "--expires", "90d", "--out", file, "--json"]);
    expect(made.code).toBe(0);
    const token = readFileSync(file, "utf8").trim();
    expect(token).toMatch(/^dmz_sess_/);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(made)).not.toContain(token);
    const result = JSON.parse(made.out[0]!);
    expect(result).toMatchObject({ ok: true, tokenFile: file, token: { name: "Nightly CI", scope: "client" } });
    expect(result.token.expiresAt - Date.now()).toBeGreaterThan(90 * DAY - 60_000);
    expect(opened.find((session) => session.secret === token)).toMatchObject({ scopes: ["client"], token: true });
  });

  it("lists tokens only, and revokes one by id but never a device's session", async () => {
    const device = { session: { id: "device-1" } };
    opened.push({ id: device.session.id, label: "Phone", scopes: ["admin", "client"], secret: "device-secret", createdAt: Date.now(), lastSeenAt: Date.now(), expiresAt: Date.now() + DAY });
    expect((await run(["token", "create", "Deploys", "--scope", "admin", "--out", join(dir, "deploy-token")])).code).toBe(0);
    const listed = await run(["token", "list", "--json"]);
    const tokens = JSON.parse(listed.out[0]!).tokens;
    expect(tokens).toEqual([expect.objectContaining({ name: "Deploys", scope: "admin" })]);
    const refused = await run(["token", "revoke", device.session.id]);
    expect(refused.code).toBe(1);
    expect(refused.err[1]).toContain("dmzbot sessions revoke");
    expect(opened).toHaveLength(2);
    expect((await run(["token", "revoke", tokens[0].id])).code).toBe(0);
    expect(opened.map((session) => session.label)).toEqual(["Phone"]);
  });

  it("refuses before minting anything: an existing file, a bad scope or term, and no name", async () => {
    const file = join(dir, "taken");
    writeFileSync(file, "old\n");
    for (const argv of [["Taken", "--out", file], ["CI", "--out", join(dir, "a"), "--scope", "root"], ["CI", "--out", join(dir, "b"), "--expires", "30m"],
      ["--out", join(dir, "c")], ["CI"]]) {
      expect((await run(["token", "create", ...argv])).code, argv.join(" ")).toBe(2);
    }
    expect(readFileSync(file, "utf8")).toBe("old\n");
    expect(opened).toEqual([]);
  });

  it("ends the session an older server opened instead, and says the server cannot make tokens (5)", async () => {
    oldServer = true;
    const file = join(dir, "old-token");
    const made = await run(["token", "create", "CI", "--out", file]);
    expect(made.code).toBe(5);
    expect(made.err[0]).toBe("error: this DmzBot server cannot make access tokens");
    expect(opened).toEqual([]);
    expect(() => readFileSync(file)).toThrow();
  });

  it("passes on the server's own limit on a token's term", async () => {
    const made = await run(["token", "create", "CI", "--expires", "3000d", "--out", join(dir, "long-token")]);
    expect(made.code).toBe(1);
    expect(made.err[0]).toContain("DMZ_SESSION_MAX_DAYS");
  });
});
