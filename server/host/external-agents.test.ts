import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import type { AutomationEvent } from "./automation-notices.ts";
import { createMandate } from "./mandate.ts";
import { createTurnActors } from "./turn-actor.ts";
import { createExternalRuntimeGate } from "./external-runtime-gate.ts";
import { createExternalAgents } from "./external-agents.ts";

const TOKEN = "fixture-external-agent-secret-0123456789abcdef";
const FILE_TOKEN = "fixture-external-file-secret-0123456789abcdef";
const ANA = `p_${"a".repeat(22)}`, BIA = `p_${"b".repeat(22)}`;

let directory: string, runtimes: string, store: string;
let active: Set<string>, access: Set<string>, events: AutomationEvent[], opened: { title: string; person: string }[];
const bot = { id: "gateway", name: "Gateway", hidden: false, tasks: [] as { threadId: string }[] };

function build() {
  const authority = createAutomationAuthority({
    people: { permissionsOf: (key) => (active.has(key) ? new Set<Permission>() : null) },
    level: (person) => (access.has(person) ? "chat" : "none"),
    report: (event) => events.push(event),
  });
  const agents = createExternalAgents({ file: store, runtimesFile: runtimes, bot: (id) => (id === bot.id ? bot : null), authority,
    open: (_botId, title, person) => { opened.push({ title, person }); const threadId = `c${opened.length}`; bot.tasks.push({ threadId }); return threadId; } });
  authority.register(agents.source);
  return { authority, agents };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "dmz-external-agents-"));
  runtimes = join(directory, "external-runtimes.json");
  store = join(directory, "external-agents.json");
  active = new Set([ANA, BIA]); access = new Set([ANA]); events = []; opened = []; bot.tasks = [{ threadId: "t1" }];
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const register = (agents: ReturnType<typeof build>["agents"], responsible = ANA) =>
  agents.register({ botId: "gateway", name: "Help desk", token: TOKEN, responsible });

describe("agents from outside registered on the server", () => {
  it("keeps only the fingerprint, in a private file, and never gives the key back", () => {
    const { agents } = build();
    const one = register(agents);
    expect(one.id).toMatch(/^xa_[0-9a-f]{24}$/);
    const saved = readFileSync(store, "utf8");
    expect(saved).not.toContain(TOKEN);
    if (process.platform !== "win32") expect(statSync(store).mode & 0o077).toBe(0);
    expect(JSON.stringify(agents.list())).not.toContain(TOKEN);
    expect(JSON.stringify(agents.list())).not.toContain("tokenHash");
    expect(agents.managed()).toEqual([expect.objectContaining({ agentId: one.id, botId: "gateway", threadId: "c1" })]);
  });

  it("refuses a responsible who is inactive or has no access to the bot, and a key already in use", () => {
    const { agents } = build();
    expect(() => register(agents, BIA)).toThrow(/access to the bot/);
    active.delete(ANA);
    expect(() => register(agents)).toThrow(/access to the bot/);
    active.add(ANA);
    register(agents);
    expect(() => register(agents)).toThrow(/already in use/);
    expect(() => register(agents)).not.toThrow(new RegExp(TOKEN));
  });

  it("opens a conversation of the responsible's own, and another when they change or delete it", () => {
    access.add(BIA);
    const { agents } = build();
    const { id, threadId } = register(agents);
    expect([threadId, opened]).toEqual(["c1", [{ title: "Help desk", person: ANA }]]);
    expect(agents.assign(id, ANA).threadId).toBe("c1");
    expect(agents.assign(id, BIA).threadId).toBe("c2");
    bot.tasks = bot.tasks.filter((task) => task.threadId !== "c2");
    expect(agents.assign(id, BIA).threadId).toBe("c3");
    expect(opened.map((one) => one.person)).toEqual([ANA, BIA, BIA]);
  });

  it("shows a registration from the operator's file with no responsible, and takes one", () => {
    writeFileSync(runtimes, JSON.stringify({ gateway: { token: FILE_TOKEN, threadId: "t1" } }), { mode: 0o600 });
    const { agents, authority } = build();
    expect(agents.list()).toEqual([expect.objectContaining({ id: "xa_f_gateway", origin: "file", botId: "gateway", name: "Gateway", responsible: undefined })]);
    expect(authority.item("xa_f_gateway")).toBeUndefined();
    agents.assign("xa_f_gateway", ANA);
    expect(authority.item("xa_f_gateway")).toMatchObject({ createdBy: ANA, botId: "gateway", enabled: true });
    expect(authority.subjectOf("xa_f_gateway")).toEqual({ kind: "external-agent", id: "xa_f_gateway" });
    expect(() => agents.revoke("xa_f_gateway")).toThrow(/operator's file/);
  });

  it("stops while its responsible can't reach the bot, says so once and comes back with them", () => {
    const { agents, authority } = build();
    const { id } = register(agents);
    access.delete(ANA);
    expect(authority.check("external-agent", id)).toBe("author-lacks-access");
    expect(authority.check("external-agent", id)).toBe("author-lacks-access");
    expect(events.filter((event) => event.type === "paused")).toHaveLength(1);
    access.add(ANA);
    expect(authority.check("external-agent", id)).toBeUndefined();
    expect(events.filter((event) => event.type === "resumed")).toHaveLength(1);
  });

  it("forgets one that is revoked, and remembers the others across a restart", () => {
    const first = build();
    const removed: string[] = [];
    first.authority.onRemoved((id) => removed.push(id));
    const { id } = register(first.agents);
    expect(build().agents.list()).toEqual([expect.objectContaining({ id, responsible: ANA })]);
    first.agents.revoke(id);
    expect(removed).toEqual([id]);
    expect(first.agents.managed()).toEqual([]);
    expect(build().agents.list()).toEqual([]);
  });

  it("names the agent behind a hand-off's run", () => {
    writeFileSync(runtimes, JSON.stringify({ gateway: { token: FILE_TOKEN, threadId: "t1" } }), { mode: 0o600 });
    const { agents } = build();
    const { id, threadId } = register(agents);
    const own = agents.runId({ botId: "gateway", threadId, agentId: id });
    expect(agents.responsibleOfRun(own)).toEqual({ id, person: ANA });
    // With nobody responsible the file's run is named as before.
    expect(agents.runId({ botId: "gateway", threadId: "t1" })).toBe("external-runtime:gateway:t1");
    expect(agents.responsibleOfRun("external-runtime:gateway:t1")).toBeUndefined();
    agents.assign("xa_f_gateway", ANA);
    expect(agents.responsibleOfRun(agents.runId({ botId: "gateway", threadId: "t1" }))).toEqual({ id: "xa_f_gateway", person: ANA });
    // Work handed on before a responsible was there never takes one later.
    expect(agents.responsibleOfRun("external-runtime:gateway:t1")).toBeUndefined();
  });

  it("never gives work handed on under one responsible to the next", () => {
    access.add(BIA);
    const { agents } = build();
    const { id, threadId } = register(agents);
    const before = agents.runId({ botId: "gateway", threadId, agentId: id });
    agents.assign(id, BIA);
    expect(agents.responsibleOfRun(before)).toBeUndefined();
    agents.assign(id, ANA);
    expect(agents.responsibleOfRun(before)).toBeUndefined();
  });
});

describe("the mandate of an agent from outside", () => {
  it("decides the work it hands on: refused without the class, allowed once its responsible gives it", () => {
    const { authority, agents } = build();
    const { id } = register(agents);
    const turns = createTurnActors({
      lines: () => [], root: () => undefined, handedFor: () => undefined,
      externalOfWork: () => { const found = agents.responsibleOfRun(agents.runId({ botId: "gateway", threadId: "", agentId: id })); return found && { ...found, beyond: [] }; },
      externalPerson: (one) => (authority.blocked("external-agent", authority.item(one)!) ? undefined : authority.item(one)!.createdBy),
    });
    turns.directTurn("dst", "g1", undefined, { workId: "w1" });
    const mandates = createMandate({
      file: join(directory, "mandates.json"), pendingFile: join(directory, "pending.json"), log: { record: () => {} } as never, authority, turns,
      runOf: () => undefined, resumable: () => false, waitSetByPerson: () => false, botApiThread: () => false, permissionsOf: () => new Set<Permission>(["bots.trust"]),
      ownerOf: () => null, ownAgent: () => false, botAsksBeforeSending: () => false, confined: () => false,
      refused: () => {}, waiting: () => {}, personId: () => undefined, audit: () => {},
    });
    const write = { botId: "gateway", threadId: "dst", generation: "g1", cls: "write" as const, tool: "x" };
    expect(mandates.unattended(write)).toMatchObject({ subject: { kind: "external-agent", id }, responsible: ANA });
    expect(mandates.ask(write)).toMatchObject({ kind: "refuse", reason: "outside-mandate" });
    mandates.give(id, { classes: ["write"], native: "refused", outside: "refuse" }, { person: ANA, unattended: false });
    expect(mandates.ask(write)).toEqual({ kind: "allow" });
    access.delete(ANA);
    expect(mandates.ask(write)).toMatchObject({ kind: "refuse", reason: "responsible-lacks" });
  });
});

describe("a teammate the responsible can't reach", () => {
  const reaching = (botIds: Set<string>) => {
    const { id } = register(build().agents);
    const { authority, agents } = build();
    const gate = createExternalRuntimeGate({
      dataDir: directory, bot: (botId) => (botId === bot.id ? bot : { ...bot, id: botId }), authority,
      // The agent's own bot hands to "peer", which hands on to "third".
      work: (workId) => ({
        root: { rootId: "root", requester: { kind: "external_runtime", runId: agents.runId({ botId: "gateway", threadId: "c1", agentId: id }) }, assignee: { botId: "gateway" } },
        peer: { rootId: "root", parentId: "root", requester: { kind: "bot_turn" }, assignee: { botId: "peer" } },
        third: { rootId: "root", parentId: "peer", requester: { kind: "bot_turn" }, assignee: { botId: "third" } },
      })[workId],
      people: { active: () => [], nameOf: () => null, byKey: () => null },
      level: (person, botId) => (access.has(person) && (botId === "gateway" || botIds.has(botId)) ? "chat" : "none"),
      open: () => "c2", audit: () => {},
    });
    const turns = createTurnActors({
      lines: () => [], root: () => undefined, handedFor: () => ANA,
      externalOfWork: gate.ofWork, externalPerson: gate.person, externalReaches: gate.reaches,
    });
    const mandates = createMandate({
      file: join(directory, "mandates.json"), pendingFile: join(directory, "pending.json"), log: { record: () => {} } as never, authority, turns,
      runOf: () => undefined, resumable: () => false, waitSetByPerson: () => false, botApiThread: () => false, permissionsOf: () => new Set<Permission>(["bots.trust"]),
      ownerOf: () => null, ownAgent: () => false, botAsksBeforeSending: () => false, confined: () => false,
      refused: () => {}, waiting: () => {}, personId: () => undefined, audit: () => {},
    });
    mandates.give(id, { classes: ["write"], native: "refused", outside: "refuse" }, { person: ANA, unattended: false });
    const on = (workId: string) => {
      turns.directTurn(`${workId}-chat`, `g-${workId}`, undefined, { workId });
      return { botId: workId === "root" ? "gateway" : workId, threadId: `${workId}-chat`, generation: `g-${workId}`, cls: "write" as const, tool: "x" };
    };
    return { turns, mandates, on };
  };

  it("runs there with no person's authority, and the mandate does not reach it", () => {
    const { turns, mandates, on } = reaching(new Set(["third"]));
    const root = on("root"), peer = on("peer"), third = on("third");
    expect(turns.turnActorOf(root.threadId, root.generation)).toBe(ANA);
    expect(mandates.ask(root)).toEqual({ kind: "allow" });
    for (const turn of [peer, third]) {
      expect(turns.turnActorOf(turn.threadId, turn.generation), turn.botId).toBeNull();
      expect(turns.byAutomation(turn.threadId, turn.generation)).toBe(true);
      // As with an agent of the file with nobody responsible: unattended work with no authorisation.
      expect(mandates.ask(turn), turn.botId).toMatchObject({ kind: "refuse", reason: "unknown-mandate" });
    }
  });

  it("is checked on every call: access lost mid-turn takes the authority there at once", () => {
    const bots = new Set(["peer", "third"]);
    const { turns, mandates, on } = reaching(bots);
    const peer = on("peer");
    expect(turns.turnActorOf(peer.threadId, peer.generation)).toBe(ANA);
    expect(mandates.ask(peer)).toEqual({ kind: "allow" });
    bots.delete("peer");
    expect(turns.turnActorOf(peer.threadId, peer.generation)).toBeNull();
    expect(mandates.ask(peer)).toMatchObject({ kind: "refuse", reason: "unknown-mandate" });
  });
});

describe("the changes made by asking", () => {
  it("are the screen's own: the same records, names and Audit lines", () => {
    access.add(BIA);
    const audited: { actor: string; event: string; details?: unknown }[] = [];
    const { id } = createExternalAgents({ file: store, runtimesFile: runtimes, bot: (botId) => (botId === bot.id ? bot : null),
      authority: build().authority, open: () => "c1" }).register({ botId: "gateway", name: "Help desk", token: TOKEN, responsible: ANA });
    const gate = createExternalRuntimeGate({
      dataDir: directory, bot: (id) => (id === bot.id ? bot : null), authority: build().authority, work: () => undefined,
      people: { active: () => [{ key: ANA, name: "Ana" }, { key: BIA, name: "Bia" }], nameOf: (key) => (key === ANA ? "Ana" : "Bia"), byKey: (key) => ({ id: key === ANA ? "u-ana" : "u-bia" }) },
      level: (person) => (access.has(person) ? "chat" : "none"), open: (_botId, _title, _person) => { bot.tasks.push({ threadId: "g1" }); return "g1"; },
      audit: (entry) => audited.push(entry),
    });
    expect(gate.settings.list()).toEqual([{ id, origin: "app", botId: "gateway", botName: "Gateway", name: "Help desk", responsible: { key: ANA, name: "Ana" }, stopped: false }]);
    expect(gate.settings.people("gateway").map((one) => one.name)).toEqual(["Ana", "Bia"]);
    gate.settings.assign("u-owner", id, BIA);
    gate.settings.revoke("u-owner", id);
    expect(audited.map((line) => [line.actor, line.event])).toEqual([["u-owner", "agents.external-responsible"], ["u-owner", "agents.external-revoked"]]);
    expect(gate.settings.list()).toEqual([]);
    expect(JSON.stringify(audited)).not.toContain(TOKEN);
  });
});
