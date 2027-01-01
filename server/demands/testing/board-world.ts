// Bots, people and groups of the tests of who reads and who changes a demand, over the real lifecycle and lines.
import { onTestFinished } from "vitest";

import type { NewDemand } from "../../../shared/demands.ts";
import type { Assignment } from "../../runtime/types.ts";
import { openRuntimeStore } from "../../runtime/store.ts";
import type { UsageRow } from "../../usage-ledger.ts";
import { createLineAccess, type LineAction } from "../../work-lines/access.ts";
import type { NamedKey } from "../../work-lines/lines.ts";
import { testLines } from "../../work-lines/testing/test-lines.ts";
import { createDemandCommands } from "../commands.ts";
import { ownStatement } from "../commitments.ts";
import { openDemandLifecycle } from "../lifecycle.ts";
import { createDemandCounts } from "../counts.ts";
import { createDemandPrompt } from "../prompt.ts";
import { createDemandView } from "../view.ts";

export const person = (name: string): string => `p_${name.padEnd(22, "x")}`;
export const [ANA, BOB, OPERATOR, MEMBER, HEAD, ADMIN, ORG, NOBODY] = ["ana", "bob", "operator", "member", "head", "admin", "org", "nobody"].map(person) as [string, string, string, string, string, string, string, string];

/** kiwi and plum are of the group g1, fig of g2 inside it, lime of none, and own is Ana's personal bot. */
const BOTS: Record<string, { name: string; unit: string | null; personal: string | null }> = {
  kiwi: { name: "Kiwi", unit: "g1", personal: null }, plum: { name: "Plum", unit: "g1", personal: null }, fig: { name: "Fig", unit: "g2", personal: null },
  lime: { name: "Lime", unit: null, personal: null }, own: { name: "Own", unit: null, personal: ANA },
};
const ITEM = "k".repeat(43), CONTACT = "c".repeat(43);

export function boardWorld() {
  const runtime = openRuntimeStore(":memory:"), registry = testLines().registry()!;
  const clock = { now: 1_000 }, broken = { audit: false }, off = new Set<string>(), handed = new Set<string>(), lost = new Set<string>();
  const spent: UsageRow[] = [];
  /** The ledger has it as of now. */
  const spend = (threadId: string, costUsd: number | null, botId = "kiwi", startedAt?: number): void => { spent.push({ at: new Date(clock.now).toISOString(), botId, threadId, costUsd, ...(startedAt === undefined ? {} : { startedAt: new Date(startedAt).toISOString() }) } as UsageRow); };
  const recorded: [string, string, LineAction][] = [], stopped: [string, string][] = [], inherited: [string, string][] = [], authorized: unknown[][] = [], wrote: [string, string, string][] = [];
  const life = openDemandLifecycle(runtime, {
    now: () => clock.now, who: () => ({ person: ANA }), rootLine: () => null, words: { writing: () => false, pending: () => false }, sessionDone: () => {}, handedByMessenger: (run) => handed.has(run), conversationLost: (thread) => lost.has(thread), log: (line) => { throw new Error(line); },
    lineOf: ({ bot, thread, person: of }) => { const line = registry.lineOfThread(thread) ?? (of === null ? null : registry.lineFor({ bot, origin: "person", source: "", ref: of })); return line && { id: line.id, label: line.label ?? "", session: false }; },
  });
  onTestFinished(() => { runtime.close(); });
  const watched = life.watch(runtime);

  const uses = (who: string, bot: string): boolean => !off.has(`${who} ${bot}`) && (bot === "own" ? who === ANA : [ANA, BOB].includes(who));
  const operators = new Set(["kiwi", "plum"].map((bot) => `${bot} person:${OPERATOR}`));
  const access = createLineAccess({
    line: registry.line, ofThread: (thread, bot) => { const line = registry.lineOfThread(thread); return line?.bot === bot ? line.id : null; },
    uses: (who, line) => (!uses(who, line.bot) ? "none" : line.origin === "person" ? (line.ref === who ? "act" : "none") : line.origin === "item" ? "read" : "none"),
    isOperator: (bot, who) => operators.has(`${bot} ${who}`), privateTo: (thread, who) => who === `person:${OPERATOR}` && thread === "t-operator",
    record: (who, line, action) => { if (broken.audit) throw new Error("no disk"); recorded.push([who, line.id, action]); }, log: () => {},
  });
  const units: Record<string, string | null> = { g1: null, g2: "g1", g3: null };
  const view = createDemandView({
    demands: life.demands, access, bot: (id) => BOTS[id] ?? null, bots: () => Object.entries(BOTS).map(([id, bot]) => ({ id, ...bot })),
    sees: (who, bot) => uses(who, bot) || (who === ADMIN) || (who === HEAD && BOTS[bot]?.unit != null),
    group: (who, unit) => (!(unit in units) ? null : who === ORG || (who === HEAD && unit !== "g3") ? "manages" : who === MEMBER && unit === "g1" ? "member" : null),
    below: (unit) => Object.keys(units).filter((id) => id === unit || units[id] === unit),
    personName: (key) => key.slice(2).replace(/x+$/u, ""), contactName: (line) => (line ? "Rui" : null), asks: () => [],
    privateTo: (thread, who) => thread === "t-own" && who === ANA,
    leadsHere: (bot, thread) => (bot === "plum" && thread === "t-room" ? "g1" : null),
  });
  const outside = new Set<string>(), prompt = createDemandPrompt({ view, life, clean: (demand) => !life.wordsLost(demand) && !life.writtenIn(demand).some((thread) => outside.has(thread)) });
  const noted: [string, string][] = [], commands = createDemandCommands({
    life, access, view, now: () => clock.now, uses, reaches: uses,
    ofThread: (thread, bot) => { const line = registry.lineOfThread(thread); return line?.bot === bot ? { id: line.id, label: line.label ?? "", origin: line.origin } : null; },
    line: registry.line, lineFor: registry.lineFor, leads: (bot, unit) => bot === "plum" && unit === "g1",
    authorize: (...asked) => { authorized.push(asked); return { ok: true }; }, stop: (bot, thread) => { stopped.push([bot, thread]); }, inherit: (from, to) => { inherited.push([from, to]); },
    wordsOf: (thread, who) => wrote.filter(([at, by]) => at === thread && by === who).map(([, , text]) => text),
    promised: (thread, who, quote) => wrote.some(([at, by, text]) => at === thread && by === who && ownStatement(text, quote)), noted: (thread, { id }) => { noted.push([thread, id]); },
  });

  const line = (bot: string, key: Partial<NamedKey> = {}) => registry.lineFor({ bot, origin: "person", source: "", ref: ANA, ...key }).id;
  const lines = {
    ana: line("kiwi"), bob: line("kiwi", { ref: BOB }), item: line("kiwi", { origin: "item", source: "c1", ref: ITEM, label: "Order" }),
    contact: line("kiwi", { origin: "contact", source: "c1", ref: CONTACT, label: "Lead" }), own: line("own"), plum: line("plum"),
  };
  const add = (at: keyof typeof lines | null, more: Partial<NewDemand> = {}) => {
    const of = at === null ? null : registry.line(lines[at])!, asked = of?.origin === "person" ? of.ref! : null;
    return life.demands.insert({
      line: of?.id ?? null, owner: of?.bot ?? null, unit: at === null ? "g1" : null, requester: { kind: asked ? "person" : "channel", ref: asked ?? of?.id ?? "c1" },
      origin: { kind: asked ? "person" : "outside", source: asked ? "chat" : "webhook" }, rootLine: null, owes: "bot", person: asked, title: "Secret title", need: "Secret need", label: of?.label ?? "",
      status: at === null ? "unassigned" : "active", reason: null, urgent: false, dueAt: null, nextCheckAt: 90_000, asked: 0, askedAt: null, idleWakes: 0, quote: "Secret quote", evidence: "", ...more,
    }, { kind: "opened", at: clock.now, by: { kind: "server" } });
  };
  /** An execution of this conversation goes on, for these demands or for a new one. */
  const run = (thread: string, more: Partial<Assignment> = {}, bot = "kiwi") => {
    const one = { id: `r-${thread}`, rootId: `r-${thread}`, depth: 0, origin: { kind: "person", source: "chat", ref: thread, quote: "Order shirts" }, requester: { kind: "person", threadId: thread },
      assignee: { botId: bot, destination: { kind: "standing_thread", threadId: thread } }, mode: "work", reply: "resume", brief: "Order shirts", status: "running", level: "ask", levelSource: "own", executions: 1, restarts: 0,
      createdAt: 1, lastActivityAt: 1, result: "", rework: false, version: 1, ...more } as Assignment;
    watched.insert(one, { assignmentId: one.id, at: clock.now, kind: "started" } as never);
    return { demand: life.demands.demandsOfRun(one.id)[0]!, /** Its next turn. */ again: () => { watched.update(one, { assignmentId: one.id, at: clock.now, kind: "started" } as never); }, end: () => { watched.update({ ...one, status: "completed" }, { assignmentId: one.id, at: 2, kind: "settled" } as never); } };
  };
  return { life, registry, view, prompt, outside, ...commands, lines, add, run, spend, countsOf: createDemandCounts({ demands: life.demands, usage: (from) => spent.filter(({ at }) => Date.parse(at) >= from) }), clock, broken, off, handed, lost, recorded, stopped, inherited, authorized, wrote, noted, get: (id: string) => life.demands.get(id)! };
}
