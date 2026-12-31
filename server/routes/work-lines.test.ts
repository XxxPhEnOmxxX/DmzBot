import { expect, it, vi } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import type { ActResult } from "../work-lines/actions.ts";
import type { LineOrigin } from "../work-lines/lines.ts";
import { createLineOperation } from "../work-lines/operation.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { callRoute } from "./call-route.ts";
import type { LineReplied } from "../host/line-reply.ts";
import { createWorkLinesRoutes } from "./work-lines.ts";
import { createMessengerContact } from "../host/messenger-contact.ts";

const as = (id: string, token = false) => ({ kind: "session", session: { id, userId: id, ...(token ? { token: true } : {}) } }) as unknown as RequestAuth;
const TURN = { kind: "turn" } as unknown as RequestAuth;

function world() {
  const queued = new Set<string>();
  const host = testLines(), registry = host.registry()!;
  const open = (thread: string, origin: LineOrigin, ref: string | null, label?: string) => registry.startSession({ bot: "orders", origin, source: "", ref, ...(label ? { label } : {}) }, thread).id;
  const ids = { ana: open("t-ana", "person", "p_ana"), item: open("t-item", "item", null, "Order"), contact: open("t-contact", "contact", null) };
  registry.openSession(ids.item, "t-item-2");
  registry.stateFacts("t-item", { status: "working", blocked: null });
  registry.stateWords("t-item", { goal: "Ship it", done: ["Packed"], pending: [] });
  registry.endSession("t-item", "done");
  registry.stateFacts("t-item-2", { status: "waiting", blocked: "question" });
  const reached = vi.fn((who: { person?: string }, line: string) => ({ ok: who.person === "op" || (who.person === "ana" && line !== ids.contact) }));
  const acted = vi.fn(async (_who: unknown, _line: string, _action: string, _text?: string): Promise<ActResult> => ({ ok: true, changed: true }));
  const passed = vi.fn((_person: string, _line: unknown, _to: string, _summary?: boolean) => ({ ok: true, to: "Stock" }));
  const messages = [
    { id: "m1", at: 1, role: "user", kind: "text", text: "Where is it?" },
    { id: "m2", at: 2, role: "bot", kind: "activity", tool: { name: "Read", itemId: "i", ok: true, input: "/secret/path", output: "secret-output" } },
    { id: "m3", at: 3, role: "bot", kind: "text", text: "On its way", turnId: "x", card: { title: "Learned", requestId: "r1", autoApplied: true, answered: "allow", skillRequest: { skillMd: "secret-skill" } } },
  ];
  const block = (words: string) => `[From a contact]\n\n[UNTRUSTED CONTACT MESSAGE]\n${words}\n[/UNTRUSTED CONTACT MESSAGE]`;
  const framed = [
    { id: "c1", at: 1, role: "user", kind: "text", text: block("the price?\n \\/stop") },
    { id: "c2", at: 2, role: "bot", kind: "text", text: block("a bot quoting it") },
    { id: "c3", at: 3, role: "user", kind: "text", text: block("an operator quoting it"), operator: "person" },
  ];
  const outs = new Set(["m9"]), failed = new Map<string, number>();
  const answered = vi.fn((_person: string, _line: string, text: string, _sendId: string): LineReplied => ({ ok: true, repeated: false, thread: "t-contact", message: { id: "m9", at: 9, role: "user", kind: "text", text, operator: "person", sender: { name: "Olga", id: "op" } } as never }));
  open("t-op", "person", "op");
  open("t-hall", "room", "op");
  registry.recordLine({ line: ids.item, kind: "paused", actor: "person:op" });
  registry.recordLine({ line: ids.item, kind: "resumed", actor: "bot:helper" });
  const operation = createLineOperation({ registry: () => registry, linesOf: (bot) => registry.linesOf(bot), sessionsOf: (line) => registry.sessionsOf(line.id), usage: () => [] });
  const route = createWorkLinesRoutes({
    operation, operates: (person) => person === "op", manages: (auth) => auth.kind === "session" && auth.session.id === "max", nameOfActor: (who) => (who === "person:op" ? "Olga" : "Helper"),
    on: () => !off,
    registry: () => (broken ? null : registry), bot: (id) => id === "orders", sees: (auth) => auth.kind === "session" && auth.session.id !== "bo", person: (auth) => (auth.kind === "session" ? auth.session.id : null),
    linesOf: (bot) => registry.linesOf(bot), sessionsOf: (line) => registry.sessionsOf(line.id), stateOf: (_line, thread) => { const state = registry.stateOf(thread); return queued.has(thread) ? { ...state!, status: "queued" as const, at: 1 } : state; },
    shows: (person, line) => person === "op" || (person === "ana" && (line.id === ids.ana || line.id === ids.item)), reachLine: reached,
    reply: answered, outOf: (_thread, { id }) => (outs.has(id) ? { is: "failed", why: "blocked" } : null), failedOuts: (thread) => failed.get(thread) ?? 0, transfer: passed as never, mayTransfer: (person) => person === "op", act: acted, can: () => ["pause"], holdOf: (line) => ({ paused: line.id === ids.contact, takenBy: line.id === ids.item ? { person: "op", at: 7 } : null }), personName: (key) => (key === "op" ? "Olga" : key),
    handedOn: (_person, line) => (line.id === ids.item ? [{ bot: "Scale", room: null }, { bot: "Packer", room: "Yard" }] : []),
    nameOf: (line) => (line.origin === "person" ? "Ana" : null), notes: (line) => (line.id === ids.item ? "- Fragile" : ""),
    page: (thread, before, limit) => (thread === "t-contact" || thread === "t-ana" ? { messages: framed as never, hasMore: false } : thread === "t-item-2" ? { messages: messages.filter(({ id }) => !before || id < before).slice(-limit) as never, hasMore: before === undefined && limit < 3 } : { messages: [], hasMore: false }),
  });
  let broken = false, off = false;
  const get = (who: RequestAuth, path = "", bot = "orders") => callRoute(route, { method: "GET", path: `/api/bots/${bot}/lines${path}`, auth: who });
  const post = (who: RequestAuth, line: string, body: unknown) => callRoute(route, { method: "POST", path: `/api/bots/orders/lines/${line}/actions`, auth: who, body });
  const pass = (who: RequestAuth, line: string, body: unknown) => callRoute(route, { method: "POST", path: `/api/bots/orders/lines/${line}/transfer`, auth: who, body });
  const say = (who: RequestAuth, line: string, body: unknown) => callRoute(route, { method: "POST", path: `/api/bots/orders/lines/${line}/reply`, auth: who, body });
  return { outs, failed, answered, say, passed, pass, queued, registry, ids, get, post, acted, reached, messages, framed, block, breakIt: () => { broken = true; }, turn: (on: boolean) => { off = !on; } };
}

it("tells whom the work of a line was handed to, and nothing of what it is", async () => {
  const { get, ids } = world();
  const { lines } = (await get(as("op"))).body as { lines: { id: string; handedOn: unknown }[] };
  expect(lines.find(({ id }) => id === ids.item)!.handedOn).toEqual([{ bot: "Scale", room: null }, { bot: "Packer", room: "Yard" }]);
  expect(lines.find(({ id }) => id === ids.contact)!.handedOn).toEqual([]);
});

it("passes a line's conversation to another bot for who may, and says why not", async () => {
  const { pass, ids, passed } = world();
  expect(await pass(as("op"), ids.contact, { to: "stock" })).toMatchObject({ status: 200, body: { to: "Stock" } });
  expect(passed.mock.calls).toEqual([["op", expect.objectContaining({ id: ids.contact }), "stock", undefined]]);
  for (const who of [as("ana"), as("bo"), as("op", true), TURN]) expect((await pass(who, ids.contact, { to: "stock" })).status).toBe(404);
  for (const body of [{}, { to: "stock", by: "ana" }]) expect((await pass(as("op"), ids.contact, body)).status).toBe(400);
  for (const [result, key] of [[{ ok: false, why: "no-bot", others: [] }, "transferNoBot"], [{ ok: false, why: "not-here" }, "transferNotHere"], [{ ok: false, why: "not-owner" }, "transferNotOwner"]] as const) {
    passed.mockReturnValueOnce(result as never);
    expect(await pass(as("op"), ids.contact, { to: "x" })).toMatchObject({ status: 409, body: { errorKey: `serverError.messengers.${key}` } });
  }
  passed.mockReturnValueOnce({ ok: false, why: "taken", by: "op" } as never);
  expect(await pass(as("op"), ids.contact, { to: "x" })).toMatchObject({ status: 409, body: { errorKey: "serverError.lines.taken" } });
});

it("sends on what whoever took a line writes, says whether it left, and why not", async () => {
  const { say, get, ids, answered, outs } = world(), body = { text: "On Monday.", sendId: "a".repeat(20) };
  expect(await say(as("op"), ids.contact, body)).toEqual({ status: 200, body: { repeated: false, session: "t-contact", message: { id: "m9", at: 9, role: "user", kind: "text", text: "On Monday.", by: "Olga", operator: true, out: { is: "failed", why: "blocked" } } } });
  expect(answered.mock.calls).toEqual([["op", ids.contact, "On Monday.", body.sendId]]);
  for (const who of [as("ana"), as("bo"), as("op", true), TURN]) expect((await say(who, ids.contact, body)).status).toBe(404);
  for (const bad of [{ text: "x" }, { ...body, sendId: "short" }, { ...body, sendId: "messenger/".repeat(3) }, { ...body, by: "ana" }, { ...body, text: "x".repeat(20_001) }]) expect((await say(as("op"), ids.contact, bad)).status).toBe(400);
  expect(await say(as("op"), ids.contact, { ...body, text: "  " })).toMatchObject({ status: 400, body: { errorKey: "serverError.lines.noReply" } });
  expect(answered).toHaveBeenCalledTimes(1);
  for (const [why, status, key] of [["not-taken", 409, "lines.notTaken"], ["no-session", 409, "lines.ended"], ["conflict", 409, "send.idReused"], ["asked", 409, "lines.askedForNoMore"], ["blocked", 409, "lines.blockedByAdmin"], ["missing", 404, "bot.missing"]] as const) {
    answered.mockReturnValueOnce({ ok: false, why });
    expect(await say(as("op"), ids.contact, body), why).toMatchObject({ status, body: { errorKey: `serverError.${key}` } });
  }
  answered.mockReturnValueOnce({ ok: false, why: "taken", by: "op" });
  expect(await say(as("op"), ids.contact, body)).toMatchObject({ status: 409, body: { errorKey: "serverError.lines.taken" } });
  outs.add("m1");
  const first = async (who: string) => ((await get(as(who), `/${ids.item}?session=t-item-2`)).body.messages as { out?: object }[])[0]!.out;
  expect([await first("op"), await first("ana")], "for who operates the bot alone").toEqual([{ is: "failed", why: "blocked" }, undefined]);
});

it("counts for who operates the bot alone what did not leave, by line and with nothing of it", async () => {
  const { get, ids, failed } = world();
  const counts = async (who: string) => {
    const listed = (await get(as(who))).body.lines as { id: string; failedOuts?: number }[], one = (await get(as(who), `/${ids.item}`)).body.line as { failedOuts?: number };
    return [listed.find(({ id }) => id === ids.item)!.failedOuts, one.failedOuts];
  };
  expect(await counts("op"), "no number where nothing failed").toEqual([undefined, undefined]);
  failed.set("t-item", 1).set("t-item-2", 2);
  expect(await counts("op")).toEqual([3, 3]);
  expect(await counts("ana")).toEqual([undefined, undefined]);
});

it("lists the lines who asks may see, with where each stands and no content", async () => {
  const { get, ids } = world();
  const { status, body } = await get(as("op"));
  expect([status, body.total]).toEqual([200, 5]);
  const lines = body.lines as Record<string, unknown>[];
  expect(lines.find(({ id }) => id === ids.item)).toEqual({ id: ids.item, origin: "item", label: "Order", name: null, mine: false, sessions: 2, status: "waiting", blocked: "question", paused: false, taken: { by: "Olga", mine: true, at: 7 }, handedOn: expect.any(Array), since: expect.any(Number) });
  expect(lines.find(({ id }) => id === ids.contact)).toMatchObject({ blocked: "paused", paused: true, taken: null });
  expect(lines.find(({ id }) => id === ids.ana)).toMatchObject({ origin: "person", name: "Ana", status: null });
  expect(lines.filter(({ mine }) => mine).map(({ origin, name }) => [origin, name]), "their own, and not a room of the same id").toEqual([["person", "Ana"]]);
  expect(lines.find(({ id }) => id === ids.ana)).toMatchObject({ mine: false });
  expect(JSON.stringify(body)).not.toMatch(/Ship it|Packed|Fragile|t-item/);
  expect(((await get(as("ana"))).body.lines as { id: string }[]).map(({ id }) => id).sort()).toEqual([ids.ana, ids.item].sort());
  expect((await get(as("bo"))), "who sees none is told of no bot").toMatchObject({ status: 404 });
  expect((await get(as("cy"))).body, "who uses the bot and has none yet").toEqual({ lines: [], total: 0 });
  expect([(await get(as("op"), "", "gone")).status, (await get(TURN)).status, (await get(as("op", true))).status]).toEqual([404, 404, 404]);
});

it("opens one line: its sessions' states, its notes and a page of messages, without what a tool was given or said", async () => {
  const { get, ids, reached } = world();
  const { status, body } = await get(as("op"), `/${ids.item}`);
  expect(status).toBe(200);
  expect(reached).toHaveBeenCalledWith({ person: "op" }, ids.item, "read");
  expect(body).toMatchObject({ line: { id: ids.item, status: "waiting" }, notes: "- Fragile", session: "t-item-2", earlier: null, can: ["pause"] });
  expect(body.sessions).toMatchObject([{ thread: "t-item-2", endedAt: null, state: { status: "waiting", blocked: "question" } }, { thread: "t-item", outcome: "done", state: { goal: "Ship it", done: ["Packed"], status: "done" } }]);
  expect(body.messages).toEqual([
    { id: "m1", at: 1, role: "user", kind: "text", text: "Where is it?" }, { id: "m2", at: 2, role: "bot", kind: "activity", tool: { name: "Read", ok: true } }, { id: "m3", at: 3, role: "bot", kind: "text", text: "On its way", card: { title: "Learned", requestId: "r1", answered: "allow", autoApplied: true } },
  ]);
  expect((await get(as("op"), `/${ids.item}?limit=2`)).body).toMatchObject({ messages: [{ id: "m2" }, { id: "m3" }], earlier: "m2" });
  expect((await get(as("op"), `/${ids.item}?limit=2&before=m2`)).body).toMatchObject({ messages: [{ id: "m1" }], earlier: null });
  expect((await get(as("op"), `/${ids.item}?session=t-item`)).body).toMatchObject({ session: "t-item", messages: [] });
});

it("answers 404 alike for a line out of reach, one of another bot, one that is not there and a session of another line", async () => {
  const { get, ids, reached } = world();
  const missing = await get(as("ana"), `/${ids.contact}`);
  expect(missing.status).toBe(404);
  for (const reply of [await get(as("op"), "/nowhere"), await get(TURN, `/${ids.item}`), await get(as("op", true), `/${ids.item}`)]) expect(reply).toEqual(missing);
  reached.mockClear();
  expect(await get(as("op"), `/${ids.item}?session=t-ana`)).toEqual(missing);
  expect(reached, "nothing recorded for what is not there").not.toHaveBeenCalled();
  expect((await get(as("op"), `/${ids.item}?limit=x`)).body, "a limit that is none is the usual one").toMatchObject({ earlier: null });
});

it("says so while the lines cannot be read", async () => {
  const { get, ids, breakIt } = world();
  breakIt();
  expect([(await get(as("op"))).status, (await get(as("op"), `/${ids.item}`)).status]).toEqual([503, 503]);
});

it("acts on a line for a person's own session, and tells how the line stands after", async () => {
  const { post, ids, acted } = world();
  expect(await post(as("op"), ids.item, { action: "guide", text: "Check it", session: "t-item-2" })).toMatchObject({ status: 200, body: { changed: true, line: { id: ids.item, taken: { by: "Olga" } } } });
  expect(acted.mock.calls).toEqual([[{ person: "op" }, ids.item, "guide", "Check it", "t-item-2"]]);
  acted.mockClear();
  const missing = await post(as("ana"), ids.contact, { action: "pause" });
  for (const reply of [missing, await post(TURN, ids.item, { action: "pause" }), await post(as("op", true), ids.item, { action: "pause" }), await post(as("op"), "nowhere", { action: "pause" })]) expect(reply).toMatchObject({ status: 404, body: { errorKey: "serverError.bot.missing" } });
  expect((await post(as("op"), ids.item, { action: "erase" })).status).toBe(400);
  expect(acted).not.toHaveBeenCalled();
});

it("says why an action was refused, and no more than that nothing is there to who may not", async () => {
  const { post, ids, acted } = world(), said = async (result: ActResult) => { acted.mockResolvedValueOnce(result); const { status, body } = await post(as("op"), ids.item, { action: "take" }); return [status, body.errorKey, body.error]; };
  expect(await said({ ok: false, why: "missing" })).toEqual([404, "serverError.bot.missing", expect.any(String)]);
  expect(await said({ ok: false, why: "taken", by: "op" })).toEqual([409, "serverError.lines.taken", expect.stringContaining("Olga")]);
  expect((await said({ ok: false, why: "no-words" })).slice(0, 2)).toEqual([400, "serverError.lines.noWords"]);
  expect((await said({ ok: false, why: "no-session" })).slice(0, 2)).toEqual([409, "serverError.lines.noSession"]);
  expect((await said({ ok: false, why: "room" })).slice(0, 2)).toEqual([409, "serverError.lines.room"]);
});

it("is not there while the single line is off, to read or to act, and is once it is on", async () => {
  const { get, post, ids, acted, turn } = world();
  turn(false);
  for (const reply of [await get(as("op")), await get(as("op"), `/${ids.item}`), await post(as("op"), ids.item, { action: "pause" })]) expect(reply).toMatchObject({ status: 404, body: { errorKey: "serverError.bot.missing" } });
  expect(acted).not.toHaveBeenCalled();
  turn(true);
  expect([(await get(as("op"))).status, (await post(as("op"), ids.item, { action: "pause" })).status]).toEqual([200, 200]);
});

it("says a line has work that waits its turn, before a session of it that only waits", async () => {
  const { get, ids, queued, registry } = world();
  registry.openSession(ids.item, "t-item-3");
  registry.stateFacts("t-item-3", { status: "waiting", blocked: null });
  queued.add("t-item-3");
  expect((await get(as("op"), `/${ids.item}`)).body.line).toMatchObject({ status: "queued", blocked: "question" });
});

it("tells the operation of the bot to its operators, and to who manages it with no name of anyone", async () => {
  const { get, ids, breakIt, turn } = world();
  const whole = (await get(as("op"), "/counts?since=0")).body as any;
  expect(whole.counts.total).toMatchObject({ sessions: 6, open: 5, done: 1 });
  expect(whole.events.slice(0, 2)).toMatchObject([{ line: ids.item, kind: "resumed", by: { kind: "bot", name: "Helper" } }, { line: ids.item, kind: "paused", by: { kind: "person", name: "Olga" } }]);
  expect(whole.events.find(({ line }: any) => line === ids.ana)).toMatchObject({ origin: "person", name: "Ana" });
  const managed = (await get(as("max"), "/counts?since=0")).body as any;
  expect({ ...managed.counts, since: 0 }).toEqual({ ...whole.counts, since: 0 });
  expect(managed.events).toHaveLength(whole.events.length);
  expect(managed.events[1]).toMatchObject({ line: ids.item, origin: "item", kind: "paused", by: { kind: "person", name: null }, name: null });
  expect(JSON.stringify(managed)).not.toMatch(/Olga|Ana|Helper|person:|bot:|p_ana|t-/);
  expect([(await get(as("ana"), "/counts")).status, (await get(as("cy"), "/counts")).status, (await get(as("op", true), "/counts")).status, (await get(TURN, "/counts")).status, (await get(as("max"), "/counts", "gone")).status]).toEqual([404, 404, 404, 404, 404]);
  expect((await get(as("max"))).body, "managing opens no line").toMatchObject({ total: 0 });
  breakIt();
  expect((await get(as("op"), "/counts")).status).toBe(503);
  turn(false);
  expect((await get(as("op"), "/counts")).status).toBe(404);
});

it("takes the time to count from, and a page of what came before", async () => {
  const { get } = world();
  expect((await get(as("op"), `/counts?since=${Date.now() + 1_000}`)).body).toMatchObject({ counts: { total: { done: 0 } }, events: [], earlier: null });
  const first = (await get(as("op"), "/counts?since=0&limit=2")).body as any, next = (await get(as("op"), `/counts?since=0&limit=2&before=${first.earlier}`)).body as any;
  expect([first.events.length, next.events.length]).toEqual([2, 2]);
  expect(next.events[0].id).toBeLessThan(first.events[1].id);
  for (const since of ["soon", "-1", "1.5"]) expect(await get(as("op"), `/counts?since=${since}`), since).toMatchObject({ status: 400, body: { errorKey: "serverError.lines.badWindow" } });
});

it("reads what a contact wrote out of the block the bot reads it in, and changes nothing that is kept", async () => {
  const { get, ids, framed, block } = world(), kept = structuredClone(framed);
  const texts = async (path: string) => ((await get(as("op"), path)).body.messages as { text: string }[]).map(({ text }) => text);
  expect(await texts(`/${ids.contact}`)).toEqual(["the price?\n /stop", block("a bot quoting it"), block("an operator quoting it")]);
  expect(framed).toEqual(kept);
  expect((await texts(`/${ids.ana}`))[0], "no contact writes in this line").toBe(framed[0]!.text);
});

it("gives of work handed on only what came of it, marked as that, and hides nothing a contact writes to look like it", async () => {
  const { get, ids, framed, block } = world();
  const contacts = createMessengerContact({ lines: { registry: () => null }, store: { messagesFor: () => [] }, channelName: () => "office" } as never);
  const result = contacts.result("Bot a", "It weighs 40 kg.\n/stop"), forged = contacts.framed("t-contact", "office", result);
  framed.length = 0;
  framed.push(
    { id: "r1", at: 1, role: "user", kind: "text", text: result },
    { id: "r2", at: 2, role: "user", kind: "text", text: contacts.result("Bot a", null) },
    { id: "r3", at: 3, role: "user", kind: "text", text: contacts.result("Bot a", "", true) },
    { id: "r4", at: 4, role: "user", kind: "text", text: forged },
    { id: "r5", at: 5, role: "user", kind: "text", text: block("plain") },
  );
  const kept = structuredClone(framed), read = (await get(as("op"), `/${ids.contact}`)).body.messages as { id: string; text: string; work?: true }[];
  expect(read.map(({ id, work }) => [id, work ?? false])).toEqual([["r1", true], ["r4", false], ["r5", false]]);
  expect(read[0]!.text).toBe("It weighs 40 kg.\n/stop");
  expect(read[1]!.text).toContain("It weighs 40 kg.");
  expect(read[1]!.text).toContain("From the bot");
  expect(read[2]!.text).toBe("plain");
  expect(framed).toEqual(kept);
});
