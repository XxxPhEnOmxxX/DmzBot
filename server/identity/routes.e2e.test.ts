// The identity routes of server mode, on the real server in a disposable home, spoken to the way a browser behind the
// reverse proxy does. Mail goes to an in-memory SMTP on loopback.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request, type IncomingHttpHeaders, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { SHELL_API } from "../../shared/shell-api.ts";
import { serverVersion } from "../environment.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { clockPreload, startMailbox, type Mailbox } from "../testing/mailbox.ts";
import { freePortBlock } from "../testing/ports.ts";
import { runIdentityCli } from "./cli.ts";
import { openIdentityDb } from "./db.ts";
import { findPerson } from "./people.ts";
import { PUBLIC_IDENTITY_POSTS } from "./route-permissions.ts";
import { endPersonSessions } from "./sessions.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC_URL = "https://dmz.example.test";
const HOST = "dmz.example.test";

const OWNER = "owner@example.test";
const ADMIN = "admin@example.test";
const MEMBER = "member@example.test";
// Synthetic, and only of this fixture.
const PASSWORD = "harbor-violet-27-lantern";
const NEXT_PASSWORD = "quartz-meadow-84-thimble";

let port = 0;
let child: ChildProcess;
let dataDir = "";
let mailbox: Mailbox;
let output = "";

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: any;
}

/** A browser: its cookies, and the headers it and the proxy in front of the server add. */
class Browser {
  cookies = new Map<string, string>();
  setCookies: string[] = [];

  private headers(extra: Record<string, string>): Record<string, string> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    return {
      host: HOST, "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https",
      origin: PUBLIC_URL, "sec-fetch-site": "same-origin", ...(cookie ? { cookie } : {}), ...extra,
    };
  }

  open(method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<IncomingMessage> {
    const sent = this.headers(headers);
    for (const [name, value] of Object.entries(sent)) if (value === "") delete sent[name];
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, method, path, headers: sent }, resolve);
      req.on("error", reject);
      req.end(body);
    });
  }

  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const text = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const response = await this.open(method, path, { ...(text === undefined ? {} : { "content-type": "application/json" }), ...headers }, text);
    let data = "";
    for await (const chunk of response) data += chunk;
    for (const line of response.headers["set-cookie"] ?? []) {
      this.setCookies.push(line);
      const [pair = ""] = line.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at), value = pair.slice(at + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    let parsed: unknown = data;
    try { parsed = JSON.parse(data); } catch { /* not JSON */ }
    return { status: response.statusCode ?? 0, headers: response.headers, body: parsed };
  }

  get = (path: string, headers?: Record<string, string>) => this.send("GET", path, undefined, headers);
  post = (path: string, body: unknown = {}, headers?: Record<string, string>) => this.send("POST", path, body, headers);
}

const until = async <T>(read: () => T | undefined, what: string, timeoutMs = 15_000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = read();
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
};

/** The text of a message as typed: nodemailer sends it quoted-printable. */
const decoded = (data: string) =>
  Buffer.from(data.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))), "latin1").toString("utf8");

/** Waits for a message to `to`, sent after `from` messages, that matches. */
function mailed(to: string, pattern: RegExp, from: number): Promise<string> {
  return until(() => {
    for (const message of mailbox.sent.slice(from)) {
      const found = message.to === to ? pattern.exec(decoded(message.data)) : null;
      if (found) return found[1]!;
    }
    return undefined;
  }, `mail to ${to} matching ${pattern}`);
}
const codeFor = (to: string, from: number) => mailed(to, /(?:code is|código de verificação é) (\d{6})/, from);
const linkFor = (to: string, page: string, from: number) => mailed(to, new RegExp(`/${page}#([A-Za-z0-9_-]+)`), from);

/** Moves the server's clock, so a test does not sit out the waits between wrong passwords. */
async function advance(ms: number): Promise<void> {
  const moved = new Promise<void>((resolve) => {
    const listen = (message: unknown) => {
      if (!(message as { moved?: number } | null)?.moved) return;
      child.off("message", listen);
      resolve();
    };
    child.on("message", listen);
  });
  child.send({ ahead: ms });
  await moved;
}

async function signIn(email: string, password = PASSWORD): Promise<Browser> {
  const browser = new Browser();
  const from = mailbox.sent.length;
  const first = await browser.post("/api/identity/sign-in", { email, password });
  expect(first.status).toBe(200);
  if (first.body.status === "code") {
    const done = await browser.post("/api/identity/sign-in/code", { challengeId: first.body.challengeId, code: await codeFor(email, from) });
    expect(done.status).toBe(200);
  }
  return browser;
}

async function reauth(browser: Browser, email: string, password = PASSWORD): Promise<void> {
  const from = mailbox.sent.length;
  const first = await browser.post("/api/identity/reauth", { password });
  expect(first.status).toBe(200);
  if (first.body.status === "code") {
    expect((await browser.post("/api/identity/reauth/code", { challengeId: first.body.challengeId, code: await codeFor(email, from) })).status).toBe(200);
  }
}

/** The event stream of a session: whether it has ended. */
async function events(browser: Browser): Promise<{ ended: () => true | undefined; close(): void }> {
  const response = await browser.open("GET", "/api/events");
  expect(response.statusCode).toBe(200);
  let ended = false;
  response.on("data", () => {});
  for (const event of ["end", "close", "error"]) response.on(event, () => { ended = true; });
  return { ended: () => ended || undefined, close: () => response.destroy() };
}

/** The audit lines about a person with this event. */
function audited(event: string, target: string): Array<{ actor: string; ipPrefix: string | null; details: Record<string, unknown> }> {
  const db = openIdentityDb(dataDir);
  try {
    return db.prepare("SELECT actor, ip_prefix AS ipPrefix, details FROM audit WHERE event = ? AND target = ? ORDER BY seq").all(event, target)
      .map((row) => ({ actor: String(row.actor), ipPrefix: row.ipPrefix === null ? null : String(row.ipPrefix), details: JSON.parse(String(row.details)) }));
  } finally { db.close(); }
}

const people: Record<string, string> = {};
async function idOf(email: string): Promise<string> {
  const db = openIdentityDb(dataDir);
  try { return findPerson(db, email)!.id; } finally { db.close(); }
}

/** The owner's signed-in browser, kept across the tests, which run in order. */
let owner: Browser;
let member: Browser;

beforeAll(async () => {
  mailbox = await startMailbox();
  dataDir = mkdtempSync(join(tmpdir(), "dmz-identity-routes-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") } } },
  }));
  port = await freePortBlock([0, 1]);
  const env = {
    ...verificationServerEnvironment(process.env, dataDir, port),
    DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL, DMZ_SERVER_NAME: "Fixture office",
    DMZ_SIGNIN_SMTP_URL: mailbox.url, DMZ_SIGNIN_SMTP_FROM: "DmzBot <noreply@example.test>",
  };
  child = spawn(process.execPath, ["--import", clockPreload, ...verificationServerArgs(env)], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  const deadline = Date.now() + 40_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited:\n${output}`);
    const up = await new Browser().get("/api/health").catch(() => null);
    if (up?.status === 200) break;
    if (Date.now() > deadline) throw new Error(`server never answered: ${JSON.stringify(up)} [${output}]`);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}, 60_000);

afterAll(async () => {
  if (child) await waitForExit(child, { signal: "SIGTERM" });
  await mailbox?.close();
  if (dataDir) await removeTempDir(dataDir);
});

describe("what a stranger sees", () => {
  it("answers health with ok alone, and a descriptor without the version", async () => {
    const stranger = new Browser();
    expect((await stranger.get("/api/health")).body).toEqual({ ok: true });
    // Byte for byte: deploy/install.sh holds the HTTPS answer through Caddy to exactly this text (Q235).
    let raw = "";
    for await (const chunk of await stranger.open("GET", "/api/health")) raw += chunk;
    expect(raw).toBe('{"ok":true}');
    // Field by field, not the whole object: step 4b.6 of 2026-12-14-26 takes remoteSessions out of the same line (E7).
    const descriptor = (await stranger.get("/.well-known/dmzbot/environment")).body;
    expect(descriptor.environmentId).toEqual(expect.any(String));
    expect(descriptor.label).toEqual(expect.any(String));
    expect(descriptor.capabilities.identity).toBe(true);
    // The oldest desktop shell this server takes, and the oldest it takes without a security update (ADR 0005 §1.8,
    // Q230): whole numbers, from shared/, and never the server's version (B3).
    expect(descriptor.shellApi).toEqual({ min: 1, minSecure: 1 });
    expect(descriptor.shellApi).toEqual(SHELL_API);
    expect(Number.isInteger(descriptor.shellApi.min) && Number.isInteger(descriptor.shellApi.minSecure)).toBe(true);
    expect(descriptor).not.toHaveProperty("version");
    expect(JSON.stringify(descriptor)).not.toContain(`"${serverVersion()}"`);
  });

  it("sends the headers of server mode on the API", async () => {
    const reply = await new Browser().post("/api/identity/sign-in", { email: "nobody@example.test", password: PASSWORD });
    expect(reply.status).toBe(401);
    expect(reply.body.errorKey).toBe("serverError.identity.refused");
    expect(reply.headers["content-security-policy"]).toBe("frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    expect(reply.headers["referrer-policy"]).toBe("same-origin");
    expect(reply.headers["x-content-type-options"]).toBe("nosniff");
    expect(reply.headers["cache-control"]).toBe("no-store");
  });

  it.each([
    ["another origin", { origin: "https://elsewhere.example.test" }],
    ["no origin", { origin: "" }],
    ["a cross-site fetch", { "sec-fetch-site": "cross-site" }],
  ])("refuses a change from %s", async (_label, headers) => {
    const reply = await new Browser().post("/api/identity/recovery", { email: MEMBER }, headers);
    expect(reply.status).toBe(403);
    expect(reply.body.errorKey).toBe("serverError.identity.origin");
  });

  it("refuses a public body over 8 KB", async () => {
    const reply = await new Browser().post("/api/identity/sign-in", { email: MEMBER, password: "x".repeat(9_000) });
    expect(reply.status).toBe(413);
  });

  it("changes nothing on a GET of a public route", async () => {
    expect((await new Browser().get("/api/identity/unlock")).status).not.toBe(200);
  });
});

describe("the life of an installation", () => {
  it("sets up the owner: password, mail server, code, session", async () => {
    const lines: string[] = [];
    const code = runIdentityCli(["owner", "create", "--email", OWNER, "--data-dir", dataDir], {
      env: { DMZ_MODE: "server", DMZ_PUBLIC_URL: PUBLIC_URL }, log: (line) => lines.push(line), error: (line) => lines.push(line),
    });
    expect(code).toBe(0);
    const token = lines.at(-1)!.split("#")[1]!;
    owner = new Browser();
    expect((await owner.post("/api/identity/links/check", { token })).body).toEqual({ kind: "setup", email: "o•••@example.test", serverName: "Fixture office" });
    expect((await owner.post("/api/identity/setup", { token, name: "Olive Owner", password: "short" })).status).toBe(400);
    const named = await owner.post("/api/identity/setup", { token, name: "Olive Owner", password: PASSWORD, language: "en" });
    expect(named.status).toBe(200);
    expect(named.body).toMatchObject({ status: "smtp", smtp: { source: "env", configured: true } });
    const from = mailbox.sent.length;
    expect((await owner.post("/api/identity/setup/smtp", { token })).body).toMatchObject({ status: "code" });
    expect((await owner.post("/api/identity/setup/code", { token, code: await codeFor(OWNER, from) })).body).toEqual({ status: "done" });
    const session = owner.setCookies.find((line) => line.startsWith("__Host-dmz_session="))!;
    expect(session).toMatch(/; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=\d+$/);
    expect(owner.setCookies.find((line) => line.startsWith("__Host-dmz_device="))).toMatch(/; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=34560000$/);
    expect((await owner.get("/api/identity/me")).body).toMatchObject({ person: { email: OWNER, profile: { kind: "owner" } }, serverName: "Fixture office" });
    expect((await owner.get("/api/auth/session")).body).toMatchObject({ kind: "session", scopes: ["admin", "client"], person: { email: OWNER, profile: { kind: "owner" } } });
    expect((await owner.post("/api/identity/setup", { token, name: "Other", password: PASSWORD })).status).toBe(400);
    const id = await idOf(OWNER);
    expect(audited("code.sent", id)).toHaveLength(1);
    expect(audited("code.accepted", id)).toHaveLength(1);
  });

  it("does not give the saved configuration's mail server to anyone who reads the settings", async () => {
    const config = await owner.get("/api/config");
    expect(config.status).toBe(200);
    expect(config.body).not.toHaveProperty("smtp");
    expect(JSON.stringify(config.body)).not.toContain(mailbox.url);
  });

  it("asks who is at the keyboard again, then lets the same action through", async () => {
    const before = await owner.post("/api/identity/invites", { email: ADMIN, profileId: "admin" });
    expect(before.status).toBe(401);
    expect(before.body).toMatchObject({ code: "reauth_required", errorKey: "serverError.identity.reauthRequired" });
    await reauth(owner, OWNER);
    const after = await owner.post("/api/identity/invites", { email: ADMIN, profileId: "admin" });
    expect(after.status).toBe(200);
    expect(after.body.link).toContain(`${PUBLIC_URL}/convite#`);
  });

  it("lets an invited person create the account and enter", async () => {
    let from = mailbox.sent.length;
    await reauth(owner, OWNER);
    const invited = await owner.post("/api/identity/invites", { email: MEMBER, profileId: "member" });
    const token = await linkFor(MEMBER, "convite", from);
    expect(invited.body.link).toContain(token);
    expect((await owner.post("/api/identity/invites", { email: OWNER, profileId: "admin" })).status).toBe(409);

    member = new Browser();
    member.cookies.set("__Host-dmz_session", "dmzs_stale");
    expect((await member.post("/api/identity/invites/accept", { token, name: "Mira Member", password: PASSWORD })).body).toEqual({ status: "done" });
    expect((await member.get("/api/identity/me")).body).toMatchObject({ person: { email: MEMBER, profile: { kind: "member" } }, mfa: { required: false } });

    from = mailbox.sent.length;
    const resent = (await owner.get("/api/identity/people")).body.people.find((one: any) => one.email === ADMIN);
    expect(resent).toMatchObject({ state: "invited", profile: { kind: "admin" } });
    expect((await owner.post(`/api/identity/invites/${resent.id}/resend`)).status).toBe(200);
    const admin = new Browser();
    expect((await admin.post("/api/identity/invites/accept", { token: await linkFor(ADMIN, "convite", from), name: "Ada Admin", password: PASSWORD })).status).toBe(200);
    people.admin = resent.id;
    people.member = await idOf(MEMBER);
    people.owner = await idOf(OWNER);

    await reauth(owner, OWNER);
    await owner.post("/api/identity/invites", { email: "switch@example.test", profileId: "member" });
    const again = await owner.post("/api/identity/invites", { email: "switch@example.test", profileId: "admin" });
    expect(audited("person.changed", again.body.id)).toEqual([expect.objectContaining({ actor: people.owner, details: { profile: "admin" } })]);
  });

  it("enters without a code as a member and with one as an administrator, over a stale cookie", async () => {
    const browser = new Browser();
    browser.cookies.set("__Host-dmz_session", "dmzs_stale");
    expect((await browser.post("/api/identity/sign-in", { email: MEMBER, password: PASSWORD })).body).toEqual({ status: "done" });
    const admin = new Browser();
    const from = mailbox.sent.length;
    const first = await admin.post("/api/identity/sign-in", { email: ADMIN, password: PASSWORD });
    expect(first.body).toMatchObject({ status: "code", email: "a•••@example.test" });
    expect(admin.cookies.has("__Host-dmz_session")).toBe(false);
    const early = await admin.post("/api/identity/sign-in/code/resend", { challengeId: first.body.challengeId });
    expect(early.status).toBe(429);
    expect(Number(early.headers["retry-after"])).toBeGreaterThan(0);
    expect((await admin.post("/api/identity/sign-in/code", { challengeId: first.body.challengeId, code: await codeFor(ADMIN, from) })).status).toBe(200);
    expect((await admin.get("/api/identity/me")).status).toBe(200);
  });

  const SENSITIVE: Array<[string, string, unknown]> = [
    ["POST", "/api/identity/me/password", { currentPassword: PASSWORD, newPassword: NEXT_PASSWORD }],
    ["POST", "/api/identity/me/email", { email: "moved@example.test" }],
    ["POST", "/api/identity/me/tokens", { name: "ci", days: 30 }],
    ["POST", "/api/identity/invites", { email: "new@example.test", profileId: "member" }],
    ["POST", "/api/identity/invites/:member/resend", {}],
    ["PATCH", "/api/identity/people/:member", { mfaException: "always" }],
    ["POST", "/api/identity/people/:member/require-password-change", {}],
    ["POST", "/api/identity/people/:member/reset-link", {}],
    ["POST", "/api/identity/people/:member/sign-out", {}],
    ["PATCH", "/api/identity/policy", { inviteDomain: "example.test" }],
    ["POST", "/api/identity/profiles", { name: "Leitor", requiresCode: false, permissions: [] }],
    ["PATCH", "/api/identity/profiles/member", { name: "", requiresCode: false, permissions: [], updatedAt: 0 }],
    ["DELETE", "/api/identity/profiles/member", undefined],
    ["PUT", "/api/identity/smtp", { preset: "custom", host: "smtp.example.test", port: 587, security: "starttls", user: "", from: "a@example.test" }],
  ];
  const at = (path: string) => path.replace(":member", people.member!);

  it.each(SENSITIVE)("asks for reauthentication on %s %s", async (method, path, body) => {
    const fresh = await signIn(ADMIN);
    const reply = await fresh.send(method, at(path), body);
    expect(reply.status).toBe(401);
    expect(reply.body.code).toBe("reauth_required");
  });

  const ADMIN_ONLY: Array<[string, string, unknown]> = [
    ...SENSITIVE.filter(([, path]) => !path.includes("/me/")),
    ["GET", "/api/identity/people", undefined],
    ["DELETE", "/api/identity/invites/:member", undefined],
    ["POST", "/api/identity/people/:member/unlock", {}],
    ["GET", "/api/identity/policy", undefined],
    ["GET", "/api/identity/audit", undefined],
    ["GET", "/api/identity/smtp", undefined],
    ["POST", "/api/identity/smtp/test", {}],
  ];

  it("keeps the administrator's routes from a member and from a script token", async () => {
    const admin = await signIn(ADMIN);
    await reauth(admin, ADMIN);
    const made = await admin.post("/api/identity/me/tokens", { name: "ci", days: 30 });
    expect(made.status).toBe(200);
    expect(made.body.token).toMatch(/^dmzt_/);
    const bearer = { authorization: `Bearer ${made.body.token}` };
    const script = new Browser();
    for (const [method, path, body] of ADMIN_ONLY) {
      expect([method, path, (await member.send(method, at(path), body)).status]).toEqual([method, path, 403]);
      expect([method, path, (await script.send(method, at(path), body, bearer)).status]).toEqual([method, path, 403]);
    }
    expect((await script.get("/api/identity/me", bearer)).status).toBe(403);
    expect((await script.get("/api/bots", { ...bearer, origin: "", "sec-fetch-site": "" })).status).toBe(200);
    expect((await admin.get("/api/identity/me/tokens")).body.tokens).toHaveLength(1);
    expect((await admin.send("DELETE", `/api/identity/me/tokens/${made.body.info.id}`)).status).toBe(200);
    expect((await script.get("/api/bots", bearer)).status).toBe(401);
  });

  it("lets an administrator read the audit page by page, with names and without hashes", async () => {
    const first = await owner.get("/api/identity/audit?limit=3");
    expect(first.status).toBe(200);
    expect(first.body.events).toHaveLength(3);
    expect(first.body.nextBefore).toEqual(first.body.events.at(-1).seq);
    for (const line of first.body.events) {
      expect(Object.keys(line).sort()).toEqual(["actor", "actorName", "at", "details", "event", "ipPrefix", "seq", "target", "targetName"]);
    }
    const seqs: number[] = first.body.events.map((line: { seq: number }) => line.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => b - a));
    const second = await owner.get(`/api/identity/audit?limit=3&before=${first.body.nextBefore}`);
    expect(second.body.events.every((line: { seq: number }) => line.seq < first.body.nextBefore)).toBe(true);
    const everything = await owner.get("/api/identity/audit?limit=100");
    const text = JSON.stringify(everything.body);
    expect(text).not.toMatch(/hash/i);
    expect(text).not.toMatch(new RegExp(PASSWORD));
    expect(everything.body.events.some((line: { event: string; actorName: string | null }) => line.event === "session.created" && line.actorName)).toBe(true);
    for (const bad of ["limit=0", "limit=101", "limit=x", "before=-1", "before=1.5", "who=me"]) {
      expect([bad, (await owner.get(`/api/identity/audit?${bad}`)).status]).toEqual([bad, 400]);
    }
  });

  it("lets a signed-out visitor read no audit", async () => {
    expect((await new Browser().get("/api/identity/audit")).status).toBe(401);
  });

  it("refuses days, names and languages it does not take", async () => {
    await reauth(owner, OWNER);
    expect((await owner.post("/api/identity/me/tokens", { name: "ci", days: 45 })).status).toBe(400);
    expect((await owner.post("/api/identity/me/tokens", { name: " ", days: 30 })).status).toBe(400);
    expect((await new Browser().post("/api/identity/sign-in", { email: MEMBER, password: PASSWORD, language: "x".repeat(17) })).status).toBe(400);
  });

  it("lets no administrator touch the owner", async () => {
    const admin = await signIn(ADMIN);
    await reauth(admin, ADMIN);
    const target = `/api/identity/people/${people.owner}`;
    for (const [method, path, body] of [
      ["PATCH", target, { profileId: "member" }], ["PATCH", target, { state: "disabled" }], ["PATCH", target, { mfaException: "never" }],
      ["POST", `${target}/require-password-change`, {}], ["POST", `${target}/reset-link`, {}], ["POST", `${target}/sign-out`, {}],
      ["POST", `${target}/unlock`, {}], ["POST", `/api/identity/invites/${people.owner}/resend`, {}], ["DELETE", `/api/identity/invites/${people.owner}`, undefined],
    ] as const) {
      expect([method, path, (await admin.send(method, path, body)).status]).toEqual([method, path, 403]);
    }
    expect((await owner.get("/api/identity/me")).body.person.profile.kind).toBe("owner");
  });

  it("locks an account after ten wrong passwords and opens it by the mailed link", async () => {
    const from = mailbox.sent.length;
    const guesser = new Browser();
    for (let tried = 0; tried < 10; tried += 1) {
      expect((await guesser.post("/api/identity/sign-in", { email: MEMBER, password: "wrong-password-here" })).status).toBe(401);
      await advance(70_000);
    }
    expect((await guesser.post("/api/identity/sign-in", { email: MEMBER, password: PASSWORD })).status).toBe(401);
    await reauth(owner, OWNER);
    expect((await owner.get("/api/identity/people")).body.people.find((one: any) => one.email === MEMBER).locked).toBe(true);
    const token = await linkFor(MEMBER, "desbloquear", from);
    expect((await new Browser().post("/api/identity/unlock", { token })).body).toEqual({ status: "done" });
    expect((await new Browser().post("/api/identity/unlock", { token })).status).toBe(400);
    member = await signIn(MEMBER);
  });

  it("recovers a member's password by e-mail and not an administrator's", async () => {
    await advance(16 * 60_000);
    let from = mailbox.sent.length;
    expect((await new Browser().post("/api/identity/recovery", { email: ADMIN })).body).toEqual({ status: "sent" });
    expect((await new Browser().post("/api/identity/recovery", { email: "nobody@example.test" })).body).toEqual({ status: "sent" });
    await mailed(ADMIN, /(peça a outro administrador|ask another administrator|Peça a outro administrador|Ask another administrator)/i, from);
    expect(mailbox.sent.slice(from).some((message) => /\/redefinir#/.test(decoded(message.data)))).toBe(false);

    const stream = await events(member);
    from = mailbox.sent.length;
    await new Browser().post("/api/identity/recovery", { email: MEMBER });
    const token = await linkFor(MEMBER, "redefinir", from);
    const browser = new Browser();
    expect((await browser.post("/api/identity/recovery/complete", { token, password: "short" })).status).toBe(400);
    expect((await browser.post("/api/identity/recovery/complete", { token, password: NEXT_PASSWORD })).body).toEqual({ status: "done" });
    await until(stream.ended, "the ended session's stream to close");
    member = await signIn(MEMBER, NEXT_PASSWORD);
    await reauth(member, MEMBER, NEXT_PASSWORD);
    const blocked = await member.post("/api/identity/me/email", { email: "moved@example.test" });
    expect(blocked.status).toBe(403);
    expect(blocked.body.errorKey).toBe("serverError.identity.blocked");
  });

  it("changes an address once the new one confirms it", async () => {
    const admin = await signIn(ADMIN);
    await reauth(admin, ADMIN);
    const from = mailbox.sent.length;
    expect((await admin.post("/api/identity/me/email", { email: "moved@example.test" })).body).toEqual({ status: "sent" });
    const token = await linkFor("moved@example.test", "confirmar", from);
    expect((await new Browser().post("/api/identity/email/confirm", { token })).body).toEqual({ status: "done" });
    expect((await admin.get("/api/identity/me")).body.person.email).toBe("moved@example.test");
    for (let asked = 0; asked < 2; asked += 1) expect((await admin.post("/api/identity/me/email", { email: OWNER })).status).toBe(200);
    const limited = await admin.post("/api/identity/me/email", { email: "again@example.test" });
    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBe("3600");
  });

  it("closes the stream of a session that ends, here or by another process", async () => {
    await advance(16 * 60_000);
    const first = await signIn(MEMBER, NEXT_PASSWORD);
    const second = await signIn(MEMBER, NEXT_PASSWORD);
    const devices = (await second.get("/api/identity/me/devices")).body.devices;
    expect(devices.filter((device: any) => device.current)).toHaveLength(1);
    const stream = await events(first);
    expect((await second.post("/api/identity/me/devices/sign-out-others")).status).toBe(200);
    await until(stream.ended, "the signed-out stream to close");
    expect((await first.get("/api/identity/me")).status).toBe(401);

    const other = await events(second);
    const db = openIdentityDb(dataDir);
    try { endPersonSessions(db, people.member!, "session_revoked"); } finally { db.close(); }
    await until(other.ended, "the stream ended by another process to close");
  });

  it("ends a session on logout, and clears its cookie", async () => {
    const browser = await signIn(MEMBER, NEXT_PASSWORD);
    const token = browser.cookies.get("__Host-dmz_session")!;
    expect((await browser.post("/api/auth/logout")).status).toBe(200);
    expect(browser.cookies.has("__Host-dmz_session")).toBe(false);
    const old = new Browser();
    old.cookies.set("__Host-dmz_session", token);
    expect((await old.get("/api/identity/me")).status).toBe(401);
  });

  it("opens one stream with a ticket, and lists, ends and cancels what a person and an administrator may", async () => {
    await reauth(owner, OWNER);
    const target = `/api/identity/people/${people.member}`;
    const session = await signIn(MEMBER, NEXT_PASSWORD);
    const { ticket } = (await session.post("/api/auth/stream-ticket")).body;
    const stream = await new Browser().open("GET", `/api/events?ticket=${ticket}`);
    expect(stream.statusCode).toBe(200);
    stream.destroy();
    expect((await new Browser().open("GET", `/api/events?ticket=${ticket}`)).statusCode).toBe(401);

    const current = (await session.get("/api/identity/me/devices")).body.devices.find((device: any) => device.current);
    expect((await session.send("DELETE", `/api/identity/me/devices/${current.id}`)).status).toBe(200);
    expect((await session.get("/api/identity/me")).status).toBe(401);

    const signedIn = await signIn(MEMBER, NEXT_PASSWORD);
    expect((await owner.post(`${target}/sign-out`)).body.ok).toBe(true);
    expect((await signedIn.get("/api/identity/me")).status).toBe(401);
    const from = mailbox.sent.length;
    const reset = await owner.post(`${target}/reset-link`);
    expect(reset.body.link).toContain(await linkFor(MEMBER, "redefinir", from));
    expect((await owner.post(`${target}/unlock`)).status).toBe(200);
    expect((await owner.post(`${target}/require-password-change`)).status).toBe(200);
    const forced = await signIn(MEMBER, NEXT_PASSWORD);
    expect((await forced.get("/api/identity/me")).body.mustChangePassword).toBe(true);
    expect((await forced.get("/api/bots")).body.errorKey).toBe("serverError.identity.passwordChangeRequired");

    const invited = await owner.post("/api/identity/invites", { email: "later@example.test", profileId: "member" });
    expect((await owner.send("DELETE", `/api/identity/invites/${invited.body.id}`)).status).toBe(200);
    expect((await owner.get("/api/identity/people")).body.people.map((one: any) => one.email)).not.toContain("later@example.test");
  });

  it("lists, creates, edits and deletes profiles under the rules, and tells how many people hold one in use", async () => {
    const listed = await owner.get("/api/identity/profiles");
    expect(listed.status).toBe(200);
    expect(listed.body.profiles.map((profile: any) => profile.kind)).toEqual(["admin", "member"]);
    expect(listed.body.profiles[1]).toMatchObject({ requiresCode: false, editable: true, assignable: true });
    expect(listed.body.profiles[1].permissions).toHaveLength(5);

    await reauth(owner, OWNER);
    const made = await owner.post("/api/identity/profiles", { name: "Auditor", requiresCode: false, permissions: ["audit.view"] });
    expect(made.status).toBe(200);
    expect(made.body.profile).toMatchObject({ kind: "custom", name: "Auditor", requiresCode: true, people: 0 });
    const id = made.body.profile.id as string;
    expect((await owner.post("/api/identity/profiles", { name: "auditor", requiresCode: false, permissions: [] })).body.errorKey).toBe("serverError.identity.profileName");

    const stale = await owner.send("PATCH", `/api/identity/profiles/${id}`, { name: "Auditor", requiresCode: true, permissions: ["audit.view", "people.manage"], updatedAt: made.body.profile.updatedAt - 1 });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: "profile_changed" });
    const saved = await owner.send("PATCH", `/api/identity/profiles/${id}`, { name: "Auditor", requiresCode: true, permissions: ["audit.view", "people.manage"], updatedAt: made.body.profile.updatedAt });
    expect(saved.status).toBe(200);
    expect(saved.body.profile.permissions.sort()).toEqual(["audit.view", "people.manage"]);

    expect((await owner.send("PATCH", `/api/identity/people/${people.member}`, { profileId: id })).body.person.profile).toMatchObject({ id, kind: "custom" });
    const inUse = await owner.send("DELETE", `/api/identity/profiles/${id}`);
    expect(inUse.status).toBe(409);
    expect(inUse.body).toMatchObject({ errorKey: "serverError.identity.inUse", errorParams: { count: 1 } });
    await owner.send("PATCH", `/api/identity/people/${people.member}`, { profileId: "member" });
    expect((await owner.send("DELETE", `/api/identity/profiles/${id}`)).status).toBe(200);
    expect((await owner.send("DELETE", "/api/identity/profiles/member")).status).toBe(403);
    expect((await owner.send("DELETE", "/api/identity/profiles/owner")).status).toBe(403);
    expect(audited("profile.created", id)).toHaveLength(1);
    expect(audited("profile.changed", id)).toHaveLength(1);
    expect(audited("profile.deleted", id)).toHaveLength(1);
  });

  it("filters the audit, lists who it can be filtered by, and has no export of it", async () => {
    const all = (await owner.get("/api/identity/audit?limit=100")).body.events as Array<{ event: string; actor: string; at: number }>;
    const profiles = (await owner.get("/api/identity/audit?type=profiles&limit=100")).body.events as Array<{ event: string }>;
    expect(profiles.length).toBeGreaterThan(0);
    expect(profiles.every((line) => line.event.startsWith("profile."))).toBe(true);
    expect((await owner.get(`/api/identity/audit?person=${people.member}&limit=100`)).body.events.length).toBeLessThan(all.length);
    expect((await owner.get(`/api/identity/audit?from=${Date.now() + 10 * 86_400_000 * 365}`)).body.events).toEqual([]);
    expect((await owner.get("/api/identity/audit?type=nothing")).status).toBe(400);

    const names = (await owner.get("/api/identity/audit/people")).body.people as Array<Record<string, string>>;
    expect(names.length).toBeGreaterThan(2);
    for (const one of names) expect(Object.keys(one).sort()).toEqual(["id", "name"]);

    // Decision of 2026-12-13: the access events have no export. The owner too finds no route.
    for (const gone of [await owner.post("/api/identity/audit/export", {}), await owner.get("/api/identity/audit/export")]) {
      expect([gone.status, gone.body.code]).toEqual([403, "route_undeclared"]);
    }
  });

  it("shows a person their profile and permissions, and refuses the old server-wide code switch", async () => {
    const me = (await owner.get("/api/identity/me")).body;
    expect(me.person.profile).toMatchObject({ kind: "owner" });
    expect(me.permissions).toHaveLength(18);
    await reauth(owner, OWNER);
    expect((await owner.send("PATCH", "/api/identity/policy", { mfaForMembers: true })).status).toBe(400);
  });

  it("changes the policy and a person, and keeps the mail server read-only when the environment names it", async () => {
    await reauth(owner, OWNER);
    expect((await owner.send("PATCH", "/api/identity/policy", { inviteDomain: "Example.TEST" })).body).toEqual({ inviteDomain: "example.test" });
    const outside = await owner.post("/api/identity/invites", { email: "x@sub.example.test", profileId: "member" });
    expect(outside.status).toBe(400);
    expect(outside.body.errorKey).toBe("serverError.identity.domain");
    expect((await owner.send("PATCH", `/api/identity/people/${people.member}`, { state: "disabled" })).body.person.state).toBe("disabled");
    expect(audited("person.changed", people.member!).at(-1)!.ipPrefix).toEqual(expect.any(String));
    expect((await new Browser().post("/api/identity/sign-in", { email: MEMBER, password: NEXT_PASSWORD })).status).toBe(401);
    const smtp = await owner.get("/api/identity/smtp");
    expect(smtp.body).toMatchObject({ source: "env", configured: true, settings: { passwordConfigured: false } });
    const saved = await owner.send("PUT", "/api/identity/smtp", { preset: "custom", host: "smtp.example.test", port: 587, security: "starttls", user: "", from: "a@example.test" });
    expect(saved.status).toBe(409);
    const from = mailbox.sent.length;
    expect((await owner.post("/api/identity/smtp/test")).body).toEqual({ status: "done" });
    expect(mailbox.sent.length).toBeGreaterThan(from);
    expect(output).not.toContain(PASSWORD);
  });

  // Last: the mail server goes away for good.
  it("answers 502 with a wait, and nothing about the mail server, when the code cannot be sent", async () => {
    await advance(16 * 60_000);
    const admin = await signIn("moved@example.test");
    await mailbox.close();
    for (const reply of [
      await new Browser().post("/api/identity/sign-in", { email: "moved@example.test", password: PASSWORD }),
      await admin.post("/api/identity/reauth", { password: PASSWORD }),
    ]) {
      expect(reply.status).toBe(502);
      expect(reply.headers["retry-after"]).toBe("60");
      expect(reply.body.errorKey).toBe("serverError.identity.mail");
      expect(reply.body).not.toHaveProperty("detail");
    }
  });
});

describe("local mode, without DMZ_MODE", () => {
  let local: ChildProcess;
  let localDir = "";
  let localPort = 0;

  beforeAll(async () => {
    localDir = mkdtempSync(join(tmpdir(), "dmz-identity-local-"));
    mkdirSync(join(localDir, "tmp"), { recursive: true });
    localPort = await freePortBlock([0, 1]);
    const env = verificationServerEnvironment(process.env, localDir, localPort);
    local = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: "ignore" });
    const deadline = Date.now() + 40_000;
    for (;;) {
      if (await fetch(`http://127.0.0.1:${localPort}/api/health`).catch(() => null)) break;
      if (Date.now() > deadline || local.exitCode !== null) throw new Error("the local server never answered");
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }, 60_000);

  afterAll(async () => {
    if (local) await waitForExit(local, { signal: "SIGTERM" });
    if (localDir) await removeTempDir(localDir);
  });

  it("has no identity route, keeps health and the descriptor, and opens no identity database", async () => {
    const base = `http://127.0.0.1:${localPort}`;
    const health = await fetch(`${base}/api/health`);
    expect(await health.json()).toMatchObject({ app: "dmzbot" });
    expect(health.headers.get("content-security-policy")).toBeNull();
    const descriptor = await (await fetch(`${base}/.well-known/dmzbot/environment`)).json() as Record<string, any>;
    expect(descriptor.version).toEqual(expect.any(String));
    expect(descriptor.capabilities).not.toHaveProperty("identity");
    for (const path of PUBLIC_IDENTITY_POSTS) {
      const reply = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect([path, reply.status]).toEqual([path, 404]);
    }
    expect((await fetch(`${base}/api/identity/me`)).status).toBe(404);
    expect(existsSync(join(localDir, "identity.db"))).toBe(false);
  });
});
