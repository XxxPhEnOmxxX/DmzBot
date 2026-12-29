import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { HeadlessClient } from "./client.ts";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { approvalModeFor } from "../../shared/approval-mode.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { VerbContext } from "./context.ts";
import { Output } from "./output.ts";
import { activateMade, botPatch, botSkillDirs, newBotSettings, reconcile, skillFilePath, teamExportVerb, type ApplyOptions } from "./team-apply.ts";
import { loadTeamFile, type DesiredBot, type TeamFile } from "./team-file.ts";

type Rec = Record<string, any>;

function workspace(seed: { bots?: Rec[]; groups?: Rec[]; sections?: string[]; config?: Rec; structure?: boolean; units?: Rec[] } = {}) {
  const state = {
    bots: (seed.bots ?? []).map((bot) => ({ busy: false, title: "", description: "", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, ...bot })) as Rec[],
    groups: seed.groups ?? [],
    sections: seed.sections ?? [],
    skills: {} as Record<string, Record<string, { text: string; enabled: boolean }>>,
    config: seed.config ?? { anthropic: { configured: false, everyClaudeBot: true } },
    units: (seed.units ?? []).map((unit) => ({ parentId: null, people: [{ id: "someone" }], ...unit })) as Rec[],
    unitContexts: {} as Record<string, string>,
    botUnit: {} as Record<string, string>,
  };
  const writes: string[] = [];
  let ids = 0;
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const json = async (path: string, init: RequestInit = {}): Promise<any> => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (method !== "GET") writes.push(`${method} ${path}`);
    const url = new URL(path, "http://dmz");
    const m = url.pathname.split("/").slice(1);
    if (url.pathname === "/api/org") {
      if (seed.structure === undefined) return {};
      return { structure: seed.structure, units: state.units, movable: state.bots.map((bot) => ({ id: bot.id, ...(state.botUnit[bot.id] ? { unitId: state.botUnit[bot.id] } : {}) })) };
    }
    if (url.pathname === "/api/org/units" && method === "POST") {
      const unit = { id: `unit-${++ids}`, parentId: null, name: body.name, people: [] as Rec[] };
      state.units.push(unit);
      return { unit };
    }
    if (m[1] === "org" && m[2] === "units") {
      const unit = state.units.find((candidate) => candidate.id === m[3])!;
      if (m[4] === "people") unit.people.push({ id: m[5], role: body.role });
      if (m[4] === "coordinator") unit.coordinatorId = body.botId;
      if (m[4] === "context" && method === "PUT") state.unitContexts[unit.id] = body.text;
      return { text: state.unitContexts[unit.id] ?? "" };
    }
    if (m[1] === "bots" && m[3] === "unit") { state.botUnit[m[2]!] = body.unitId; return { ok: true }; }
    if (url.pathname === "/api/config") {
      if (method === "PUT") for (const [name, value] of Object.entries(body as Rec)) state.config[name] = { ...state.config[name], configured: true, ...(value.everyClaudeBot !== undefined ? { everyClaudeBot: value.everyClaudeBot } : {}) };
      return state.config;
    }
    if (url.pathname === "/api/bot-defaults") return { modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } };
    if (url.pathname === "/api/instances") return { instances: [{ instanceId: "claude", driverKind: "claudeAgent", snapshot: { state: "available" }, capabilities: { effortLevels: ["low", "medium", "high"] },
      models: { default: "claude-sonnet-5", options: [{ id: "claude-sonnet-5" }, { id: "claude-haiku-5", effortLevels: [] }] } },
      { instanceId: "gpt", driverKind: "codex", snapshot: { state: "available" }, capabilities: {}, models: { default: "gpt-6", options: [{ id: "gpt-6" }] } }] };
    if (url.pathname === "/api/sidebar-sections") {
      if (method === "POST") state.sections.push(body.name);
      return { sections: state.sections };
    }
    if (url.pathname === "/api/bots" && method === "GET") return { bots: state.bots, groups: state.groups };
    if (url.pathname === "/api/bots" && method === "POST") {
      const bot = { id: `bot-${++ids}`, busy: false, name: body.name, title: body.title ?? "", description: body.description ?? "",
        ...(body.section ? { section: body.section } : {}), ...body.settings, modelSelection: body.modelSelection ?? { instanceId: "claude", model: "claude-sonnet-5" } };
      state.bots.push(bot);
      if (body.unitId) state.botUnit[bot.id] = body.unitId;
      // As the server: what whoever applies it may not connect is told, and not connected.
      const listed: string[] = body.connections ?? [], connections = listed.filter((one) => one !== "computer");
      if (connections.length) Object.assign(bot, { connections });
      return { bot, ...(listed.includes("computer") ? { missing: [{ item: "computer", because: "computer", who: "bots.trust" }] } : {}) };
    }
    const bot = state.bots.find((candidate) => candidate.id === m[2]);
    if (m[1] === "bots" && m.length === 3 && method === "PATCH") {
      const { applyToAllThreads: _all, requireAvailableModel: _require, acknowledgePeerScope: _peer, acknowledgeLocalAuto: _local, ...fields } = body;
      Object.assign(bot!, fields);
      if (fields.computer === null) delete bot!.computer;
      return { bot };
    }
    if (m[1] === "bots" && m.length === 3 && method === "DELETE") { state.bots = state.bots.filter((candidate) => candidate !== bot); return { ok: true }; }
    if (m[1] === "bots" && m[3] === "skills" && m.length === 4) {
      return { skills: Object.entries(state.skills[bot!.id] ?? {}).map(([name, skill]) => ({ name, enabled: skill.enabled, sha256: sha(skill.text) })) };
    }
    if (m[1] === "bots" && m[3] === "skills" && m.length === 5) {
      const skills = state.skills[bot!.id] ??= {};
      if (method === "DELETE") delete skills[m[4]!];
      if (method === "PATCH") skills[m[4]!]!.enabled = body.enabled;
      return { text: skills[m[4]!]?.text };
    }
    if (m[1] === "bots" && m[3] === "skill-template") { (state.skills[bot!.id] ??= {})[body.name] = { text: body.text, enabled: body.enabled }; return {}; }
    if (m[1] === "groups" && method === "DELETE") { state.groups = state.groups.filter((group) => group.id !== m[2]); return { ok: true }; }
    throw new Error(`no route for ${method} ${path}`);
  };
  const client: HeadlessClient = {
    baseUrl: "http://dmz", explicit: true, identity: { kind: "none" }, json, raw: async () => { throw new Error("no raw reads here"); },
    tool: async (name, args: Rec) => {
      writes.push(`tool ${name}`);
      if (name === "create_channel") state.groups.push({ id: `room-${++ids}`, name: args.name, memberIds: args.member_ids, section: args.section,
        bulletin: args.bulletin ?? "", defaultResponder: args.default_responder ? { kind: args.default_responder.kind, botId: args.default_responder.bot_id } : { kind: "member", botId: args.member_ids[0] } });
      if (name === "update_channel") Object.assign(state.groups.find((group) => group.id === args.channel_id)!, { ...(args.member_ids ? { memberIds: args.member_ids } : {}),
        ...(args.bulletin !== undefined ? { bulletin: args.bulletin } : {}), ...(args.section ? { section: args.section } : {}) });
      return {};
    },
  };
  return { state, writes, client };
}

const NO_BRIEF = 'team "Launch Room": brief not written (a brief is a group\'s context, which takes org.manage)';
const lead: DesiredBot = {
  name: "Room Lead", team: "Launch Room", chief: true, manages: [], title: "Launch rehearsal lead", soul: "Lead the rehearsal.\n",
  model: { instanceId: "claude", model: "claude-sonnet-5" }, approval: "full", computer: "off", cwd: "/work/room", tools: { deny: [] },
  skills: [{ name: "launch-report", description: "Write it.", text: "---\nname: launch-report\ndescription: Write it.\n---\nBody\n", enabled: true, file: "skills/launch-report/SKILL.md" }],
};
const priya: DesiredBot = { name: "Priya", team: "Launch Room", manages: [], title: "Skeptical buyer", approval: "full", computer: "browser",
  browser: { enabled: true, profile: "guest" }, tools: { deny: ["mcp:mail:*"] }, skills: [] };
const file = (patch: Partial<TeamFile> = {}): TeamFile => ({
  path: "/files/launch-room.yaml", engines: [], warnings: [],
  teams: [{ name: "Launch Room", prune: true }],
  bots: [lead, priya], rooms: [{ name: "Rehearsal", team: "Launch Room", members: ["Room Lead", "Priya"], brief: "The room.", responder: "Room Lead" }],
  ...patch,
});
const options = (patch: Partial<ApplyOptions> = {}): ApplyOptions => ({ apply: true, prune: false, rotateSecrets: false, waitIdleMs: 0, env: {}, person: "me", ...patch });

describe("team apply", () => {
  it("writes no brief and makes no team without org.manage, and says so", async () => {
    const { client, writes } = workspace();
    const applied = await reconcile(client, file({ teams: [{ name: "Launch Room", brief: "We rehearse a launch.", prune: true }] }), options());
    expect(applied.lines[0]).toBe(NO_BRIEF);
    expect(writes.filter((write) => write.includes("context") || write.includes("sidebar") || write.includes("/api/org"))).toEqual([]);
  });

  it("plans without writing, applies what it planned, and then has nothing left to do", async () => {
    const { client, writes, state } = workspace({ structure: true });
    const plan = await reconcile(client, file(), options({ apply: false }));
    expect(plan.lines).toEqual([
      'group "Launch Room": create, to be activated in Groups',
      'bot "Room Lead": create (coordinator of Launch Room · claude/claude-sonnet-5 · Full access · computer off)',
      'bot "Priya": create (team Launch Room · Full access · computer browser)',
      'room "Rehearsal": create (2 members)',
    ]);
    expect(plan).toMatchObject({ created: 4, changed: 0, deleted: 0, writes: 0 });
    expect(writes).toEqual([]);

    const applied = await reconcile(client, file(), options());
    expect(applied.lines).toEqual(plan.lines);
    expect(writes).toEqual([
      "POST /api/org/units", "PUT /api/org/units/unit-1/people/me",
      "POST /api/bots", "POST /api/bots", "POST /api/bots/bot-2/skill-template",
      "PUT /api/org/units/unit-1/coordinator", "tool create_channel",
    ]);
    expect(state.bots.find((bot) => bot.name === "Priya")).toMatchObject({ computer: "browser",
      browserProfile: "guest", toolScope: { deny: ["mcp:mail:*"] } });
    expect(approvalModeFor(state.bots.find((bot) => bot.name === "Priya")!)).toBe("full");
    expect(state.bots.find((bot) => bot.name === "Room Lead")).toMatchObject({ soul: "Lead the rehearsal.", cwd: "/work/room" });
    expect(state.bots.some((bot) => bot.section !== undefined)).toBe(false);
    expect(state.groups.some((group) => group.section !== undefined)).toBe(false);

    writes.length = 0;
    const second = await reconcile(client, file(), options());
    expect(second).toMatchObject({ lines: [], created: 0, changed: 0, deleted: 0, writes: 0 });
    expect(writes).toEqual([]);
  });

  describe("with --activate", () => {
    const activating = (seen: Rec = {}) => {
      const own = workspace({ structure: true });
      const asked: Array<[string, Rec]> = [];
      const client: HeadlessClient = { ...own.client, json: (async (path: string, init?: RequestInit) => {
        if (!path.startsWith("/api/studio/")) return own.client.json(path, init);
        asked.push([path, JSON.parse(String(init!.body))]);
        return path.endsWith("/preview") ? { mark: "m1", lines: ["Activate"], shown: [], gains: [{ family: "assembling", meaning: "granted", text: "Room Lead" }], losses: [], hidden: false, ...seen } : { change: "c1", undoable: true };
      }) as HeadlessClient["json"] };
      return { ...own, client, asked };
    };
    const OPERATIONS = [{ op: "activate_unit", group: "unit-1" }];

    it("says in the plan who starts to work, and activates by the mark of the preview it read", async () => {
      const { client, asked } = activating();
      expect((await reconcile(client, file(), options({ apply: false, activate: true }))).lines[0]).toBe('group "Launch Room": create · activate (Room Lead, Priya start to take work)');
      const applied = await reconcile(client, file(), options({ activate: true }));
      expect(asked).toEqual([]);
      expect(await activateMade(client, applied.made, "me", () => {})).toEqual({ activated: ["Launch Room"], waiting: [] });
      expect(asked).toEqual([["/api/studio/preview", { operations: OPERATIONS }], ["/api/studio/apply", { operations: OPERATIONS, mark: "m1" }]]);
    });

    it.each([
      ["something hidden", { hidden: true }],
      ["something lost", { losses: [{ family: "conversation", meaning: "granted", text: "x" }] }],
      ["a wider reach", { gains: [{ family: "conversation", meaning: "granted", text: "x" }] }],
    ])("leaves to a person what the preview says beyond that: %s", async (_what, seen) => {
      const { client, asked } = activating(seen);
      expect(await activateMade(client, [{ id: "unit-1", name: "Launch Room" }], "me", () => {})).toMatchObject({ activated: [], waiting: [{ group: "Launch Room", reason: expect.stringContaining("web app") }] });
      expect(asked.map(([path]) => path)).toEqual(["/api/studio/preview"]);
    });

    it("activates nothing without the person it acts for", async () => {
      const { client, asked } = activating();
      expect(await activateMade(client, [{ id: "unit-1", name: "Launch Room" }], undefined, () => {})).toMatchObject({ activated: [], waiting: [{ reason: expect.stringContaining("--as") }] });
      expect(asked).toEqual([]);
    });

    it("leaves a group that was already waiting, and says so", async () => {
      const { client, state } = activating();
      await reconcile(client, file(), options());
      state.units[0]!.assembling = true;
      const again = await reconcile(client, file(), options({ activate: true }));
      expect([again.made, again.lines]).toEqual([[], [expect.stringContaining("still being put together, and left so")]]);
    });
  });

  it("changes only what differs, with the words for it", async () => {
    const { client, writes } = workspace({ structure: true });
    await reconcile(client, file(), options());
    writes.length = 0;
    const changed = file({ bots: [{ ...lead, soul: "Lead the rehearsal.\nWrite report.md.\n" }, { ...priya, title: "Careful buyer", approval: "auto" }] });
    const result = await reconcile(client, changed, options());
    expect(result.lines).toEqual([
      'bot "Room Lead": update soul 1 line changed',
      'bot "Priya": update title "Skeptical buyer" → "Careful buyer"; approval Full access → Auto',
    ]);
    expect(writes).toEqual(["PATCH /api/bots/bot-2", "PATCH /api/bots/bot-3"]);
  });

  it("keeps bots and rooms the file leaves out, and deletes them only with --prune in a team marked prune", async () => {
    const { client, writes, state } = workspace({ structure: true });
    await reconcile(client, file(), options());
    state.bots.push({ id: "old", name: "Old visitor", busy: false });
    state.botUnit.old = state.units[0]!.id;
    writes.length = 0;
    const kept = await reconcile(client, file(), options());
    expect(kept.lines).toEqual(['bot "Old visitor": not in file (kept; --prune deletes it)']);
    expect(writes).toEqual([]);
    const unmarked = await reconcile(client, file({ teams: [{ name: "Launch Room", prune: false }] }), options({ prune: true }));
    expect(unmarked.lines).toEqual(['bot "Old visitor": not in file (kept)']);
    const pruned = await reconcile(client, file(), options({ prune: true }));
    expect(pruned.lines).toEqual(['bot "Old visitor": delete (not in file)']);
    expect(writes).toEqual(["DELETE /api/bots/old"]);
  });

  it("says a pruned bot or room takes its data tables, on a server that deletes them", async () => {
    const { client, state } = workspace({ structure: true });
    await reconcile(client, file(), options());
    state.config.features = { dataCleanup: true };
    state.bots.push({ id: "old", name: "Old visitor", busy: false });
    state.botUnit.old = state.units[0]!.id;
    // A room of the team is one made of its bots only; the group's own room and a room with someone from outside stay.
    state.groups.push({ id: "stale", name: "Old room", memberIds: ["old"] }, { id: "own", name: "Launch Room", memberIds: ["old"], defaultKind: "unit" },
      { id: "mixed", name: "Cross", memberIds: ["old", "outsider"] });
    const pruned = await reconcile(client, file(), options({ prune: true }));
    expect(pruned.lines).toEqual([
      'bot "Old visitor": delete (not in file), with the Data tables only it could reach',
      'room "Old room": delete (not in file), with the Data tables only it could reach',
    ]);
  });

  it("replaces a skill whose SKILL.md changed and turns one on or off, keeping skills the file does not list", async () => {
    const { client, writes, state } = workspace();
    await reconcile(client, file(), options());
    state.skills["bot-1"]!["own-skill"] = { text: "mine", enabled: true };
    writes.length = 0;
    const edited = { ...lead.skills[0]!, text: `${lead.skills[0]!.text}More.\n` };
    expect((await reconcile(client, file({ bots: [{ ...lead, skills: [edited] }, priya] }), options())).lines)
      .toEqual(['skill "launch-report" for "Room Lead": replace with skills/launch-report/SKILL.md']);
    expect(writes).toEqual(["DELETE /api/bots/bot-1/skills/launch-report", "POST /api/bots/bot-1/skill-template"]);
    writes.length = 0;
    expect((await reconcile(client, file({ bots: [{ ...lead, skills: [{ ...edited, enabled: false }] }, priya] }), options())).lines)
      .toEqual(['skill "launch-report" for "Room Lead": turn off']);
    expect(writes).toEqual(["PATCH /api/bots/bot-1/skills/launch-report"]);
    expect(state.skills["bot-1"]!["own-skill"]).toEqual({ text: "mine", enabled: true });
  });

  it("writes an engine key only when none is set (or to rotate it), and never says it", async () => {
    const engine = { kind: "claude", key: { env: "ANTHROPIC_API_KEY" } };
    const env = { ANTHROPIC_API_KEY: "sk-ant-test-0123456789abcdefghij" };
    const { client, writes } = workspace();
    const first = await reconcile(client, file({ engines: [engine] }), options({ env }));
    expect(first.lines[0]).toBe("engine claude: key «redacted 32 chars»");
    expect(JSON.stringify(first)).not.toContain("sk-ant-test");
    expect(writes[0]).toBe("PUT /api/config");
    writes.length = 0;
    expect((await reconcile(client, file({ engines: [engine] }), options({ env: {} }))).lines).toEqual([]);
    expect(writes).toEqual([]);
    expect((await reconcile(client, file({ engines: [engine] }), options({ env, rotateSecrets: true }))).lines[0]).toMatch(/^engine claude: key «redacted 32 chars»/);
    await expect(reconcile(client, file({ engines: [engine] }), options({ env: {}, rotateSecrets: true }))).rejects.toThrow("ANTHROPIC_API_KEY is not set");
  });

  it("keeps a base URL given as a secret out of the plan, and reads it only when the key is written", async () => {
    const engine = { kind: "claude", key: { env: "ANTHROPIC_API_KEY" }, baseUrl: { env: "ANTHROPIC_BASE_URL" } };
    const env = { ANTHROPIC_API_KEY: "sk-ant-test-0123456789abcdefghij", ANTHROPIC_BASE_URL: "https://gw.example.com/v1/team-7f3a9c" };
    const { client } = workspace();
    const first = await reconcile(client, file({ engines: [engine] }), options({ env }));
    expect(first.lines[0]).toBe("engine claude: key «redacted 32 chars» · base URL set");
    expect(JSON.stringify(first)).not.toContain("team-7f3a9c");
    const again = await reconcile(client, file({ engines: [engine] }), options({ env: {} }));
    expect(again.lines).toEqual(["engine claude: its key is already set and the server does not show its base URL, so the file's was not compared (--rotate-secrets writes both)"]);
    expect(again).toMatchObject({ created: 0, changed: 0, writes: 0 });
  });

  it("of two bots with the file's name, changes the one in the file's team, never the other team's", async () => {
    // someone else's Priya, in Sales, listed before the team's own
    const { client, writes, state } = workspace({ structure: true, units: [{ id: "s", name: "Sales" }, { id: "r", name: "Launch Room" }], bots: [
      { id: "sales-priya", name: "Priya", section: "Sales", title: "Account manager", soul: "Sell." },
      { id: "room-priya", name: "Priya", section: "Launch Room", title: "Buyer", approvalMode: "ask" }] });
    Object.assign(state.botUnit, { "sales-priya": "s", "room-priya": "r" });
    const applied = await reconcile(client, file(), options());
    expect(applied.lines).toContain('bot "Priya": update title "Buyer" → "Skeptical buyer"; approval Ask → Full access; computer auto → browser; browser profile its own → guest; tools changed');
    expect(state.bots.find((bot) => bot.id === "sales-priya")).toEqual({ id: "sales-priya", name: "Priya", section: "Sales", title: "Account manager", soul: "Sell.",
      busy: false, description: "", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
    expect(state.bots.find((bot) => bot.id === "room-priya")).toMatchObject({ title: "Skeptical buyer", approvalMode: "full" });
    writes.length = 0;
    expect(await reconcile(client, file(), options())).toMatchObject({ lines: [], writes: 0 });
  });

  it("refuses a rename onto a name another bot has, before anything is written", async () => {
    const { client, writes } = workspace({ bots: [
      { id: "m1", name: "Marcus", section: "Launch Room" }, { id: "m2", name: "Marcus Lee", section: "Launch Room" }] });
    const renamed = file({ bots: [lead, priya, { name: "Marcus Lee", was: "Marcus", team: "Launch Room", manages: [], skills: [] }] });
    await expect(reconcile(client, renamed, options({ apply: false }))).rejects.toThrow('bot "Marcus Lee": both "Marcus" (its was:) and "Marcus Lee" exist');
    expect(writes).toEqual([]);
  });

  it("names a room member that is neither in the workspace nor in the file before anything is written", async () => {
    const { client, writes } = workspace();
    const stray = file({ rooms: [{ name: "Rehearsal", members: ["Room Lead", "Nobody"] }] });
    await expect(reconcile(client, stray, options({ apply: false }))).rejects.toThrow('room "Rehearsal": no bot named "Nobody"');
    expect(writes).toEqual([]);
  });

  it("waits for a busy bot, then reports it unchanged", async () => {
    const { client, state } = workspace();
    await reconcile(client, file(), options());
    state.bots.find((bot) => bot.name === "Priya")!.busy = true;
    await expect(reconcile(client, file({ bots: [lead, { ...priya, title: "Changed" }] }), options({ waitIdleMs: 0 })))
      .rejects.toThrow('"Priya" is still working after 0s, so it was not changed');
  });

  it("refuses a tool selection the bot's engine cannot hold, before anything is written", async () => {
    const { client, writes } = workspace({ structure: true });
    // Codex limits MCP tools only: a built-in one in the selection would stop every turn it runs
    const visitor = { ...priya, model: { instanceId: "gpt", model: "gpt-6" }, tools: { deny: ["native:Bash"] } };
    await expect(reconcile(client, file({ bots: [lead, visitor] }), options({ apply: false })))
      .rejects.toThrow('bot "Priya": codex: native tool selection is not supported by this engine');
    expect(writes).toEqual([]);
    expect((await reconcile(client, file(), options({ apply: false }))).created).toBe(4);
  });

  it("refuses an engine or model the server does not have", async () => {
    const { client } = workspace();
    await expect(reconcile(client, file({ bots: [{ ...priya, model: { instanceId: "codex", model: "gpt-6" } }] }), options({ apply: false })))
      .rejects.toThrow('bot "Priya": no engine "codex" here');
    await expect(reconcile(client, file({ bots: [{ ...priya, model: { instanceId: "claude", model: "claude-opus-9" } }] }), options({ apply: false })))
      .rejects.toThrow('claude offers no model "claude-opus-9"');
  });

  it("lists every effort the engine does not offer before changing any bot", async () => {
    const { client, writes } = workspace();
    const bots = [{ ...lead, effort: "max" as const }, { ...priya, model: { instanceId: "claude", model: "claude-haiku-5" }, effort: "medium" as const }];
    for (const apply of [false, true]) {
      writes.length = 0;
      await expect(reconcile(client, file({ bots, rooms: [] }), options({ apply })))
        .rejects.toThrow('bot "Room Lead": claude/claude-sonnet-5 offers no effort "max" (try low, medium, high)\n'
          + 'bot "Priya": claude/claude-haiku-5 offers no effort "medium" (leave effort out)');
      expect(writes.filter((write) => write.includes("/api/bots"))).toEqual([]);
    }
    await expect(reconcile(client, file({ bots: [{ ...lead, effort: "high" }], rooms: [] }), options({ apply: false }))).resolves.toBeDefined();
  });
});

describe("team apply with groups", () => {
  const ana: DesiredBot = { name: "Ana", team: "Sales", manages: [], skills: [] };
  const sales = (patch: Partial<TeamFile> = {}) => file({ teams: [{ name: "Sales", brief: "We sell.", prune: true }], bots: [ana], rooms: [], ...patch });

  it("makes each team a group, puts its bots in it and writes the brief there, with no department", async () => {
    const { client, writes, state } = workspace({ structure: true });
    const plan = await reconcile(client, sales(), options({ apply: false }));
    expect(plan.lines).toEqual(['group "Sales": create, to be activated in Groups · brief set (1 line)', 'bot "Ana": create (team Sales)']);
    expect(writes).toEqual([]);

    const applied = await reconcile(client, sales(), options());
    expect(applied.lines).toEqual(plan.lines);
    expect(writes).toEqual(["POST /api/org/units", "PUT /api/org/units/unit-1/people/me", "PUT /api/org/units/unit-1/context", "POST /api/bots"]);
    expect(state.sections).toEqual([]);
    expect(state.bots[0]).not.toHaveProperty("section");
    expect(state.botUnit["bot-2"]).toBe("unit-1");

    writes.length = 0;
    expect(await reconcile(client, sales(), options())).toMatchObject({ lines: [], created: 0, changed: 0, writes: 0 });
  });

  it("uses the group that already has the name, and moves a bot that is in another one", async () => {
    const { client, writes, state } = workspace({ structure: true, units: [{ id: "s", name: "sales" }, { id: "o", name: "Old" }], bots: [{ id: "a", name: "Ana" }] });
    state.botUnit.a = "o";
    state.unitContexts.s = "We sell.";
    const applied = await reconcile(client, sales(), options());
    expect(applied.lines).toEqual(['bot "Ana": group "Old" → "Sales"']);
    expect(writes).toEqual(["PUT /api/bots/a/unit"]);
    expect(state.botUnit.a).toBe("s");
  });

  it("makes a team's chief its group's coordinator, with no department", async () => {
    const { client, state } = workspace({ structure: true });
    const briefed = file({ teams: [{ name: "Launch Room", brief: "We rehearse a launch.", prune: true }] });
    await reconcile(client, briefed, options());
    const group = state.units[0]!;
    expect(state.sections).toEqual([]);
    expect(state.unitContexts[group.id]).toBe("We rehearse a launch.");
    expect(state.bots.map((bot) => state.botUnit[bot.id])).toEqual([group.id, group.id]);
    expect(group.coordinatorId).toBe(state.bots.find((bot) => bot.name === "Room Lead")!.id);
    expect(await reconcile(client, briefed, options())).toMatchObject({ lines: [], writes: 0 });
  });

  it("says which chief and manages of a file no longer take effect, instead of dropping them quietly", async () => {
    const { client } = workspace({ structure: false });
    const said: Array<{ warning?: string }> = [];
    await reconcile(client, file({ bots: [{ ...lead, manages: ["Launch Room"] }, priya] }), options({ progress: (event) => said.push(event as { warning?: string }) }));
    expect(said.map((event) => event.warning).filter((warning) => warning?.includes("Room Lead"))).toEqual([
      'bot "Room Lead": chief not applied, since a team is led by its group\'s coordinator and no group is made for it',
      'bot "Room Lead": manages not applied; a group above those teams, with a coordinator, covers them',
    ]);
  });

  it("applies without teams, saying so, for who may not make groups", async () => {
    const { client, writes, state } = workspace({ structure: false });
    const said: unknown[] = [];
    const plan = await reconcile(client, sales(), options({ apply: false, progress: (event) => said.push(event) }));
    expect(plan.lines).toEqual(['team "Sales": brief not written (a brief is a group\'s context, which takes org.manage)', 'bot "Ana": create']);
    await reconcile(client, sales(), options());
    expect(state.sections).toEqual([]);
    expect(state.units).toEqual([]);
    expect(state.bots[0]).not.toHaveProperty("section");
    expect(writes).not.toContain("POST /api/org/units");
    expect(said).toEqual([{ event: "warning", warning: expect.stringContaining("without a team") }]);
  });

  it("prunes the bots of the team's group the file leaves out", async () => {
    const { client, state } = workspace({ structure: true });
    await reconcile(client, sales(), options());
    state.bots.push({ id: "old", name: "Old visitor", busy: false });
    state.botUnit.old = state.units[0]!.id;
    const pruned = await reconcile(client, sales(), options({ prune: true }));
    expect(pruned.lines).toEqual(['bot "Old visitor": delete (not in file)']);
    expect(state.bots.map((bot) => bot.name)).toEqual(["Ana"]);
  });
});

describe("team export with groups", () => {
  it("writes a grouped bot's group as its team, with the group's context as brief, and applies back unchanged", async () => {
    const { client, state } = workspace({ structure: true, units: [{ id: "s", name: "Sales" }], bots: [{ id: "a", name: "Ana", section: "Old folder" }, { id: "b", name: "Bea" }] });
    Object.assign(state.botUnit, { a: "s", b: "s" });
    state.unitContexts.s = "We sell.";
    const dir = mkdtempSync(join(tmpdir(), "dmz-team-export-"));
    try {
      const out = join(dir, "team.yaml");
      const ctx = { positionals: [], flags: { out, team: ["sales"] }, env: {}, client: async () => client, output: new Output({ out: () => {}, err: () => {}, readStdin: async () => "" }, {}), io: { out: () => {}, err: () => {}, readStdin: async () => "" } } as unknown as VerbContext;
      await teamExportVerb(ctx);
      const back = loadTeamFile(out);
      expect(back.teams).toEqual([{ name: "Sales", brief: "We sell.\n", prune: false }].map((team) => ({ ...team, brief: expect.stringContaining("We sell.") })));
      expect(back.bots.map((bot) => [bot.name, bot.team])).toEqual([["Ana", "Sales"], ["Bea", "Sales"]]);
      expect(await reconcile(client, back, options())).toMatchObject({ lines: [], writes: 0 });
    } finally {
      await removeTempDir(dir);
    }
  });
});

describe("team export of a team's rooms", () => {
  it("writes a room made of one group's bots under that team, and --team keeps it", async () => {
    const { client, state } = workspace({ structure: true, units: [{ id: "s", name: "Sales" }, { id: "o", name: "Ops" }],
      bots: [{ id: "a", name: "Ana" }, { id: "b", name: "Bea" }, { id: "c", name: "Cy" }],
      groups: [{ id: "r", name: "Desk", memberIds: ["a", "b"] }, { id: "x", name: "Cross", memberIds: ["a", "c"] }] });
    Object.assign(state.botUnit, { a: "s", b: "s", c: "o" });
    const dir = mkdtempSync(join(tmpdir(), "dmz-team-export-"));
    try {
      const out = join(dir, "team.yaml");
      const ctx = { positionals: [], flags: { out, team: ["sales"] }, env: {}, client: async () => client, output: new Output({ out: () => {}, err: () => {}, readStdin: async () => "" }, {}), io: { out: () => {}, err: () => {}, readStdin: async () => "" } } as unknown as VerbContext;
      await teamExportVerb(ctx);
      expect(loadTeamFile(out).rooms.map((room) => [room.name, room.team])).toEqual([["Desk", "Sales"]]);
    } finally {
      await removeTempDir(dir);
    }
  });
});

describe("newBotSettings", () => {
  it("sends every limit of the file with the bot, Accept edits too, and nothing after", async () => {
    expect(newBotSettings(priya)).toEqual({ approvalMode: "full", computer: "browser", browser: true, browserProfile: "guest", toolScope: { deny: ["mcp:mail:*"] } });
    expect(newBotSettings({ name: "Bare", manages: [], skills: [] })).toEqual({});
    const { client, writes, state } = workspace();
    await reconcile(client, file({ teams: [], rooms: [], bots: [{ ...priya, team: undefined, approval: "edits" }] }), options());
    expect(writes).toEqual(["POST /api/bots"]);
    expect(state.bots[0]).toMatchObject({ approvalMode: "edits", computer: "browser" });
  });
});

describe("what is connected to a bot of the file", () => {
  const wanting = (...connections: DesiredBot["connections"] & {}) => file({ teams: [], rooms: [], bots: [{ ...priya, team: undefined, connections }] });

  it("goes with the bot that is made, and what was not connected is said", async () => {
    const { client, writes, state } = workspace(), applied = await reconcile(client, wanting("images", "computer"), options());
    expect(writes).toEqual(["POST /api/bots"]);
    expect(state.bots[0]!.connections).toEqual(["images"]);
    expect(applied.lines).toContainEqual('bot "Priya": not connected: computer (it takes bots.trust)');
  });

  it("is not changed on a bot that is there: a person connects it, and the file says which differ", async () => {
    const { client, writes, state } = workspace();
    await reconcile(client, wanting("images"), options());
    writes.length = 0;
    const again = await reconcile(client, wanting("images"), options());
    expect([again.lines, again.unchanged]).toEqual([[], 1]);
    const other = await reconcile(client, wanting("pages"), options());
    expect(other.lines).toEqual(['bot "Priya": connections left as they are: connect pages and disconnect images in the web app']);
    expect([writes, state.bots[0]!.connections, other.changed]).toEqual([[], ["images"], 0]);
  });

  it("is written by an export and read back, and an unknown one is refused", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-team-export-"));
    try {
      const { client } = workspace({ bots: [{ id: "a", name: "Ana", connections: ["images", "browser"] }, { id: "b", name: "Bia" }] }), out = join(dir, "team.json");
      const io = { out: () => undefined, err: () => undefined, readStdin: async () => "" };
      await teamExportVerb({ verb: "team export", flags: { out }, positionals: [], env: {}, io, output: new Output(io, {}), client: async () => client,
        signal: new AbortController().signal, defaultWaitMs: 1_000, botShell: false, interactive: false, confirm: async () => false } as VerbContext);
      expect(loadTeamFile(out).bots.map(({ name, connections }) => [name, connections])).toEqual([["Ana", ["images", "browser"]], ["Bia", undefined]]);
      writeFileSync(out, readFileSync(out, "utf8").replace('"browser"', '"laser"'));
      expect(() => loadTeamFile(out)).toThrow(/connections/);
    } finally { await removeTempDir(dir); }
  });
});

describe("botPatch", () => {
  const echo = { id: "b1", name: "Priya", section: "Launch Room", title: "Skeptical buyer", description: "", approvalMode: "full",
    computer: "browser", browserProfile: "guest", toolScope: { deny: ["native:Bash", "native:Write"] }, modelSelection: { instanceId: "claude", model: "claude-sonnet-5", effort: "high" } };

  const same: DesiredBot = { ...priya, tools: { deny: ["native:Write", "native:Bash"] } };

  it("finds nothing to change when the echo already matches, whatever the order of tool selectors", () => {
    expect(botPatch({ ...same, model: { instanceId: "claude", model: "claude-sonnet-5" } }, echo)).toEqual({ patch: {}, changes: [] });
    expect(botPatch(priya, echo)).toEqual({ patch: { toolScope: { deny: ["mcp:mail:*"] } }, changes: ["tools changed"] });
  });

  it("reads every way of selecting every tool as the same, and clears a selection to get there", () => {
    const everything: DesiredBot = { ...same, tools: null };
    expect(botPatch(everything, { ...echo, toolScope: undefined })).toEqual({ patch: {}, changes: [] });
    expect(botPatch(everything, { ...echo, toolScope: { deny: [] } })).toEqual({ patch: {}, changes: [] });
    expect(botPatch(everything, echo)).toEqual({ patch: { toolScope: null }, changes: ["tools: every tool"] });
    expect(botPatch({ ...same, tools: { allow: [] } }, { ...echo, toolScope: undefined }).patch).toEqual({ toolScope: { allow: [] } });
  });

  it("changes the model, keeps an effort the file does not name, and moves a bot to Auto computer with null", () => {
    expect(botPatch({ ...same, model: { instanceId: "claude", model: "claude-haiku-5" } }, echo)).toEqual({
      patch: { modelSelection: { instanceId: "claude", model: "claude-haiku-5", effort: "high" }, requireAvailableModel: true },
      changes: ["model claude/claude-sonnet-5 (high) → claude/claude-haiku-5 (high)"] });
    expect(botPatch({ ...same, model: { instanceId: "codex", model: "gpt-6" } }, echo).patch.modelSelection).toEqual({ instanceId: "codex", model: "gpt-6" });
    expect(botPatch({ ...same, effort: "low" }, echo).patch.modelSelection).toEqual({ instanceId: "claude", model: "claude-sonnet-5", effort: "low" });
    expect(botPatch({ ...same, computer: "auto" }, echo)).toEqual({ patch: { computer: null }, changes: ["computer browser → auto"] });
  });
});

describe("team export", () => {
  it("names a skill's file with /, so a file exported on Windows applies on Linux", () => {
    expect(skillFilePath("room-lead", "launch-report")).toBe("skills/room-lead/launch-report/SKILL.md");
  });

  it.each(["yaml", "json", "JSON"])("keeps each bot's skill files when a %s export is read back", async (extension) => {
    expect(botSkillDirs(["Room Lead", "!!!", "Room-Lead", "Room Lead 2"])).toEqual(["room-lead", "bot", "room-lead-2", "room-lead-2-2"]);
    const skill = (body: string) => `---\nname: common\ndescription: Shared.\n---\n${body}\n`;
    const { client, state } = workspace({ bots: [{ id: "bot-a", name: "Dev A" }, { id: "bot-b", name: "Dev-A" }, { id: "bot-c", name: "Dev A 2" }] });
    state.skills["bot-a"] = { common: { text: skill("first"), enabled: true } };
    state.skills["bot-b"] = { common: { text: skill("second"), enabled: true } };
    state.skills["bot-c"] = { common: { text: skill("third"), enabled: true } };
    const dir = mkdtempSync(join(tmpdir(), "dmz-team-export-"));
    try {
      const out = join(dir, `team.${extension}`);
      const ctx = { verb: "team export", flags: { out }, positionals: [], env: {}, io: { out: () => undefined, err: () => undefined, readStdin: async () => "" },
        output: new Output({ out: () => undefined, err: () => undefined, readStdin: async () => "" }, {}), client: async () => client,
        signal: new AbortController().signal, defaultWaitMs: 1_000, botShell: false, interactive: false, confirm: async () => false } as VerbContext;
      await teamExportVerb(ctx);
      if (extension === "yaml") expect(readFileSync(out, "utf8")).toMatch(/^# Written by dmzbot team export/);
      const back = loadTeamFile(out);
      expect(back.bots.map((bot) => [bot.name, bot.skills.map((s) => s.text.trim().split("\n").at(-1))])).toEqual([
        ["Dev A", ["first"]], ["Dev-A", ["second"]], ["Dev A 2", ["third"]],
      ]);
    } finally {
      await removeTempDir(dir);
    }
  });

  it.each(["yaml", "json", "JSON"])("redacts secrets in a %s export and leaves them unchanged when applied", async (extension) => {
    const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
    const { client, writes, state } = workspace({ structure: true });
    await reconcile(client, file(), options());
    state.bots.find((bot) => bot.name === "Room Lead")!.soul = `Lead the rehearsal. Pay with ${KEY}.`;
    state.unitContexts[state.units[0]!.id] = `We rehearse a launch. The staging key is ${KEY}.`;
    state.skills[state.bots.find((bot) => bot.name === "Room Lead")!.id]!["launch-report"]!.text = `---\nname: launch-report\ndescription: Write it.\n---\nUpload with ${KEY}\n`;
    const dir = mkdtempSync(join(tmpdir(), "dmz-team-export-"));
    try {
      const out = join(dir, `team.${extension}`);
      const ctx = { verb: "team export", flags: { out }, positionals: [], env: {}, io: { out: () => undefined, err: () => undefined, readStdin: async () => "" },
        output: new Output({ out: () => undefined, err: () => undefined, readStdin: async () => "" }, {}), client: async () => client,
        signal: new AbortController().signal, defaultWaitMs: 1_000, botShell: false, interactive: false, confirm: async () => false } as VerbContext;
      const exported = await teamExportVerb(ctx);
      expect((exported.result as Rec).redacted).toEqual(['team "Launch Room" brief', 'bot "Room Lead" soul', 'bot "Room Lead" skill launch-report']);
      const written = [readFileSync(out, "utf8"), readFileSync(join(dir, "skills/room-lead/launch-report/SKILL.md"), "utf8")].join("\n");
      expect(written).not.toContain(KEY);
      expect(written).toContain("«redacted");
      const back = loadTeamFile(out);
      expect(back.bots.find((bot) => bot.name === "Room Lead")).not.toHaveProperty("soul");
      expect(back.bots.find((bot) => bot.name === "Room Lead")!.skills).toEqual([]);
      expect(back.teams[0]).not.toHaveProperty("brief");
      expect(back.warnings).toEqual(expect.arrayContaining(['bot "Room Lead": its soul has a secret taken out («redacted …»), so it is left as it is']));
      writes.length = 0;
      expect(await reconcile(client, back, options())).toMatchObject({ created: 0, changed: 0, deleted: 0, writes: 0 });
      expect(state.bots.find((bot) => bot.name === "Room Lead")!.soul).toContain(KEY);
    } finally {
      await removeTempDir(dir);
    }
  });
});
