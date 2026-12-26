// The headless commands that act on bots and threads, with a script's own token against a server-mode instance: what
// the sign-in by `dmzbot login` proved before the pairing it needed was retired (2026-12-14-26).
import { spawn } from "node:child_process";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../../scripts/control-dmz.ts";

const ENTRY = join(import.meta.dirname, "..", "dmzbot.ts");

interface Ran { code: number | null; stdout: string; stderr: string }

let session: VerificationServer;

function cli(args: string[], extraEnv: Record<string, string> = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--experimental-strip-types", ENTRY, ...args], {
      env: { ...process.env, DMZ_PORT: "", ...session.auth!.env, ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`dmzbot ${args.join(" ")} did not finish: ${stderr}`)); }, 90_000);
    child.on("error", reject);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}
const json = (ran: Ran) => JSON.parse(ran.stdout);
const said = (ran: Ran) => `${ran.stdout}\n${ran.stderr}`;

beforeAll(async () => {
  session = await launchVerificationServer({ ...process.env, DMZ_TEST_PORTS: "19950-19974" }, undefined, undefined, undefined, { scripted: true }, []);
  for (const name of ["QA Tester 1", "QA Tester 2", "Support Lead"]) {
    const made = await session.api!("POST", "/api/bots", { name });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
  }
}, 120_000);

afterAll(async () => {
  await session?.close();
});

it("says who it acts as, and lists the bots with their state", async () => {
  const whoami = await cli(["whoami"]);
  expect(whoami.code, said(whoami)).toBe(0);
  // A script token is told whose it is, by email and profile, as a browser is.
  expect(json(await cli(["whoami", "--json"]))).toMatchObject({ email: "owner@acme.test", profile: "owner" });
  const status = await cli(["status", "--json"]);
  expect(status.code, said(status)).toBe(0);
  const bots = json(status).bots as { name: string; state: string }[];
  expect(bots.map((bot) => bot.name)).toEqual(expect.arrayContaining(["QA Tester 1", "QA Tester 2", "Support Lead"]));
  expect(bots.every((bot) => bot.state === "idle")).toBe(true);
  expect((await cli(["status"])).stdout).toMatch(/BOT\s+STATE\s+COMPUTER\s+TEAM\s+ID/);
});

it("pauses, resumes and stops every bot only as a person who manages the server, named with --as, never with a script token", async () => {
  // These act on the whole server (`/api/paused`, server.manage), which a script token never holds, even the owner's: inside
  // the container they run on the operator credential of the person --as names (decisions.md#pausar-e-parar-pelo-cli-com-operador).
  for (const args of [["bots", "pause", "Support Lead"], ["bots", "resume", "Support Lead"], ["stop", "--all", "--yes"]]) {
    const refused = await cli(args);
    expect([args.join(" "), refused.code, said(refused).includes("--as EMAIL")]).toEqual([args.join(" "), 2, true]);
  }
  const as = ["--as", "owner@acme.test"];
  // Inside the container: the data folder with the identity database and the port the server really listens on.
  const container = { DMZ_DATA_DIR: session.info.dataDir, DMZ_PORT: new URL(session.info.url).port };
  const paused = await cli(["bots", "pause", "Support Lead", ...as], container);
  expect(paused.code, said(paused)).toBe(0);
  // The script token cannot read /api/paused, so the owner's own session says whether the pause holds.
  const held = async () => ((await session.api!("GET", "/api/paused")).body as { heldBots: string[] }).heldBots.length;
  expect(await held()).toBe(1);
  const resumed = await cli(["bots", "resume", "Support Lead", ...as], container);
  expect(resumed.code, said(resumed)).toBe(0);
  expect(await held()).toBe(0);
  const stopped = await cli(["stop", "--all", "--yes", ...as], container);
  expect(stopped.code, said(stopped)).toBe(0);
});

it("lists, archives, unarchives and clears a bot's threads", async () => {
  const threads = json(await cli(["threads", "list", "Support Lead", "--json"])).threads as { id: string }[];
  expect(threads).toHaveLength(1);
  const threadId = threads[0]!.id;
  expect(json(await cli(["threads", "archive", "Support Lead", threadId, "--json"]))).toMatchObject({ ok: true, action: "archive", archived: [threadId] });
  expect(json(await cli(["threads", "list", "Support Lead", "--json"])).threads[0]).toMatchObject({ id: threadId, archived: true });
  expect(json(await cli(["threads", "unarchive", "Support Lead", threadId, "--json"]))).toMatchObject({ ok: true, action: "unarchive", unarchived: [threadId] });
  expect(json(await cli(["threads", "list", "Support Lead", "--json"])).threads[0]).toMatchObject({ id: threadId, archived: false });
  expect((await cli(["threads", "archive", "Support Lead", "no-such-thread"])).code).toBe(7);
  expect((await cli(["threads", "archive", "Support Lead"])).code).toBe(2);
  const cleared = await cli(["threads", "clear", "Support Lead", "--yes", "--json"]);
  expect(cleared.code, said(cleared)).toBe(0);
  expect(json(cleared).deleted).toHaveLength(1);
});

it("picks bots by --team with a script token, and plans and deletes them, asking for --yes", async () => {
  // A script token reads each group's id, name and parent, and the group of each bot it sees (2026-12-13-11).
  const group = await session.api!("POST", "/api/org/units", { name: "QA" });
  expect(group.status, JSON.stringify(group.body)).toBe(200);
  const unitId = (group.body as { unit: { id: string } }).unit.id;
  // A group with bots needs someone who answers for it: the owner, the only person here.
  const owner = ((await session.api!("GET", "/api/org")).body as { candidates: { id: string }[] }).candidates[0]!.id;
  expect((await session.api!("PUT", `/api/org/units/${unitId}/people/${owner}`, { role: "responsible" })).status).toBe(200);
  const listed = (json(await cli(["status", "--json"])).bots as { id: string; name: string }[]).filter((bot) => bot.name.startsWith("QA Tester"));
  for (const bot of listed) {
    const moved = await session.api!("PUT", `/api/bots/${bot.id}/unit`, { unitId });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
  }
  const made = await cli(["new-bot", "QA Tester 3", "--team", "QA"]);
  expect(made.code, said(made)).toBe(2);
  expect(made.stderr).toContain("cannot put a bot in a group");
  const byTeam = await cli(["bots", "delete", "--team", "QA", "--dry-run"]);
  expect(byTeam.code, said(byTeam)).toBe(0);
  expect(byTeam.stdout).toContain("Would delete 2 bots");
  const names = ["QA Tester 1", "QA Tester 2"];
  const plan = await cli(["bots", "delete", ...names, "--dry-run"]);
  expect(plan.code, said(plan)).toBe(0);
  expect(plan.stdout).toContain("Would delete 2 bots");
  expect(plan.stdout).toContain("QA Tester 1");
  expect(plan.stdout).toContain("Nothing was changed (--dry-run).");
  const unconfirmed = await cli(["bots", "delete", ...names]);
  expect(unconfirmed.code).toBe(2);
  expect(unconfirmed.stderr).toContain("add --yes");
  const deleted = await cli(["bots", "delete", "--team", "QA", "--yes", "--json"]);
  expect(deleted.code, said(deleted)).toBe(0);
  expect(json(deleted)).toMatchObject({ ok: true, deleted: 2 });
  expect((await cli(["bots", "get", "QA Tester 1"])).code).toBe(7);
});

it("refuses to start a computer that was never made for a bot", async () => {
  expect((await cli(["computers", "start", "Support Lead"])).code).toBe(6);
});
