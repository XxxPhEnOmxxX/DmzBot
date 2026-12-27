// The server mode's acceptance walk, on a disposable server with a loopback mailbox (docs/verification/identity.md):
// the owner's link, the first set-up with its code, an invite and its acceptance, a locked account, a route without a
// session, and the audit chain. Prints one line per step and exits 1 on the first step that does not hold.
//   node --experimental-strip-types server/testing/identity-acceptance.ts
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-dmz.ts";
import { removeTempDir, waitForExit } from "./cleanup.ts";
import { clockPreload, startMailbox } from "./mailbox.ts";
import { freePortBlock } from "./ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC_URL = "https://dmz.example.test";
const PASSWORD = "correct horse battery staple";
const MEMBER_PASSWORD = "another long passphrase here";

interface Answer { status: number; body: Record<string, unknown>; cookies: string[] }

async function main(): Promise<number> {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-identity-acceptance-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: { claude: { driver: "claudeAgent", displayName: "Fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") } } },
  }));
  const mailbox = await startMailbox();
  const port = await freePortBlock([0, 1]);
  const env = {
    ...verificationServerEnvironment(process.env, dataDir, port),
    DMZ_PUBLIC_URL: PUBLIC_URL, DMZ_SERVER_NAME: "MegaDmz",
    DMZ_SIGNIN_SMTP_URL: mailbox.url, DMZ_SIGNIN_SMTP_FROM: "MegaDmz <noreply@example.test>",
  };
  const child: ChildProcess = spawn(process.execPath, ["--import", clockPreload, ...verificationServerArgs(env)], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let output = "";
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));

  const call = (method: string, path: string, body?: unknown, cookies: string[] = []) => new Promise<Answer>((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request({
      host: "127.0.0.1", port, method, path, timeout: 20_000,
      headers: {
        host: "dmz.example.test", "x-forwarded-for": "203.0.113.7", "x-forwarded-proto": "https", origin: PUBLIC_URL, "sec-fetch-site": "same-origin",
        ...(cookies.length ? { cookie: cookies.join("; ") } : {}),
        ...(payload === undefined ? {} : { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) }),
      },
    }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({
        status: res.statusCode ?? 0,
        body: (() => { try { return JSON.parse(text) as Record<string, unknown>; } catch { return {}; } })(),
        cookies: (res.headers["set-cookie"] ?? []).map((line) => line.split(";")[0]!),
      }));
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`${method} ${path} did not answer`)));
    req.end(payload);
  });

  const inviteTokenFor = (email: string): string => {
    // Quoted-printable: a long link is cut across lines.
    const text = mailbox.sent.findLast((one) => one.to === email.toLowerCase())?.data.replace(/=\r?\n/g, "") ?? "";
    return /\/convite#([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "";
  };
  const failures: string[] = [];
  const step = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${detail}`}`);
    if (!ok) failures.push(name);
    return ok;
  };
  const codeFor = (email: string): string => {
    const message = mailbox.sent.findLast((one) => one.to === email.toLowerCase());
    const text = message?.data.split(/\n\n/).slice(1).join("\n\n") ?? "";
    return /\b(\d{6})\b/.exec(text)?.[1] ?? "";
  };
  // The wait after the third wrong password doubles each time; moving the server's clock stands in for waiting it out.
  const wait = (ms: number) => new Promise<void>((resolve) => {
    const listen = (message: unknown) => { if ((message as { moved?: number } | null)?.moved) { child.off("message", listen); resolve(); } };
    child.on("message", listen);
    child.send({ ahead: ms });
  });
  const cli = (...args: string[]) => spawnSync(process.execPath, ["--experimental-strip-types", join(ROOT, "server", "dmzbot.ts"), ...args, "--data-dir", dataDir], { cwd: ROOT, env, encoding: "utf8" });

  try {
    const deadline = Date.now() + 40_000;
    while ((await call("GET", "/api/health").catch(() => ({ status: 0 }))).status !== 200) {
      if (child.exitCode !== null || Date.now() > deadline) throw new Error(`the server did not start:\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    step("the server starts in server mode", (await call("GET", "/.well-known/dmzbot/environment")).body.capabilities !== undefined);

    const created = cli("owner", "create", "--email", "owner@example.test");
    const link = /(https:\/\/\S+#\S+)/.exec(created.stdout)?.[1] ?? "";
    step("`dmzbot owner create` prints the one-time link", created.status === 0 && link.includes("/configurar#"), created.stderr);
    const token = link.split("#")[1] ?? "";

    const checked = await call("POST", "/api/identity/links/check", { token });
    step("the link checks as a set-up link", checked.body.kind === "setup", JSON.stringify(checked.body));
    const account = await call("POST", "/api/identity/setup", { token, name: "Owner", password: PASSWORD });
    step("set-up takes the owner's name and password", account.body.status === "smtp", JSON.stringify(account.body));
    const smtp = await call("POST", "/api/identity/setup/smtp", { token });
    step("the mail server comes from the environment and the code is sent", smtp.body.status === "code" && codeFor("owner@example.test").length === 6, JSON.stringify(smtp.body));
    const done = await call("POST", "/api/identity/setup/code", { token, code: codeFor("owner@example.test") });
    const owner = done.cookies;
    step("the code ends set-up and signs the owner in", done.body.status === "done" && owner.length > 0, JSON.stringify(done.body));

    const early = await call("POST", "/api/identity/invites", { email: "member@example.test", profileId: "member" }, owner);
    step("an invite asks for a fresh confirmation first", early.status === 401 && early.body.code === "reauth_required", JSON.stringify(early.body));
    const reauth = await call("POST", "/api/identity/reauth", { password: PASSWORD }, owner);
    const proved = reauth.body.status === "code"
      ? await call("POST", "/api/identity/reauth/code", { challengeId: reauth.body.challengeId, code: codeFor("owner@example.test") }, owner)
      : reauth;
    step("the owner confirms with the password and the code", proved.body.status === "done", JSON.stringify(proved.body));
    const invite = await call("POST", "/api/identity/invites", { email: "member@example.test", profileId: "member" }, owner);
    const inviteToken = inviteTokenFor("member@example.test");
    step("the owner invites a member", invite.status === 200 && inviteToken.length > 0, JSON.stringify(invite.body));

    const accepted = await call("POST", "/api/identity/invites/accept", { token: inviteToken, name: "Member", password: MEMBER_PASSWORD });
    step("the member accepts and is signed in", accepted.body.status === "done" && accepted.cookies.length > 0, JSON.stringify(accepted.body));
    const again = await call("POST", "/api/identity/sign-in", { email: "member@example.test", password: MEMBER_PASSWORD });
    step("the member signs in again with the password", again.body.status === "done", JSON.stringify(again.body));
    const asMember = await call("GET", "/api/identity/people", undefined, again.cookies);
    step("a member cannot list the people", asMember.status === 403, String(asMember.status));

    let last: Answer = again;
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      last = await call("POST", "/api/identity/sign-in", { email: "member@example.test", password: `wrong password number ${attempt}` });
      if (attempt >= 3) await wait(2 ** (attempt - 3) * 1000 + 500);
    }
    const locked = await call("POST", "/api/identity/sign-in", { email: "member@example.test", password: MEMBER_PASSWORD });
    step("ten wrong passwords lock the account, even for the right one", last.status === 401 && locked.status === 401 && locked.body.status !== "done", `${last.status} ${locked.status} ${JSON.stringify(locked.body)}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    step("the lock is mailed to the member", mailbox.sent.some((one) => one.to === "member@example.test" && /unlock|desbloque|locked|bloque/i.test(one.data)));

    const bare = await Promise.all(["/api/bots", "/api/config", "/api/identity/people"].map((path) => call("GET", path)));
    step("a request without a session gets 401 on routes outside the public list", bare.every((answer) => answer.status === 401), bare.map((answer) => answer.status).join(","));

    const verified = cli("identity", "audit", "verify");
    step("`dmzbot identity audit verify` confirms the chain", verified.status === 0 && /whole/.test(verified.stdout), verified.stdout + verified.stderr);
  } finally {
    child.kill();
    await waitForExit(child);
    await mailbox.close();
    await removeTempDir(dataDir);
  }
  console.log(failures.length ? `\n${failures.length} step(s) failed.` : "\nEvery step holds.");
  return failures.length ? 1 : 0;
}

process.exitCode = await main();
