// Server mode: with no Chief of Staff of their own, a person's DmzBot gives their bots' failed turns the one automatic
// retry and hears how it ended (2026-12-17-43), and gains no other power of a Chief.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { readPersonChiefWith } from "../chief-level.ts";
import { readServerOwnerWith } from "./proactive-owner.ts";
import { AUTO_RETRY_LEAD } from "../incidents.ts";
import type { WorkOrigin } from "../peer-provenance.ts";
import { createChiefNotices } from "./chief-notices.ts";
import { createTeamOwners } from "./team-owners.ts";
import { createTurnActors } from "./turn-actor.ts";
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
  bots.push(bot("shared", {}));
  bots.at(-1)!.modelSelection = { instanceId: "claude", model: "one" };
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
  const fail = (input: { botId?: string; threadId?: string; requester?: WorkOrigin; stopReason?: string; kind?: "failed" | "stalled" | "routine-failed"; detail?: string } = {}) => {
    notices.reportIncident({
      kind: input.kind ?? "failed", bot: store.bot(input.botId ?? "fox") as never, threadId: input.threadId ?? "fox-main", detail: input.detail ?? "PRIVATE-CAUSE overloaded",
      ...(input.stopReason ? { facts: { stopReason: input.stopReason } } : {}), ...(input.requester ? { requester: input.requester } : {}),
    });
    scheduled.splice(0).forEach((run) => run());
  };
  const turns = () => startTurn.mock.calls.map(([botId, text, opts]) => ({ botId, text, ...opts }));
  return { fail, turns, notified, paths };
}

describe("a person's DmzBot, when they have no Chief of Staff", () => {
  it("retries their bot's failed turn once, acting for who asked, and calls itself no Chief", () => {
    const f = fixture();
    f.fail({ requester: asked(ANA) });
    expect(f.turns()).toEqual([expect.objectContaining({ botId: "fox", threadId: "fox-main", unattended: true, origin: asked(ANA) })]);
    expect(f.turns()[0]!.text.startsWith(AUTO_RETRY_LEAD)).toBe(true);
    expect(f.turns()[0]!.text).not.toContain("Chief of Staff");
  });

  it("acts for that person in the turn actors, which the retry's own line would not", () => {
    const actors = createTurnActors({ lines: () => [{ id: "retry", role: "user", peerAsk: {} }], root: () => undefined, handedFor: () => undefined });
    actors.directTurn("fox-main", "g2", { generations: new Set(["g2"]), messageId: "retry", origin: asked(ANA) }, {});
    expect(actors.turnActorOf("fox-main", "g2")).toBe(ANA);
  });

  it("hears how the retry ended, in a notices chat, and is told of no tool it lacks", () => {
    const f = fixture();
    f.paths.set("fox-main", [{ id: "r", at: 1, role: "user", kind: "text", text: `${AUTO_RETRY_LEAD}, once]` }]);
    f.fail({ requester: asked(ANA) });
    expect(f.turns()).toEqual([expect.objectContaining({ botId: "dmz", threadId: "notices-1" })]);
    expect(f.turns()[0]!.text).toContain("already retried");
    expect(f.turns()[0]!.text).toContain("PRIVATE-CAUSE");
    expect(f.turns()[0]!.text).not.toMatch(/retry_thread|coordinate_bots/);
  });

  it("keeps the Chief's words when its person manages bots, as it holds those tools already", () => {
    readPersonChiefWith(() => true);
    try {
      const f = fixture();
      f.fail({ kind: "stalled" });
      expect(f.turns()[0]!.text).toContain("retry_thread");
    } finally { readPersonChiefWith(null); }
  });

  it("only hears, and retries nothing, when who asked is unknown, or the turn was stalled or stopped", () => {
    for (const input of [{}, { requester: { kind: "outside" } as WorkOrigin }, { requester: asked(ANA), stopReason: "cancelled" }, { requester: asked(ANA), kind: "stalled" as const }]) {
      const f = fixture();
      f.fail(input);
      expect(f.turns(), JSON.stringify(input)).toEqual([expect.objectContaining({ botId: "dmz" })]);
    }
  });

  it("never hears of another person's chat, a room, or a turn someone else asked for", () => {
    for (const input of [{ threadId: "fox-bob", requester: asked(BOB) }, { threadId: "fox-bob" }, { threadId: "room" }, { requester: asked(BOB) }]) {
      const f = fixture();
      f.fail(input);
      expect(f.turns(), JSON.stringify(input)).toEqual([]);
    }
  });

  it("does not look after itself: its person is told instead", () => {
    const f = fixture();
    f.fail({ botId: "dmz", threadId: "dmz-main", requester: asked(ANA) });
    expect(f.turns()).toEqual([]);
    expect(f.notified).toEqual([expect.objectContaining({ kind: "incident", threadId: "dmz-main" })]);
  });
});

describe("a person with a Chief of Staff of their own, or local mode", () => {
  it("goes to the coordinator over it, and leaves DmzBot out", () => {
    const f = fixture({ ownChief: true });
    f.fail({ requester: asked(ANA) });
    expect(f.turns()).toEqual([expect.objectContaining({ botId: "fox", peerAsk: expect.objectContaining({ botId: "boss" }) })]);
  });

  it("leaves DmzBot out when the bot that failed is their Chief, and off a server", () => {
    const chief = fixture({ ownChief: true });
    chief.fail({ botId: "boss", threadId: "boss-main", requester: asked(ANA) });
    expect(chief.turns()).toEqual([]);
    const local = fixture({ local: true });
    local.fail({ requester: asked(ANA) });
    expect(local.turns()).toEqual([]);
    expect(local.notified).toHaveLength(1);
  });
});

describe("a failure because the AI is signed out", () => {
  const SAID = ["Not logged in · Please run /login", "Inbox brief: This bot's AI is signed out. Sign in again in Settings → AI. The AI said: “Not logged in · Please run /login”"];

  it("does not wake a DmzBot on the same AI and account, and tells the person once", () => {
    for (const detail of SAID) {
      const t = fixture();
      t.fail({ detail, requester: asked(ANA) });
      expect([t.turns(), t.notified.length], detail).toEqual([[], 1]);
    }
  });
  // decisions.md#dmzbot-contido: the screen says to sign in, so no AI is spent on it, whichever one DmzBot is on.
  it("does not wake a DmzBot on another one either, and tells the person once", () => {
    const t = fixture({ dmzEngine: "codex" });
    t.fail({ detail: SAID[0], requester: asked(ANA) });
    expect([t.turns(), t.notified.length]).toEqual([[], 1]);
  });
  it("leaves a signed-out failure to a Chief of their own as before", () => {
    const t = fixture({ ownChief: true });
    t.fail({ detail: SAID[0], requester: asked(ANA) });
    expect(t.turns().map((turn) => turn.botId)).toEqual(["boss"]);
  });
});

describe("the automatic retry under a Chief of their own", () => {
  it("acts for who asked", () => {
    const t = fixture({ ownChief: true });
    t.fail({ requester: asked(ANA) });
    expect(t.turns().map((turn) => [turn.botId, turn.origin])).toEqual([["fox", asked(ANA)]]);
  });
  it("still runs, with nobody behind it, when the server does not know who asked", () => {
    const t = fixture({ ownChief: true });
    t.fail();
    expect(t.turns().map((turn) => [turn.botId, turn.origin])).toEqual([["fox", undefined]]);
  });
  it("never acts for the owner when the chat that failed is someone else's", () => {
    const t = fixture({ ownChief: true });
    t.fail({ threadId: "fox-bob", requester: asked(BOB) });
    expect(t.turns()).toEqual([]);
  });
});

// A bot nobody owns, in no group, failing at work nobody asked for (Q913): the server owner's DmzBot hears and retries.
describe("a failure with no person and no one over the bot", () => {
  const fail = (f: ReturnType<typeof fixture>) => f.fail({ botId: "shared", threadId: "shared-main" });
  const withOwner = (key: string | undefined, run: () => void) => {
    readServerOwnerWith(() => key);
    try { run(); } finally { readServerOwnerWith(null); }
  };

  it("reaches the server owner's DmzBot, which starts it once more by itself", () => withOwner(BOB, () => {
    const f = fixture();
    fail(f);
    expect(f.turns().map((turn) => [turn.botId, turn.text.startsWith(AUTO_RETRY_LEAD)])).toEqual([["shared", true]]);
  }));

  it("tells that DmzBot, and no one else's, how it ended", () => withOwner(BOB, () => {
    const f = fixture();
    f.paths.set("shared-main", [{ id: "r", at: 1, role: "user", kind: "text", text: `${AUTO_RETRY_LEAD} go on` }]);
    fail(f);
    expect(f.turns().map((turn) => turn.botId)).toEqual(["bobs-dmz"]);
    expect(f.turns()[0]!.text).not.toContain("retry_thread");
  }));

  it("reaches nobody where the server has no owner's DmzBot", () => withOwner(undefined, () => {
    const f = fixture();
    fail(f);
    expect(f.turns()).toEqual([]);
  }));
});
