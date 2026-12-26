// Server mode: a person's DmzBot, standing in for a Chief, is not woken when the screen already says what happened and what
// to do, nor for a turn that had already acted: the person gets the notification alone (2026-12-17-43).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { WorkOrigin } from "../peer-provenance.ts";
import { createChiefNotices } from "./chief-notices.ts";
import { createTeamOwners } from "./team-owners.ts";
import { configureUnitAccess } from "../unit-access.ts";

const ANA = `p_${"a".repeat(22)}`, BOB = `p_${"b".repeat(22)}`;
const person = (key: string, id: string) => ({ key, id, name: id, email: `${id}@acme.test` });
const asked = (who: string): WorkOrigin => ({ kind: "user", request: "Sum the ledger", person: who });

type Bot = { id: string; name: string; threadId: string; tasks: Array<{ threadId: string; title: string }>; unitId?: string; reportsTo?: string; defaultBot?: { person: string }; modelSelection?: { instanceId: string; model: string } };
type Line = { id: string; at: number; role: string; kind: string; text: string };

const unit = { parentId: null, defaultLevel: "chat" as const, archived: false, name: "g" };
beforeAll(() => configureUnitAccess({
  read: () => ({ units: new Map([["team", unit]]), people: new Map(), coordinators: new Map([["team", "boss"]]) }),
  active: () => new Set(),
}));
afterAll(() => configureUnitAccess(null));

function fixture(options: { ownChief?: boolean; local?: boolean; dmzEngine?: string } = {}) {
  const bot = (id: string, extra: Partial<Bot>): Bot => ({ id, name: id, threadId: `${id}-main`, tasks: [{ threadId: `${id}-main`, title: id }], ...extra });
  const bots = [bot("fox", { reportsTo: ANA }), bot("dmz", { defaultBot: { person: ANA } }), bot("bobs-dmz", { defaultBot: { person: BOB } }),
    ...(options.ownChief ? [bot("boss", { reportsTo: ANA, unitId: "team" })] : [])];
  const fox = bots[0]!;
  if (options.ownChief) fox.unitId = "team";
  for (const one of bots) one.modelSelection = { instanceId: one.id === "dmz" ? options.dmzEngine ?? "claude" : "claude", model: "one" };
  fox.tasks.push({ threadId: "fox-bob", title: "Bob and Fox" }, { threadId: "room", title: "Hall" });
  const privacy: Record<string, string> = { "fox-main": ANA, "dmz-main": ANA, "fox-bob": BOB };
  const paths = new Map<string, Line[]>();
  let made = 0;
  const store = {
    bots, bot: (id: string) => bots.find((one) => one.id === id), tasks: (id: string) => bots.find((one) => one.id === id)?.tasks ?? [],
    taskByThread: (id: string, threadId: string) => bots.find((one) => one.id === id)?.tasks.find((task) => task.threadId === threadId),
    groupByThread: (threadId: string) => (threadId === "room" ? { id: "hall", name: "Hall" } : undefined),
    createTask: (id: string, title: string) => { const task = { threadId: `notices-${++made}`, title }; bots.find((one) => one.id === id)!.tasks.push(task); return task; },
    appendMessage: () => undefined, messagesFor: (threadId: string) => paths.get(threadId) ?? [], activePath: (threadId: string) => paths.get(threadId) ?? [],
  };
  const starters = new Map<string, string>();
  const owners = createTeamOwners({
    store: () => store as never, audienceOf: (threadId) => { const of = privacy[threadId] ?? starters.get(threadId); return of ? `member:${of}` as never : "team"; },
    starters: { get: (id) => starters.get(id), set: (id, key) => { starters.set(id, key); } },
    serverPeople: { active: () => [person(ANA, "ana"), person(BOB, "bob")] as never, isActive: () => true }, sees: () => true,
  });
  const notified: unknown[] = [], scheduled: Array<() => void> = [];
  const startTurn = vi.fn(async (_botId: string, _text: string, _opts: { threadId: string; origin?: WorkOrigin; unattended?: boolean }) => undefined);
  const notices = createChiefNotices({
    store: store as never, notify: (one) => { if (one) notified.push(one); }, threadBusy: () => false, botAtThreadCapacity: () => false,
    groupTurnActive: () => false, startTurn, assignerOf: () => undefined, schedule: (run) => { scheduled.push(run); },
    ...(options.local ? {} : { routing: owners.noticeRouting }),
  });
  const fail = (input: { botId?: string; threadId?: string; requester?: WorkOrigin; stopReason?: string; kind?: "failed" | "stalled" | "routine-failed" | "could-not-start"; detail?: string; facts?: object } = {}) => {
    notices.reportIncident({
      kind: input.kind ?? "failed", bot: store.bot(input.botId ?? "fox") as never, threadId: input.threadId ?? "fox-main", detail: input.detail ?? "PRIVATE-CAUSE overloaded",
      ...(input.facts ? { facts: input.facts as never } : {}), ...(input.requester ? { requester: input.requester } : {}),
    });
    scheduled.splice(0).forEach((run) => run());
  };
  const turns = () => startTurn.mock.calls.map(([botId, text, opts]) => ({ botId, text, ...opts }));
  return { fail, turns, notified, paths };
}

describe("a failure the screen already explains, when the person has no Chief of Staff", () => {
  it.each([
    ["a usage limit", { facts: { limit: true }, detail: "This Claude account has reached its 5-hour limit" }],
    ["no credits left", { facts: { trialCredit: true }, detail: "out of credits" }],
    ["a signed-out AI, even with DmzBot on another one", { detail: "Not logged in · Please run /login", facts: { stopReason: "auth_required" } }],
    ["an engine that needs setting up", { facts: { setup: true }, detail: "Claude Code needs an update" }],
    ["a refusal", { facts: { stopReason: "refusal" }, detail: "The model refused" }],
    ["a run that could not start", { kind: "could-not-start" as const, detail: "Start docker first" }],
    ["a turn that had already used a tool", { did: { id: "t", at: 2, role: "bot", kind: "activity", text: "", tool: { name: "Read", itemId: "t1" } }, detail: "the ledger tool crashed" }],
    ["a turn that had already answered in part", { did: { id: "a", at: 2, role: "bot", kind: "text", text: "half an answer" }, detail: "the ledger tool crashed" }],
  ])("is only a notification: %s", (_name, input) => {
    const f = fixture({ dmzEngine: "codex" });
    const { did, ...failure } = input as typeof input & { did?: never };
    if (did) f.paths.set("fox-main", [{ id: "r", at: 1, role: "user", kind: "text", text: "ask" }, did]);
    f.fail({ requester: asked(ANA), ...failure });
    expect(f.turns()).toEqual([]);
    // A run that never started was already told to the person another way.
    expect(f.notified).toHaveLength("kind" in input ? 0 : 1);
  });

  it("still wakes a Chief of their own, as before", () => {
    const f = fixture({ ownChief: true });
    f.fail({ requester: asked(ANA), facts: { limit: true }, detail: "This Claude account has reached its 5-hour limit" });
    expect(f.turns()).toEqual([expect.objectContaining({ botId: "boss" })]);
  });
});
