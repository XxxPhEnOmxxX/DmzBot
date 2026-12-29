// What happens when a bot's turn is refused for want of a permission (ADR 0021, item 4): the conversation is told,
// the Audit page gets one line without content, and unattended work is logged and its responsible told once per run.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { AuditEntry } from "../identity/audit.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createAgentDenials, createAgentDenialsHost, type AgentDenialsDeps, type UnattendedRun } from "./agent-denials.ts";
import { createAutomationLog } from "./automation-log.ts";

const ANA = `p_${"a".repeat(22)}`;
const folder = mkdtempSync(join(tmpdir(), "dmz-denials-"));
afterAll(async () => { await removeTempDir(folder); });
let files = 0;

function setup(over: Partial<AgentDenialsDeps> = {}) {
  const audits: AuditEntry[] = [], notices: unknown[] = [], told: unknown[] = [];
  const runs = new Map<string, UnattendedRun>();
  const log = createAutomationLog({ file: join(folder, `log-${++files}.json`) });
  const denials = createAgentDenials({
    botName: () => "Scout",
    personId: (key) => (key === ANA ? "person-ana" : undefined),
    audit: (entry) => { audits.push(entry); },
    notice: (threadId, botId, permission) => { notices.push({ threadId, botId, permission }); },
    unattended: (turn) => runs.get(turn.generation) ?? null,
    tell: (person, news) => { told.push({ person, ...news }); },
    log, now: () => 7,
    ...over,
  });
  return { denials, audits, notices, told, runs, log };
}
const turn = (generation = "g1", actor: string | undefined = ANA) => ({ botId: "b1", threadId: "t1", generation, ...(actor ? { actor } : {}) });
const routine: UnattendedRun = { subject: { kind: "routine", id: "r1" }, runId: "run1" };

describe("a refusal for want of a permission", () => {
  it("is one audit line per permission and route, counted, written when the turn ends", () => {
    const { denials, audits } = setup();
    for (let n = 0; n < 3; n++) denials.deny(turn(), "publish.create", "actor-lacks", "POST pages/publish");
    denials.deny(turn(), "bots.manage", "owner-lacks", "POST bots");
    expect(audits).toEqual([]);
    denials.flush(turn());
    expect(audits).toEqual([
      { actor: "person-ana", event: "agents.denied", details: { bot: "b1", botName: "Scout", permission: "publish.create", route: "POST pages/publish", count: 3 } },
      { actor: "person-ana", event: "agents.denied", details: { bot: "b1", botName: "Scout", permission: "bots.manage", route: "POST bots", count: 1 } },
    ]);
    denials.flush(turn());
    expect(audits).toHaveLength(2);
  });

  it("tells the conversation once per permission in a turn", () => {
    const { denials, notices } = setup();
    denials.deny(turn(), "publish.create", "actor-lacks", "POST pages/publish");
    denials.deny(turn(), "publish.create", "actor-lacks", "POST pages/update");
    denials.deny(turn(), "bots.manage", "actor-lacks", "POST bots");
    expect(notices).toEqual([
      { threadId: "t1", botId: "b1", permission: "publish.create" },
      { threadId: "t1", botId: "b1", permission: "bots.manage" },
    ]);
  });

  it("writes nothing for a turn without one", () => {
    const { denials, audits } = setup();
    denials.flush(turn());
    denials.flushAll();
    expect(audits).toEqual([]);
  });

  it("writes what is pending when the server stops", () => {
    const { denials, audits } = setup();
    denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish");
    denials.deny(turn("g2"), "publish.create", "actor-lacks", "POST pages/publish");
    denials.flushAll();
    expect(audits).toHaveLength(2);
  });

  it("logs nothing and tells nobody's inbox for a person's turn", () => {
    const { denials, told, log } = setup();
    denials.deny(turn(), "publish.create", "actor-lacks", "POST pages/publish");
    denials.flushAll();
    expect(log.events()).toEqual([]);
    expect(told).toEqual([]);
  });

  it("names the system when nobody asked for the turn", () => {
    const { denials, audits, told, runs } = setup();
    runs.set("g1", routine);
    denials.deny(turn("g1", ""), "publish.create", "no-actor", "POST pages/publish");
    denials.flushAll();
    expect(audits[0]!.actor).toBe("system");
    expect(told).toEqual([]);
  });

  it("logs unattended work and tells its responsible once per run, with the count", () => {
    const { denials, told, runs, log } = setup();
    runs.set("g1", routine);
    runs.set("g2", routine);
    runs.set("g3", { ...routine, runId: "run2" });
    denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish");
    denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish");
    denials.flush(turn("g1"));
    denials.deny(turn("g2"), "publish.create", "owner-lacks", "POST pages/publish");
    denials.flush(turn("g2"));
    expect(told).toEqual([{ person: ANA, botId: "b1", count: 2, subject: routine.subject }]);
    denials.deny(turn("g3"), "publish.create", "owner-inactive", "POST pages/publish");
    denials.flush(turn("g3"));
    expect(told).toHaveLength(2);
    expect(log.events()).toMatchObject([
      { type: "mandate-refused", subject: routine.subject, responsible: ANA, runId: "run1", threadId: "t1", tool: "POST pages/publish", reason: "responsible-lacks", count: 2, needsAttention: true },
      { runId: "run1", reason: "owner-lacks", count: 1 },
      { runId: "run2", reason: "owner-inactive", count: 1 },
    ]);
  });

  it("tells the responsible of handed-on work, once per turn, without a log line", () => {
    const { denials, told, runs, log } = setup();
    runs.set("g1", {});
    denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish");
    denials.flush(turn("g1"));
    expect(told).toEqual([{ person: ANA, botId: "b1", count: 1 }]);
    expect(log.events()).toEqual([]);
  });

  it("keeps the refusal standing when nothing can be written", () => {
    const boom = () => { throw new Error("disk"); };
    const { denials, runs } = setup({ audit: boom, notice: boom, tell: boom });
    runs.set("g1", routine);
    expect(() => { denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish"); denials.flush(turn("g1")); }).not.toThrow();
  });
});

describe("a refusal by the mandate", () => {
  const about = { responsible: ANA, subject: routine.subject!, runId: "run1" };

  it("is one audit line per class and tool, counted when the turn ends, and one notice per run", () => {
    const { denials, audits, told } = setup();
    denials.refused(turn(), about, "send-pay", "send_mail");
    denials.refused(turn(), about, "send-pay", "send_mail");
    denials.refused(turn(), about, "native", "bash");
    expect(audits).toEqual([]);
    denials.flush(turn());
    denials.refused(turn("g2"), about, "delete", "drop");
    denials.flush(turn("g2"));
    expect(audits).toMatchObject([
      { actor: "person-ana", event: "agents.mandate-refused", details: { bot: "b1", botName: "Scout", class: "send-pay", tool: "send_mail", count: 2 } },
      { event: "agents.mandate-refused", details: { class: "native", tool: "bash", count: 1 } },
      { event: "agents.mandate-refused", details: { class: "delete" } },
    ]);
    expect(told).toEqual([{ person: ANA, botId: "b1", count: 3, subject: { kind: "routine", id: "r1" } }]);
  });

  it("is audited as the system's and told to nobody when no responsible is known", () => {
    const { denials, audits, told } = setup();
    denials.refused(turn("g3", undefined), {}, "write", "save");
    denials.flushAll();
    expect(audits).toMatchObject([{ actor: "system", event: "agents.mandate-refused" }]);
    expect(told).toEqual([]);
  });
});

describe("a refusal by a gate, like an internal address a load may not reach", () => {
  it("is a line of unattended work with its reason, and one notice per run", () => {
    const { denials, audits, told, runs, log } = setup();
    runs.set("g1", routine);
    denials.gate(turn(), "data_load", "internal-address");
    denials.gate(turn(), "data_load", "internal-address");
    denials.flush(turn());
    expect(log.events()).toEqual([{ at: 7, type: "gate-refused", subject: { kind: "routine", id: "r1" }, responsible: ANA, runId: "run1", threadId: "t1", tool: "data_load", reason: "internal-address", needsAttention: true, count: 2 }]);
    expect(told).toEqual([{ person: ANA, botId: "b1", count: 1, subject: { kind: "routine", id: "r1" }, reason: "internal-address" }]);
    expect(audits).toEqual([]);
  });

  it("records nothing for a turn a person asked for, nor for work of no known run", () => {
    const { denials, told, runs, log } = setup();
    denials.gate(turn(), "data_load", "internal-address");
    runs.set("g2", {});
    denials.gate(turn("g2"), "data_load", "internal-address");
    expect([log.events(), told]).toEqual([[], []]);
  });
});

describe("the notice to whoever answers for the work", () => {
  it.each([
    ["internal-address", "at an internal address that isn't released"],
    ["outside-policy", "lack of permission"],
  ])("for %s says %s", (reason, words) => {
    const sent: string[] = [];
    const host = createAgentDenialsHost({
      dataDir: mkdtempSync(join(folder, "host-")),
      store: { bot: () => ({ id: "b1", name: "Scout" }) as never, groupByThread: () => undefined, appendMessage: () => undefined as never },
      people: { byKey: () => ({ id: "person-ana" }) }, audit: () => {},
      authority: () => ({ subjectOfRun: () => ({ kind: "routine", id: "r1" }), item: () => undefined }) as never,
      turns: { byAutomation: () => true }, runOf: (_thread, generation) => generation,
      inbox: () => ({ deliver: (_to, { text }) => sent.push(text) }), language: () => "en",
    });
    host.gate(turn(), "data_load", reason);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(words);
  });
});

it("tells who answers for a bot, once for each demand, that nobody was behind it, and nothing of what it was", () => {
  const sent: { to: string; text: string }[] = [], dataDir = mkdtempSync(join(folder, "alone-"));
  const open = () => createAgentDenialsHost({
    dataDir, store: { bot: () => ({ id: "b1", name: "Scout" }) as never, groupByThread: () => undefined, appendMessage: () => undefined as never },
    people: { byKey: () => ({ id: "person-ana" }) }, audit: () => {}, authority: () => undefined, turns: { byAutomation: () => false }, runOf: () => undefined,
    inbox: () => ({ deliver: (to, { text }) => sent.push({ to, text }) }), language: () => "en",
  });
  for (const demand of ["d1", "d1", "d2"]) open().alone(ANA, { botId: "b1", demand });
  expect(sent).toEqual([1, 2].map(() => ({ to: ANA, text: expect.stringMatching(/^Scout was woken for work with no person behind it/) })));
});

it("tells whoever answers for an automation once for each demand it was woken for, and not at each wake", () => {
  const demands = new Map<string, string[] | undefined>(), { denials, told, runs } = setup({ demandsOf: ({ generation }) => demands.get(generation ?? "") });
  const refuse = (generation: string, of: string[] | undefined) => {
    demands.set(generation, of);
    denials.refused(turn(generation), { subject: routine.subject, responsible: ANA }, "native", "Bash");
    denials.flush(turn(generation));
    return told.splice(0).length;
  };
  expect([refuse("w1", ["d1"]), refuse("w2", ["d1"]), refuse("w3", ["d1", "d2"]), refuse("w4", ["d2"])]).toEqual([1, 0, 1, 0]);
  expect([refuse("w5", []), refuse("w6", [])], "woken for one that is gone: once for the automation").toEqual([1, 0]);
  expect([refuse("c1", undefined), refuse("c2", undefined)], "a turn nobody woke, as ever").toEqual([1, 1]);
  runs.set("w7", {});
  demands.set("w7", ["d3"]);
  denials.deny(turn("w7"), "publish.create", "actor-lacks", "POST pages/publish");
  denials.flush(turn("w7"));
  expect(told.splice(0)).toHaveLength(1);
  expect(refuse("w8", ["d3"]), "a permission it lacks counts too").toBe(0);
});

describe("a refusal in work handed on, which no run is behind", () => {
  const RUI = `p_${"r".repeat(22)}`;
  const handedOn = (over: Partial<AgentDenialsDeps> = {}) => {
    const noted: unknown[] = [], at = { work: "w1" as string | undefined };
    const all = setup({ work: { of: () => at.work, note: (_turn, what) => { noted.push(what); } }, answersFor: () => RUI, unattended: () => ({}), ...over });
    return { ...all, noted, at };
  };
  const refuse = ({ denials }: { denials: ReturnType<typeof createAgentDenials> }, generation: string, known = false) => {
    denials.refused(turn(generation), known ? { subject: { kind: "webhook", id: "h1" }, responsible: ANA } : {}, "write", "save");
    denials.flush(turn(generation));
  };

  it("tells whoever answers for the bot once per piece of work when its automation is no longer known, and is still the system's on the Audit page", () => {
    const all = handedOn();
    refuse(all, "g1");
    refuse(all, "g2");
    expect(all.told).toEqual([{ person: RUI, botId: "b1", count: 1 }]);
    expect(all.audits.map((one) => one.actor)).toEqual(["system", "system"]);
    all.at.work = "w2";
    refuse(all, "g3");
    expect(all.told).toHaveLength(2);
  });

  it("tells the automation's own responsible when it is known, once per piece of work too", () => {
    const all = handedOn();
    refuse(all, "g1", true);
    refuse(all, "g2", true);
    expect(all.told).toEqual([{ person: ANA, botId: "b1", count: 1, subject: { kind: "webhook", id: "h1" } }]);
  });

  it("does the same for a permission nobody is there to have", () => {
    const all = handedOn();
    for (const generation of ["g1", "g2"]) {
      all.denials.deny({ botId: "b1", threadId: "t1", generation }, "connectors.manage", "actor-lacks", "POST mcp-servers");
      all.denials.flush(turn(generation));
    }
    expect(all.told).toEqual([{ person: RUI, botId: "b1", count: 1 }]);
    expect(all.noted, "for whoever handed it on").toEqual(["connectors.manage", "connectors.manage"]);
  });

  it("tells nobody where there is neither a run nor work, nor anyone who answers for the bot", () => {
    const none = handedOn();
    none.at.work = undefined;
    refuse(none, "g1");
    const nobody = handedOn({ answersFor: () => null });
    refuse(nobody, "g1");
    expect([none.told, nobody.told]).toEqual([[], []]);
  });

  it("tells them of a run whose automation is no longer known", () => {
    const all = handedOn();
    all.at.work = undefined;
    for (const generation of ["g1", "g2"]) { all.denials.refused(turn(generation), { runId: "run1" }, "write", "save"); all.denials.flush(turn(generation)); }
    expect(all.told).toEqual([{ person: RUI, botId: "b1", count: 1 }]);
  });
});

describe("a server that goes before the turn ends", () => {
  const about = { responsible: ANA, subject: routine.subject!, runId: "run1" };
  /** One server after another on the same files; `told` keeps what each said. */
  const servers = () => {
    const file = join(folder, `pending-${++files}.json`), log = createAutomationLog({ file: join(folder, `log-${files}.json`) });
    return { file, start: () => setup({ pendingFile: file, log, unattended: () => routine }) };
  };

  it("has what was refused on the Audit page and its responsible told by the next start, once", () => {
    const { start } = servers(), cut = start();
    cut.denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish");
    cut.denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish");
    cut.denials.refused(turn("g2"), { ...about, runId: "run2" }, "send-pay", "send_mail");
    expect([cut.audits, cut.told]).toEqual([[], []]);
    const next = start();
    next.denials.flushAll();
    expect(next.audits).toMatchObject([
      { actor: "person-ana", event: "agents.denied", details: { permission: "publish.create", route: "POST pages/publish", count: 2 } },
      { actor: "person-ana", event: "agents.mandate-refused", details: { class: "send-pay", tool: "send_mail", count: 1 } },
    ]);
    expect(next.told).toHaveLength(2);
    const later = start();
    later.denials.flushAll();
    expect([later.audits, later.told]).toEqual([[], []]);
  });

  it("says nothing again of a turn that had ended", () => {
    const { start } = servers(), first = start();
    first.denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish");
    first.denials.refused(turn("g1"), about, "native", "bash");
    first.denials.flush(turn("g1"));
    expect(first.audits).toHaveLength(2);
    const next = start();
    next.denials.flushAll();
    expect([next.audits, next.told]).toEqual([[], []]);
  });

  it("starts with nothing from a file it cannot read, and still refuses when it cannot write one", () => {
    const { file, start } = servers();
    writeFileSync(file, "{ not json");
    const { denials, audits } = start();
    denials.flushAll();
    expect(audits).toEqual([]);
    const nowhere = setup({ pendingFile: join(folder, "no", "such", "\0") });
    expect(() => { nowhere.denials.deny(turn("g1"), "publish.create", "actor-lacks", "POST pages/publish"); nowhere.denials.flush(turn("g1")); }).not.toThrow();
    expect(nowhere.audits).toHaveLength(1);
  });
});
