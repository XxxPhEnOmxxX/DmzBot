// The audience rule in a real box, where one can run: Linux with an unprivileged bubblewrap (a Cloud home, the Fly test
// machine). Elsewhere the suite says so and skips, like the box's own self-check; team-box-scope.test.ts proves the plan.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { detectBox } from "../bot-box/detect.ts";
import { bwrapArgs, planBox, type BoxRequest } from "../bot-box/plan.ts";
import { createTeamBoxScope } from "./team-box-scope.ts";

const detection = detectBox({ env: { ...process.env, DMZ_BOT_BOX: "1" } });
const available = detection.box === "bwrap" && detection.tools !== null;
const root = mkdtempSync(join(tmpdir(), "dmz-team-box-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const home = join(root, "home"), dataDir = join(home, ".dmzbot");
const team = join(dataDir, "workspaces", "bot-a"), miraLayer = join(dataDir, "workspaces", "bot-a--member-p_mira");
const conversation = (threadId: string) => join(dataDir, "task-workspaces", "bot-a", threadId);
const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const audiences: Record<string, "team" | `member:${string}` | `room:${string}`> = { "t-team": "team", "t-mira": "member:p_mira", "t-ben": "member:p_ben", "t-room": "room:g1" };
const roomLayer = join(dataDir, "workspaces", "bot-a--room-g1"), memory = new Map<string, { source: string; write: boolean }>();
let off = false;
const scope = createTeamBoxScope({ audienceOf: (threadId) => audiences[threadId] ?? "team", bots: () => [{ id: "bot-a", tasks: Object.keys(audiences).map((threadId) => ({ threadId })) }], memory: (_botId, threadId) => memory.get(threadId) ?? null, memoryOff: () => off });

function shellIn(threadId: string, script: string, more: Partial<BoxRequest> = {}): string {
  const cwd = conversation(threadId);
  const audience = scope({ threadId, botId: "bot-a", sharedProcess: Boolean(more.botThreads) });
  const plan = planBox({ dataDir, home, codeRoots: [], engineRoots: [], bridges: [] }, { command: "/bin/sh", args: [], cwd, env: { HOME: home, PATH: "/usr/bin:/bin" }, ...(audience ? { audience } : {}), ...more });
  const ran = spawnSync(detection.tools!.bwrap, [...bwrapArgs(plan), "--", "/bin/sh", "-c", script], { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8", timeout: 30_000 });
  return `${ran.stdout}${ran.stderr}`;
}

describe.skipIf(!available)(`the audience rule in a real box (${available ? "bubblewrap works here" : `skipped: ${detection.reason}`})`, () => {
  beforeAll(() => {
    put(join(team, "MEMORY.md"), "team notes\n");
    put(join(team, "skills", "report", "SKILL.md"), "the team's skill\n");
    put(join(miraLayer, "MEMORY.md"), "mira's notes\n");
    for (const threadId of Object.keys(audiences)) put(join(conversation(threadId), "notes.md"), `${threadId}: sardine\n`);
  });

  it("a shell in Mira's private chat reads the team's notes but cannot write them, nor read Ben's conversation", () => {
    const output = shellIn("t-mira", [
      `cat "${join(team, "MEMORY.md")}"`,
      `echo mira >> "${join(team, "MEMORY.md")}" || echo TEAM-NOTES-REFUSED`,
      `echo x > "${join(team, "skills", "report", "SKILL.md")}" || echo TEAM-SKILL-REFUSED`,
      `echo mira >> "${join(miraLayer, "MEMORY.md")}" && echo OWN-LAYER-WRITTEN`,
      `cat "${join(conversation("t-ben"), "notes.md")}" || echo BEN-UNREADABLE`,
      `echo done > "${join(conversation("t-mira"), "draft.md")}" && echo OWN-FOLDER-WRITTEN`,
    ].join("\n"), { rw: [miraLayer] });
    expect(output).toContain("team notes");
    expect(output).toContain("TEAM-NOTES-REFUSED");
    expect(output).toMatch(/Read-only file system/);
    expect(output).toContain("TEAM-SKILL-REFUSED");
    expect(output).toContain("OWN-LAYER-WRITTEN");
    expect(output).toContain("BEN-UNREADABLE");
    expect(output).not.toContain("t-ben: sardine");
    expect(output).toContain("OWN-FOLDER-WRITTEN");
    expect(readFileSync(join(team, "MEMORY.md"), "utf8")).toBe("team notes\n");
  }, 60_000);

  it("a bot with its memory off reads none of its notes, and its skills as before", () => {
    put(join(team, "memory", "clients.md"), "clients: sardine\n");
    off = true;
    try {
      for (const cwd of [conversation("t-mira"), team]) {
        const output = shellIn("t-mira", `cat "${join(team, "MEMORY.md")}" "${join(team, "memory", "clients.md")}" "${join(team, "skills", "report", "SKILL.md")}"; rm -f "${join(team, "MEMORY.md")}" || echo KEPT`, { cwd });
        expect(output).toContain("the team's skill");
        expect(output).not.toMatch(/team notes|sardine/);
        expect(output).toContain("KEPT");
      }
      expect(readFileSync(join(team, "MEMORY.md"), "utf8")).toBe("team notes\n");
    } finally { off = false; }
  }, 60_000);

  it("a process Mira's conversations share lists neither Ben's conversation nor writes the team's", () => {
    const output = shellIn("t-mira", [
      `ls "${join(dataDir, "task-workspaces", "bot-a")}"`,
      `cat "${join(conversation("t-team"), "notes.md")}"`,
      `echo x >> "${join(conversation("t-team"), "notes.md")}" || echo TEAM-CHAT-REFUSED`,
    ].join("\n"), { botThreads: true });
    expect(output).not.toContain("t-ben");
    expect(output).toContain("t-team: sardine");
    expect(output).toContain("TEAM-CHAT-REFUSED");
  }, 60_000);

  it("a room's turn reads that room's memory and writes nothing in it while the folder is read-only, and writes it when it is not", () => {
    put(join(roomLayer, "MEMORY.md"), "room notes\n");
    put(join(roomLayer, "memory", "clients.md"), "clients: sardine\n");
    const script = [
      `cat "${join(roomLayer, "MEMORY.md")}" "${join(roomLayer, "memory", "clients.md")}"`,
      `(echo more >> "${join(roomLayer, "MEMORY.md")}") && echo APPENDED`,
      `(echo x > "${join(roomLayer, "memory", "new.md")}") && echo CREATED`,
      `(echo x > /tmp/swap && mv -f /tmp/swap "${join(roomLayer, "MEMORY.md")}") && echo SWAPPED`,
      `rm -f "${join(roomLayer, "memory", "clients.md")}" && echo DELETED`,
      `echo done > "${join(conversation("t-room"), "draft.md")}" && echo OWN-FOLDER-WRITTEN`,
    ].join("\n");
    memory.set("t-room", { source: roomLayer, write: false });
    // The folder is also asked for read-write, as a turn's lent folders are: read-only still wins.
    const refused = shellIn("t-room", script, { rw: [roomLayer] });
    expect(refused).toContain("room notes\nclients: sardine");
    expect(refused).toMatch(/Read-only file system/);
    expect(refused).toContain("OWN-FOLDER-WRITTEN");
    expect(refused).not.toMatch(/^(?:APPENDED|CREATED|SWAPPED|DELETED)$/m);
    expect(readFileSync(join(roomLayer, "MEMORY.md"), "utf8")).toBe("room notes\n");
    expect(readdirSync(join(roomLayer, "memory"))).toEqual(["clients.md"]);

    memory.set("t-room", { source: roomLayer, write: true });
    const written = shellIn("t-room", script);
    for (const step of ["APPENDED", "CREATED", "SWAPPED", "DELETED"]) expect(written).toMatch(new RegExp(`^${step}$`, "m"));
    expect(readdirSync(join(roomLayer, "memory"))).toEqual(["new.md"]);
  }, 60_000);

  it("the team's chat still writes the team's notes", () => {
    const output = shellIn("t-team", `echo team >> "${join(team, "MEMORY.md")}" && echo TEAM-NOTES-WRITTEN`);
    expect(output).toContain("TEAM-NOTES-WRITTEN");
    expect(readFileSync(join(team, "MEMORY.md"), "utf8")).toBe("team notes\nteam\n");
  }, 60_000);
});
