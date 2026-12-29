import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-dmz.ts";
import { openIdentityDb } from "./identity/db.ts";
import { createProfile } from "./identity/profiles.ts";
import { activePerson } from "./identity/test-fixtures.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { activateGroup, fixtureApi, serverModeEnvironment } from "./testing/fixture-fetch.ts";

// Modo servidor (2026-12-17-42): os verbos comuns usam o token de script do dono; team apply e team export rodam como no
// contêiner, em nome do dono (--as), pela credencial de operador, e nunca com o token.
// O envio com nova tarefa (retry) roda no modo servidor em identity/headless-cli-send.e2e.test.ts.
const ENTRY = join(import.meta.dirname, "dmzbot.ts");

interface Ran { code: number | null; stdout: string; stderr: string }

let session: VerificationServer;
let dir: string;

function cli(args: string[], env: NodeJS.ProcessEnv = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--experimental-strip-types", ENTRY, ...args], {
      env: { ...process.env, DMZ_PORT: "", ...session.auth!.env, ...env },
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
/** `team apply` / `team export` as inside the container: server mode and its data folder in the environment, no token, the owner by --as. */
const OWNER = "owner@acme.test";
const team = (args: string[], as = OWNER) => cli(["team", ...args, "--as", as], {
  DMZBOT_TOKEN: "", DMZBOT_URL: "", DMZ_PORT: new URL(session.info.url).port, DMZ_DATA_DIR: session.info.dataDir, ...serverModeEnvironment(process.env),
});
const json = (ran: Ran) => JSON.parse(ran.stdout);
const botsNow = async () => json(await cli(["bots", "--json"])).bots as any[];

beforeAll(async () => {
  // A port range of its own (19975-19999), and a scripted fake engine.
  session = await launchVerificationServer({ ...process.env, DMZ_TEST_PORTS: "19975-19999" }, undefined, undefined, undefined, { scripted: true }, []);
  dir = mkdtempSync(join(tmpdir(), "dmz-headless-cli-"));
}, 60_000);

afterAll(async () => {
  await session?.close();
  if (dir) await removeTempDir(dir);
});

describe("dmzbot headless: team apply → run --wait job → export", () => {
  let model: string;
  let lead: any;
  let priya: any;
  let marcus: any;
  let teamFile: string;

  it("rehearses a launch with a Chief and two teammates and exports what they made", async () => {
    for (const folder of ["room", "priya", "marcus"]) mkdirSync(join(dir, "work", folder), { recursive: true });
    mkdirSync(join(dir, "skills", "launch-report"), { recursive: true });
    writeFileSync(join(dir, "skills", "launch-report", "SKILL.md"), "---\nname: launch-report\ndescription: How to write the launch report.\n---\nList what each visitor tried and the fixes that matter.\n");
    const doctor = await cli(["doctor", "--json"]);
    expect(doctor.code, doctor.stderr).toBe(0);
    expect(json(doctor)).toMatchObject({ ok: true, server: { capabilities: { selfUpdate: "operator" } }, session: { kind: "session" } });
    model = json(await cli(["models", "--json"])).instances.find((instance: any) => instance.instanceId === "claude").models.default;
    teamFile = join(dir, "launch-room.yaml");
    writeFileSync(teamFile, `version: 1
defaults:
  team: Launch Room
  model: claude/${model}
  approval: full
  computer: "off"
  browser: { enabled: true, profile: guest }
  # Claude limits MCP tools only; this keeps a mail server's tools from every visitor
  tools: { deny: ["mcp:mail:*"] }
teams:
  - name: Launch Room
    prune: true
    brief: |
      We rehearse a product launch before it happens. Never ask the person anything.
bots:
  - name: Room Lead
    chief: true
    title: Launch rehearsal lead
    description: Hands the site to every visitor, then writes the launch report.
    cwd: ${join(dir, "work", "room")}
    browser: false
    connections: [teamwork]
    tools: { deny: [] }
    soul: Hand the site to every visitor, then write report.md and link it.
    skills:
      - file: skills/launch-report/SKILL.md
  - name: Priya
    title: Skeptical procurement manager
    cwd: ${join(dir, "work", "priya")}
    soul: You are Priya, who buys software for a 200-person company.
  - name: Marcus
    title: Rushed founder on a phone-sized screen
    cwd: ${join(dir, "work", "marcus")}
    soul: You are Marcus, who gives a site 30 seconds.
rooms:
  - name: Debrief
    team: Launch Room
    members: [Room Lead, Priya, Marcus]
    brief: Talk over what each visitor saw.
    responder: Room Lead
`);

    const applied = await team(["apply", teamFile]);
    expect(applied.code, applied.stderr).toBe(0);
    expect(applied.stdout).toContain('bot "Room Lead": create (coordinator of Launch Room');
    expect(applied.stdout).toContain('room "Debrief": create (3 members)');
    expect(applied.stdout).toContain('group "Launch Room": create');
    expect(applied.stdout).toContain("Applied: 5 created, 0 changed, 0 deleted.");
    const again = await team(["apply", teamFile, "--json"]);
    expect(again.code, again.stderr).toBe(0);
    expect(json(again)).toMatchObject({ created: 0, changed: 0, deleted: 0, writes: 0, plan: [] });
    expect((await team(["apply", teamFile, "--check"])).code).toBe(0);

    // The group is born being put together: its bots take work once who manages it activates it.
    const early = await cli(["run", "Room Lead", "Too early.", "--timeout", "20s", "--json"]);
    expect(early.code, early.stdout).not.toBe(0);
    expect(`${early.stdout}${early.stderr}`).toContain("The Launch Room group is still being put together");
    const api = fixtureApi(session.info.url, session.auth!);
    const { units } = (await api("GET", "/api/org")).body as { units: Array<{ id: string; name: string }> };
    await activateGroup(api, units.find((unit) => unit.name === "Launch Room")!.id);

    const bots = await botsNow();
    const byName = (name: string) => bots.find((bot) => bot.name === name);
    [lead, priya, marcus] = ["Room Lead", "Priya", "Marcus"].map(byName);
    expect(lead).toMatchObject({ modelSelection: { instanceId: "claude", model } });
    expect([lead, priya, marcus].map((bot) => bot.section || null)).toEqual([null, null, null]);
    const room = json(await cli(["channels", "--json"])).channels.find((channel: any) => channel.name === "Debrief");
    expect(room).toMatchObject({ bulletin: "Talk over what each visitor saw.", defaultResponder: { kind: "member", botId: lead.id } });
    expect(new Set(room.memberIds)).toEqual(new Set([lead.id, priya.id, marcus.id]));

    // A script token may not move a bot into a group, so nothing is made.
    const grouped = await cli(["new-bot", "--connect", "teamwork", "Nadia", "--team", "Launch Room"]);
    expect(grouped.code, grouped.stderr).toBe(2);
    expect(grouped.stderr).toContain("Groups page");
    expect((await botsNow()).map((bot) => bot.name)).not.toContain("Nadia");
    // and it picks bots by group: a token reads which group each bot it sees is in
    const picked = await cli(["bots", "delete", "--team", "Launch Room", "--dry-run"]);
    expect(picked.code, picked.stderr).toBe(0);
    expect(picked.stdout).toContain("Would delete 3 bots");

    // Scripted: the Chief hands the site to both visitors and writes the report once both reported; each saves a screenshot.
    writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({
      [lead.id]: { turns: [
        { steps: [{ arguments: { bot_ids: [priya.id, marcus.id], message: "Visit https://example.com as yourself and report what stopped you." } }], reply: "Briefed both visitors." },
        { writeFiles: { "report.md": "# Launch report\n\n- Priya could not find pricing.\n- Marcus left after the hero.\n" },
          reply: "Launch report: [report](report.md)" },
      ] },
      [priya.id]: { turns: [{ writeFiles: { "priya-1.png": "fake png bytes" }, reply: "Pricing was hard to find.\n\n![step 1](priya-1.png)" }] },
      [marcus.id]: { turns: [{ writeFiles: { "marcus-1.png": "fake png bytes" }, reply: "The hero did not say what it does.\n\n![step 1](marcus-1.png)" }] },
    }));

    const out = join(dir, "export");
    const run = await cli(["run", "Room Lead", "Rehearse the launch of example.com with every visitor.", "--wait", "job", "--timeout", "60s", "--json", "--export", out]);
    expect(run.code, `${run.stderr}\n${run.stdout}`).toBe(0);
    const result = json(run);
    expect(result).toMatchObject({ ok: true, exitCode: 0, status: "settled", state: "completed",
      reply: { text: "Launch report: [report](report.md)", files: ["report.md"] }, export: { ok: true } });
    const nodes = result.job.nodes as any[];
    expect(nodes.map((node) => [node.botName, node.status])).toEqual([["Room Lead", "completed"], ["Priya", "completed"], ["Marcus", "completed"]]);
    const progress = run.stderr.trim().split("\n").map((line) => JSON.parse(line));
    expect(progress[0]).toMatchObject({ event: "started", threadId: result.threadId });
    expect(progress.some((event) => event.event === "job" && event.state === "running")).toBe(true);

    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    expect(manifest).toMatchObject({ ok: true, threadId: result.threadId, state: "completed", skipped: [] });
    expect(manifest.transcripts).toHaveLength(3);
    const exported = (name: string) => manifest.files.find((file: any) => file.file.endsWith(name));
    expect(readFileSync(join(out, exported("report.md").file), "utf8")).toContain("Priya could not find pricing.");
    expect(readFileSync(join(out, exported("priya-1.png").file), "utf8")).toBe("fake png bytes");
    expect(exported("marcus-1.png")).toBeTruthy();
    const job = JSON.parse(readFileSync(join(out, "job.json"), "utf8"));
    // In server mode the Chief's own node reports where its answer is; the report itself is in the files above.
    expect(job.nodes.map((node: any) => node.result)).toEqual([expect.any(String), expect.stringContaining("Pricing was hard to find."),
      expect.stringContaining("The hero did not say what it does.")]);
    const transcripts = readdirSync(join(out, "transcripts"));
    expect(transcripts.filter((name) => name.endsWith(".json"))).toHaveLength(3);
    expect(transcripts.filter((name) => name.endsWith(".md"))).toHaveLength(3);
    const leadTranscript = JSON.parse(readFileSync(join(out, manifest.transcripts[0].file), "utf8"));
    expect(leadTranscript.messages.some((message: any) => message.role === "user" && message.text.includes("Rehearse the launch"))).toBe(true);

    const refused = await cli(["export", "--thread", result.threadId, "--out", out]);
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain("already has files in it");
    const forced = await cli(["export", "--thread", result.threadId, "--out", out, "--force", "--json"]);
    expect(forced.code, forced.stderr).toBe(0);
    expect(json(forced).files.length).toBeGreaterThanOrEqual(3);

    const waited = await cli(["wait", "--thread", result.threadId, "--json"]);
    expect(waited.code).toBe(0);
    expect(json(waited)).toMatchObject({ status: "settled", state: "idle" });
    const same = await cli(["wait", "--thread", result.threadId, "--since", String(result.since), "--json"]);
    expect(same.code).toBe(0);
    expect(json(same)).toMatchObject({ status: "settled", state: "completed", job: { reason: "Room Lead finished" } });
    expect(existsSync(join(dir, "work", "room", "report.md"))).toBe(true);
  }, 180_000);

  it("exports the team as a file that applies back unchanged, then renames and prunes from a second file", async () => {
    const exportedFile = join(dir, "exported", "team.yaml");
    mkdirSync(join(dir, "exported"), { recursive: true });
    const exported = await team(["export", "--team", "Launch Room", "--out", exportedFile, "--json"]);
    expect(exported.code, exported.stderr).toBe(0);
    expect(json(exported)).toMatchObject({ ok: true, teams: 1, bots: 3, rooms: 1, skills: 1 });
    expect(readFileSync(exportedFile, "utf8")).toContain("name: Room Lead");
    const check = await team(["apply", exportedFile, "--check"]);
    expect(check.code, `${check.stdout}\n${check.stderr}`).toBe(0);
    expect(check.stdout.trim()).toBe("No changes.");

    // A script token never manages bots or teams, so the extra bot comes in as the owner would bring it, by a team file.
    const extra = join(dir, "old-visitor.yaml");
    writeFileSync(extra, "version: 1\ndefaults:\n  team: Launch Room\nbots:\n  - name: Old visitor\n    soul: Waits to be pruned.\n");
    const added = await team(["apply", extra]);
    expect(added.code, `${added.stdout}\n${added.stderr}`).toBe(0);
    const next = join(dir, "launch-room-v2.yaml");
    writeFileSync(next, readFileSync(teamFile, "utf8")
      .replace("  - name: Marcus\n", "  - name: Marcus Lee\n    was: Marcus\n")
      .replace("members: [Room Lead, Priya, Marcus]", "members: [Room Lead, Priya, Marcus Lee]"));
    const plan = await team(["apply", next, "--dry-run"]);
    expect(plan.code).toBe(0);
    expect(plan.stdout).toContain('bot "Marcus Lee": update renamed from "Marcus"');
    expect(plan.stdout).toContain('bot "Old visitor": not in file (kept; --prune deletes it)');
    expect((await team(["apply", next, "--check"])).code).toBe(6);
    const pruned = await team(["apply", next, "--prune"]);
    expect(pruned.code, pruned.stderr).toBe(0);
    expect(pruned.stdout).toContain('bot "Old visitor": delete (not in file)');
    const bots = await botsNow();
    expect(bots.find((bot) => bot.name === "Old visitor")).toBeUndefined();
    expect(bots.find((bot) => bot.name === "Marcus Lee")?.id).toBe(marcus.id);
    expect((await team(["apply", next, "--check"])).code).toBe(0);

    const native = join(dir, "native.yaml");
    writeFileSync(native, readFileSync(next, "utf8").replace('tools: { deny: ["mcp:mail:*"] }', 'tools: { deny: ["native:Bash"] }'));
    const limited = await team(["apply", native]);
    expect(limited.code, limited.stderr).toBe(0);
    expect((await team(["apply", native, "--check"])).code).toBe(0);
    expect((await team(["apply", next, "--check"])).code).toBe(6);
  }, 120_000);

  it("stops a job whose teammate hangs when its time runs out, the teammate included", async () => {
    const never = join(dir, "never-opened");
    // The scripted engine numbers a bot's turns by the ones it already ran; server mode may run more of them than local did.
    const planFile = join(session.info.dataDir, "room-plan.json");
    const evidence = existsSync(`${planFile}.evidence.jsonl`) ? readFileSync(`${planFile}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
    const spent = (botId: string) => Array.from({ length: evidence.filter((turn) => turn.botId === botId).length }, () => ({}));
    writeFileSync(planFile, JSON.stringify({
      [lead.id]: { turns: [...spent(lead.id), { steps: [{ arguments: { bot_ids: [priya.id], message: "Hold the line until told." } }], reply: "Asked Priya to hold." }] },
      [priya.id]: { turns: [...spent(priya.id), { readyFile: join(dir, "priya-holding"), gateFile: never, reply: "Released." }] },
    }));
    const run = await cli(["run", "Room Lead", "Hold the line.", "--timeout", "15s", "--on-timeout", "stop", "--json"]);
    expect(run.code, `${run.stderr}\n${run.stdout}`).toBe(4);
    const result = json(run);
    expect(existsSync(join(dir, "priya-holding")), `${run.stderr}\n${run.stdout}`).toBe(true);
    expect(result).toMatchObject({ ok: false, exitCode: 4, status: "timed-out", stopped: [{ botName: "Priya" }] });
    await expect.poll(async () => {
      const after = json(await cli(["wait", "--thread", result.threadId, "--since", String(result.since), "--json"]));
      return { state: after.state, nodes: after.job.nodes.map((node: any) => [node.botName, node.status]) };
    }, { timeout: 20_000, interval: 500 }).toEqual({ state: "failed", nodes: [["Room Lead", "cancelled"], ["Priya", "cancelled"]] });
    await expect.poll(async () => (await botsNow()).find((bot) => bot.id === priya.id)?.busy, { timeout: 20_000, interval: 500 }).toBe(false);
  }, 120_000);

  it("activates with --activate the groups this run makes, in the person's name, and no other", async () => {
    const at = (name: string) => { const path = join(dir, `${name}.yaml`); writeFileSync(path, `version: 1\nteams:\n  - name: ${name}\nbots:\n  - { name: ${name} bot, team: ${name}, model: claude/${model}, computer: "off" }\n`); return path; };
    const works = async (name: string) => (await cli(["run", `${name} bot`, "Say hello.", "--timeout", "60s", "--json"])).code;
    const api = fixtureApi(session.info.url, session.auth!);
    const waits = async (name: string) => ((await api("GET", "/api/org")).body.units as Array<{ name: string; assembling?: true }>).find((unit) => unit.name === name)?.assembling === true;

    const made = await team(["apply", at("Night"), "--activate"]);
    expect(made.code, made.stderr).toBe(0);
    expect(made.stdout).toContain('group "Night": create · activate (Night bot starts to take work)');
    expect(made.stdout).toContain('Activated: group "Night".');
    expect([await waits("Night"), await works("Night")]).toEqual([false, 0]);

    // Made without it, a group waits for a person, whatever a later run asks.
    expect((await team(["apply", at("Dawn")])).code).toBe(0);
    const later = await team(["apply", at("Dawn"), "--activate"]);
    expect(later.stdout).toContain('group "Dawn": still being put together, and left so');
    expect(await waits("Dawn")).toBe(true);
    expect(await works("Dawn")).not.toBe(0);

    // Who may make no group activates none, and the rest of the file applies as it did.
    const db = openIdentityDb(session.info.dataDir);
    let owner = "";
    try {
      owner = String(db.prepare("SELECT id FROM people WHERE email = ?").get(OWNER)!.id);
      const lean = createProfile(db, owner, { name: "Bots only", requiresCode: false, permissions: ["bots.manage", "bots.create", "bots.trust"] });
      activePerson(db, "lean@acme.test", lean.id);
    } finally { db.close(); }
    const refused = await team(["apply", at("Noon"), "--activate"], "lean@acme.test");
    expect(refused.code, refused.stderr).toBe(5);
    expect(refused.stdout).toContain('Not activated: group "Noon" (it was not made: that takes org.manage)');
    expect(refused.stdout).toContain("Applied: 1 created");
    const again = await team(["apply", at("Noon"), "--json"], "lean@acme.test");
    expect(json(again), "the bot is there, so a second run has nothing to make").toMatchObject({ created: 0 });
    expect(await waits("Noon")).toBe(false);

    const after = openIdentityDb(session.info.dataDir);
    try {
      const told = after.prepare("SELECT actor FROM audit WHERE event = 'org.unit-activated' AND details LIKE '%Night%'").all();
      expect(told).toEqual([{ actor: owner }]);
      expect(after.prepare("SELECT count(*) AS n FROM audit WHERE event = 'org.unit-activated' AND details LIKE '%Dawn%'").get()).toEqual({ n: 0 });
    } finally { after.close(); }
  }, 180_000);
});
