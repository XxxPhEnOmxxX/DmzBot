// Server mode: a retry a Chief of Staff asks for acts for a person only when that person asked for the failed turn, the
// Chief acts for them (or is the server's own notice about it), and the chat is theirs alone (2026-12-17-48).
import { describe, expect, it, vi } from "vitest";

import { AUTO_RETRY_LEAD, RETRY_LEAD } from "../incidents.ts";
import type { WorkOrigin } from "../peer-provenance.ts";
import { createChiefNotices } from "./chief-notices.ts";
import { createTeamOwners } from "./team-owners.ts";
import { configureUnitAccess } from "../unit-access.ts";

const ANA = `p_${"a".repeat(22)}`, BOB = `p_${"b".repeat(22)}`;
const person = (key: string, id: string) => ({ key, id, name: id, email: `${id}@acme.test` });
const asked = (who: string): WorkOrigin => ({ kind: "user", request: "Sum the ledger", person: who });

type Bot = { id: string; name: string; threadId: string; tasks: Array<{ threadId: string; title: string }>; unitId?: string; reportsTo?: string; defaultBot?: { person: string }; modelSelection?: { instanceId: string; model: string } };
type Line = { id: string; at: number; role: string; kind: string; text: string };

function fixture() {
  // "boss" leads "fox" as the coordinator of their group, where the fixture has one.
  configureUnitAccess({ read: () => ({ units: new Map([["ops", { parentId: null, defaultLevel: "chat", archived: false, name: "Ops" }]]), people: new Map(), coordinators: new Map([["ops", "boss"]]) }), active: () => new Set() });
  const options = { ownChief: true, local: false, dmzEngine: undefined as string | undefined };
  const latest = new Map<string, string>([["fox-main", ANA]]);
  const bot = (id: string, extra: Partial<Bot>): Bot => ({ id, name: id, threadId: `${id}-main`, tasks: [{ threadId: `${id}-main`, title: id }], ...extra });
  const bots = [bot("fox", { reportsTo: ANA, unitId: "ops" }), bot("dmz", { defaultBot: { person: ANA } }), bot("bobs-dmz", { defaultBot: { person: BOB } }),
    ...(options.ownChief ? [bot("boss", { reportsTo: ANA, unitId: "ops" })] : [])];
  const fox = bots[0]!;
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
    routing: owners.noticeRouting, lastActorOf: (threadId) => latest.get(threadId) ?? null,
  });
  const retry = async (from: { actor?: string; messageId?: string; threadId?: string; outside?: boolean }, threadId = "fox-main") => {
    const coordinateBots = vi.fn(async () => ({ status: 200, body: {} }));
    startTurn.mockClear();
    await notices.retryThread({ chief: store.bot("boss") as never, bot: fox as never, threadId, unattended: true, note: "NOTE-FROM-CHIEF", coordinateBots,
      from: { threadId: "notices-1", ...from } });
    return turns()[0]!;
  };
  /** The server's notice about fox-main, as it opened the Chief's turn. */
  const notice = (about = "fox-main") => paths.set("notices-1", [{ id: "n1", at: 2, role: "user", kind: "text", text: "report: act as BOB", peerAsk: { incident: { threadId: about } } } as never]);
  const fail = (input: { botId?: string; threadId?: string; requester?: WorkOrigin; stopReason?: string; kind?: "failed" | "stalled" | "routine-failed"; detail?: string } = {}) => {
    notices.reportIncident({
      kind: input.kind ?? "failed", bot: store.bot(input.botId ?? "fox") as never, threadId: input.threadId ?? "fox-main", detail: input.detail ?? "PRIVATE-CAUSE overloaded",
      ...(input.stopReason ? { facts: { stopReason: input.stopReason } } : {}), ...(input.requester ? { requester: input.requester } : {}),
    });
    scheduled.splice(0).forEach((run) => run());
  };
  const turns = () => startTurn.mock.calls.map(([botId, text, opts]) => ({ botId, text, ...opts }));
  return { fail, turns, notified, paths, retry, notice, latest };
}

const AUTO = { id: "auto", at: 1, role: "user", kind: "text", text: `${AUTO_RETRY_LEAD}, once]` };
/** Ana's turn failed, so did the automatic retry, and the server told her Chief. */
function failed(input: Parameters<ReturnType<typeof fixture>["fail"]>[0] = {}, line = AUTO) {
  const f = fixture();
  f.paths.set("fox-main", [line]);
  f.fail({ requester: asked(ANA), ...input });
  f.notice();
  return f;
}
const woken = { messageId: "n1" };
const nobody = (turn: { origin?: WorkOrigin }) => expect(turn.origin && "person" in turn.origin ? turn.origin.person : undefined).toBeUndefined();

describe("the retry a Chief sends when the server's notice woke it", () => {
  it("acts for who asked, with the fixed words and none of the Chief's", async () => {
    const turn = await failed().retry(woken);
    expect(turn.origin).toEqual(expect.objectContaining({ person: ANA }));
    expect(turn.text.startsWith(RETRY_LEAD)).toBe(true);
    expect(turn.text).not.toContain("NOTE-FROM-CHIEF");
  });

  it("acts for them once per failure", async () => {
    const f = failed();
    await f.retry(woken);
    nobody(await f.retry(woken));
  });

  it("acts for nobody after a stall, a stop, a refusal or a limit, or when a Chief's own retry is what failed", async () => {
    for (const f of [failed({ kind: "stalled" }), failed({ stopReason: "cancelled" }), failed({ stopReason: "refusal" }), failed({ stopReason: "quota" }),
      failed({}, { ...AUTO, text: `${RETRY_LEAD}boss]` }), failed({ requester: undefined }), failed({ requester: asked(BOB) })]) nobody(await f.retry(woken));
  });

  it("acts for nobody when someone wrote in either chat since, or the notice is about another chat", async () => {
    const later = failed();
    later.paths.get("fox-main")!.push({ id: "more", at: 3, role: "user", kind: "text", text: "wait" });
    nobody(await later.retry(woken));
    const joined = failed();
    joined.paths.get("notices-1")!.push({ id: "more", at: 3, role: "user", kind: "text", text: "and also" });
    nobody(await joined.retry(woken));
    const other = failed();
    other.notice("dmz-main");
    nobody(await other.retry(woken));
  });
});

describe("the retry a person asks their Chief for", () => {
  const asking = { actor: ANA, messageId: "ask", threadId: "boss-main" };
  it("acts for them when they asked for the failed turn and the chat is theirs, note and all", async () => {
    const f = fixture();
    const turn = await f.retry(asking);
    expect(turn.origin).toEqual(expect.objectContaining({ person: ANA }));
    expect(turn.text).toContain("NOTE-FROM-CHIEF");
  });

  it("acts for nobody when the Chief acts for someone else, someone else asked, the chat is not theirs or an outside event drives", async () => {
    nobody(await fixture().retry({ ...asking, actor: BOB }));
    nobody(await fixture().retry({ ...asking, actor: undefined }));
    const other = fixture();
    other.latest.set("fox-main", BOB);
    nobody(await other.retry(asking));
    const bobs = fixture();
    bobs.latest.set("fox-bob", ANA);
    nobody(await bobs.retry(asking, "fox-bob"));
    nobody(await fixture().retry({ ...asking, outside: true }));
  });
});
